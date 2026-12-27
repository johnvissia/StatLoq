import { NextRequest, NextResponse } from 'next/server';
import { normalizeTeamName } from '@/lib/team-names';
import {
  confidenceFromGames,
  mapPositionGroup,
  normalizePlayerKey,
  round1,
  type BeneficiaryOpportunity,
  type InjuryTrigger,
  type MissingTotals,
  type OpportunityCategory,
  type OpportunityTier,
  type PositionGroup,
  type StatSplit,
  type TeamOpportunityReport,
} from '@/lib/nba-opportunity';

export const dynamic = 'force-dynamic';

const NBA_TEAMS_URL = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams?limit=50';
const NBA_INJURIES_URL = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries';

const REPORT_TTL_MS = 10 * 60 * 1000; // 10 min
const TEAMS_TTL_MS = 24 * 60 * 60 * 1000; // 24 h
const ROSTER_TTL_MS = 6 * 60 * 60 * 1000; // 6 h
const SCHEDULE_TTL_MS = 60 * 60 * 1000; // 1 h
const GAMELOG_TTL_MS = 30 * 60 * 1000; // 30 min
const INJURIES_TTL_MS = 10 * 60 * 1000; // 10 min

interface TeamInfo {
  id: string;
  name: string;
  abbr: string;
  keys: string[];
}

interface RosterEntry {
  athleteId: string;
  name: string;
  normName: string;
  position: string;
  posGroup: PositionGroup;
}

interface InjuryEntry {
  name: string;
  normName: string;
  status: string;
  isConfirmedOut: boolean;
  isWatch: boolean;
  detail?: string;
  date?: string;
  isSeasonEnding?: boolean;
}

interface GameRow {
  eventId: string;
  min: number;
  pts: number;
  ast: number;
  reb: number;
}

interface PlayerLogData {
  athleteId: string;
  games: GameRow[];
  playedEventIds: Set<string>;
  latestGameDateMs: number;
  gamesPlayed: number;
  ppg: number;
  apg: number;
  rpg: number;
  mpg: number;
}

const STALE_INJURY_MS = 7 * 24 * 60 * 60 * 1000; // 7 days — ignore long-term injuries whose minutes already leveled out

const TEAMS_CACHE: { expiresAt: number; data: TeamInfo[] } = { expiresAt: 0, data: [] };
const INJURIES_CACHE: { expiresAt: number; data: Map<string, InjuryEntry[]> } = {
  expiresAt: 0,
  data: new Map(),
};
const ROSTER_CACHE = new Map<string, { expiresAt: number; data: RosterEntry[] }>();
const SCHEDULE_CACHE = new Map<string, { expiresAt: number; completedEventIds: string[] }>();
const GAMELOG_CACHE = new Map<string, { expiresAt: number; data: PlayerLogData | null }>();
const REPORT_CACHE = new Map<string, { expiresAt: number; data: TeamOpportunityReport }>();

function normTeamKey(name: string): string {
  return normalizeTeamName(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseMinutes(raw: any): number {
  if (raw === null || raw === undefined || raw === '' || raw === '-') return 0;
  const s = String(raw).trim();
  if (s.includes(':')) {
    const [m, sec] = s.split(':').map(Number);
    if (!Number.isFinite(m)) return 0;
    return m + (Number.isFinite(sec) ? sec / 60 : 0);
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function toNum(raw: any): number {
  if (raw === null || raw === undefined || raw === '' || raw === '-') return 0;
  const n = Number(String(raw).split('-')[0]);
  return Number.isFinite(n) ? n : 0;
}

function classifyInjuryStatus(status: string): { isConfirmedOut: boolean; isWatch: boolean } {
  const s = (status || '').toLowerCase().trim();
  if (!s) return { isConfirmedOut: false, isWatch: false };
  if (
    s.includes('active') ||
    s.includes('healthy') ||
    s.includes('available') ||
    s.includes('probable')
  ) {
    return { isConfirmedOut: false, isWatch: false };
  }
  if (
    s.includes('out') ||
    s.includes('doubtful') ||
    s.includes('inactive') ||
    s.includes('suspend') ||
    s === 'ir' ||
    s.includes('injur')
  ) {
    return { isConfirmedOut: true, isWatch: false };
  }
  if (
    s.includes('questionable') ||
    s.includes('day-to-day') ||
    s.includes('day to day') ||
    s.includes('gtd') ||
    s.includes('game-time')
  ) {
    return { isConfirmedOut: false, isWatch: true };
  }
  return { isConfirmedOut: false, isWatch: false };
}

async function getTeams(): Promise<TeamInfo[]> {
  const now = Date.now();
  if (TEAMS_CACHE.expiresAt > now && TEAMS_CACHE.data.length > 0) return TEAMS_CACHE.data;

  const res = await fetch(NBA_TEAMS_URL, { cache: 'no-store' });
  if (!res.ok) return TEAMS_CACHE.data;
  const json = await res.json();
  const raw: any[] = json?.sports?.[0]?.leagues?.[0]?.teams || [];
  const teams: TeamInfo[] = raw
    .map((entry: any) => {
      const t = entry?.team || {};
      const id = String(t.id || '');
      const name = String(t.displayName || '');
      const abbr = String(t.abbreviation || '');
      const rawKeys = [name, t.shortDisplayName, t.name, t.location, abbr]
        .filter(Boolean)
        .map((v: any) => normTeamKey(String(v)));
      return { id, name, abbr, keys: Array.from(new Set(rawKeys)) };
    })
    .filter((t: TeamInfo) => t.id && t.name);

  TEAMS_CACHE.data = teams;
  TEAMS_CACHE.expiresAt = now + TEAMS_TTL_MS;
  return teams;
}

function resolveTeam(teams: TeamInfo[], inputName: string): TeamInfo | null {
  const target = normTeamKey(inputName);
  const rawTarget = (inputName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!target && !rawTarget) return null;

  for (const t of teams) {
    if (t.keys.includes(target) || t.keys.includes(rawTarget)) return t;
  }
  for (const t of teams) {
    if (t.keys.some(k => k && (k.includes(target) || target.includes(k)))) return t;
  }
  return null;
}

async function getInjuriesMap(): Promise<Map<string, InjuryEntry[]>> {
  const now = Date.now();
  if (INJURIES_CACHE.expiresAt > now) return INJURIES_CACHE.data;

  const res = await fetch(NBA_INJURIES_URL, { cache: 'no-store' });
  if (!res.ok) return INJURIES_CACHE.data;
  const json = await res.json();
  const rawTeams: any[] = Array.isArray(json?.injuries) ? json.injuries : [];
  const map = new Map<string, InjuryEntry[]>();

  for (const teamEntry of rawTeams) {
    const displayName = String(teamEntry?.displayName || teamEntry?.team?.displayName || '');
    if (!displayName) continue;
    const list: InjuryEntry[] = [];
    for (const inj of teamEntry?.injuries || []) {
      const name = String(inj?.athlete?.displayName || '').trim();
      const status = String(inj?.status || '').trim();
      const { isConfirmedOut, isWatch } = classifyInjuryStatus(status);
      if (!name || (!isConfirmedOut && !isWatch)) continue;
      const detail = inj?.shortComment ? String(inj.shortComment).trim() : undefined;
      const date = inj?.date ? String(inj.date).trim() : undefined;
      const isSeasonEnding = Boolean(
        detail && /remainder of the season|out for the season|season-ending/i.test(detail)
      );
      list.push({
        name,
        normName: normalizePlayerKey(name),
        status,
        isConfirmedOut,
        isWatch,
        detail,
        date,
        isSeasonEnding,
      });
    }
    map.set(normTeamKey(displayName), list);
    map.set(displayName.toLowerCase().replace(/[^a-z0-9]/g, ''), list);
  }

  INJURIES_CACHE.data = map;
  INJURIES_CACHE.expiresAt = now + INJURIES_TTL_MS;
  return map;
}

async function getRoster(teamId: string): Promise<RosterEntry[]> {
  const now = Date.now();
  const cached = ROSTER_CACHE.get(teamId);
  if (cached && cached.expiresAt > now) return cached.data;

  const res = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${teamId}/roster`,
    { cache: 'no-store' }
  );
  if (!res.ok) return [];
  const json = await res.json();
  const raw = Array.isArray(json?.athletes) ? json.athletes : [];
  const flat = raw.flatMap((entry: any) => (Array.isArray(entry?.items) ? entry.items : [entry]));
  const roster: RosterEntry[] = flat
    .map((a: any) => {
      const athleteId = String(a?.id || '');
      const name = String(a?.displayName || '').trim();
      const position = String(a?.position?.abbreviation || a?.position?.displayName || '').trim();
      return {
        athleteId,
        name,
        normName: normalizePlayerKey(name),
        position,
        posGroup: mapPositionGroup(position),
      };
    })
    .filter((r: RosterEntry) => r.athleteId && r.name);

  ROSTER_CACHE.set(teamId, { expiresAt: now + ROSTER_TTL_MS, data: roster });
  return roster;
}

async function getCompletedScheduleEventIds(teamId: string): Promise<string[]> {
  const now = Date.now();
  const cached = SCHEDULE_CACHE.get(teamId);
  if (cached && cached.expiresAt > now) return cached.completedEventIds;

  const res = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${teamId}/schedule?seasontype=2`,
    { cache: 'no-store' }
  );
  if (!res.ok) return [];
  const json = await res.json();
  const events: any[] = Array.isArray(json?.events) ? json.events : [];
  const completed: string[] = [];

  for (const ev of events) {
    const id = String(ev?.id || '');
    const comp = ev?.competitions?.[0];
    const isCompleted =
      Boolean(comp?.status?.type?.completed) ||
      String(comp?.status?.type?.state || '').toLowerCase() === 'post';
    if (id && isCompleted) completed.push(id);
  }

  SCHEDULE_CACHE.set(teamId, { expiresAt: now + SCHEDULE_TTL_MS, completedEventIds: completed });
  return completed;
}

async function getPlayerLog(athleteId: string): Promise<PlayerLogData | null> {
  const now = Date.now();
  const cached = GAMELOG_CACHE.get(athleteId);
  if (cached && cached.expiresAt > now) return cached.data;

  try {
    const res = await fetch(
      `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${athleteId}/gamelog`,
      { cache: 'no-store' }
    );
    if (!res.ok) {
      GAMELOG_CACHE.set(athleteId, { expiresAt: now + GAMELOG_TTL_MS, data: null });
      return null;
    }

    const data = await res.json();
    const statNames: string[] = Array.isArray(data?.names) ? data.names : [];
    const seasonTypes: any[] = Array.isArray(data?.seasonTypes) ? data.seasonTypes : [];
    const regSeason =
      seasonTypes.find(st => /regular/i.test(String(st?.displayName || ''))) || seasonTypes[0];
    const rawEvents: any[] = Array.isArray(regSeason?.categories)
      ? regSeason.categories.flatMap((c: any) => (Array.isArray(c?.events) ? c.events : []))
      : [];

    const minIdx = statNames.indexOf('minutes');
    const ptsIdx = statNames.indexOf('points');
    const astIdx = statNames.indexOf('assists');
    const rebIdx = statNames.indexOf('totalRebounds');

    const seen = new Set<string>();
    const games: GameRow[] = [];
    let latestGameDateMs = 0;

    for (const e of rawEvents) {
      const eventId = String(e?.eventId || '');
      if (!eventId || seen.has(eventId)) continue;
      const stats = Array.isArray(e?.stats) ? e.stats : [];
      const min = minIdx !== -1 ? parseMinutes(stats[minIdx]) : 0;
      if (min <= 0) continue;
      seen.add(eventId);
      const evDateMs = new Date(data?.events?.[eventId]?.gameDate || 0).getTime();
      if (Number.isFinite(evDateMs) && evDateMs > latestGameDateMs) {
        latestGameDateMs = evDateMs;
      }
      games.push({
        eventId,
        min,
        pts: ptsIdx !== -1 ? toNum(stats[ptsIdx]) : 0,
        ast: astIdx !== -1 ? toNum(stats[astIdx]) : 0,
        reb: rebIdx !== -1 ? toNum(stats[rebIdx]) : 0,
      });
    }

    const gamesPlayed = games.length;
    const sum = (fn: (g: GameRow) => number) => games.reduce((acc, g) => acc + fn(g), 0);

    const parsed: PlayerLogData = {
      athleteId,
      games,
      playedEventIds: seen,
      latestGameDateMs,
      gamesPlayed,
      ppg: gamesPlayed > 0 ? sum(g => g.pts) / gamesPlayed : 0,
      apg: gamesPlayed > 0 ? sum(g => g.ast) / gamesPlayed : 0,
      rpg: gamesPlayed > 0 ? sum(g => g.reb) / gamesPlayed : 0,
      mpg: gamesPlayed > 0 ? sum(g => g.min) / gamesPlayed : 0,
    };

    GAMELOG_CACHE.set(athleteId, { expiresAt: now + GAMELOG_TTL_MS, data: parsed });
    return parsed;
  } catch {
    GAMELOG_CACHE.set(athleteId, { expiresAt: now + GAMELOG_TTL_MS, data: null });
    return null;
  }
}

function avgStat(rows: GameRow[], field: 'pts' | 'ast' | 'reb' | 'min'): number | null {
  if (rows.length === 0) return null;
  const total = rows.reduce((acc, r) => acc + r[field], 0);
  return round1(total / rows.length);
}

function sumMissing(triggers: InjuryTrigger[]): MissingTotals {
  return {
    ppg: round1(triggers.reduce((acc, t) => acc + t.ppg, 0)),
    apg: round1(triggers.reduce((acc, t) => acc + t.apg, 0)),
    rpg: round1(triggers.reduce((acc, t) => acc + t.rpg, 0)),
    mpg: round1(triggers.reduce((acc, t) => acc + t.mpg, 0)),
  };
}

function findInjuryForRosterPlayer(
  injuries: InjuryEntry[],
  player: RosterEntry
): InjuryEntry | undefined {
  const exact = injuries.find(i => i.normName === player.normName);
  if (exact) return exact;
  return injuries.find(
    i => i.normName && (i.normName.includes(player.normName) || player.normName.includes(i.normName))
  );
}

async function buildTeamReport(
  team: TeamInfo,
  injuriesMap: Map<string, InjuryEntry[]>
): Promise<TeamOpportunityReport> {
  const now = Date.now();
  const cached = REPORT_CACHE.get(team.id);
  if (cached && cached.expiresAt > now) return cached.data;

  const teamInjuries =
    injuriesMap.get(normTeamKey(team.name)) ||
    injuriesMap.get(team.name.toLowerCase().replace(/[^a-z0-9]/g, '')) ||
    [];

  if (teamInjuries.length === 0) {
    const empty: TeamOpportunityReport = {
      teamId: team.id,
      teamName: team.name,
      abbr: team.abbr,
      keyAbsences: [],
      watchlistAbsences: [],
      combinedMissing: { ppg: 0, apg: 0, rpg: 0, mpg: 0 },
      beneficiaries: [],
    };
    REPORT_CACHE.set(team.id, { expiresAt: now + REPORT_TTL_MS, data: empty });
    return empty;
  }

  const [roster, completedEventIds] = await Promise.all([
    getRoster(team.id),
    getCompletedScheduleEventIds(team.id),
  ]);

  if (roster.length === 0) {
    return {
      teamId: team.id,
      teamName: team.name,
      abbr: team.abbr,
      keyAbsences: [],
      watchlistAbsences: [],
      combinedMissing: { ppg: 0, apg: 0, rpg: 0, mpg: 0 },
      beneficiaries: [],
    };
  }

  // Fetch season gamelogs in parallel (cached 30 min per athlete)
  const logEntries = await Promise.all(
    roster.map(async player => ({
      player,
      log: await getPlayerLog(player.athleteId),
      injury: findInjuryForRosterPlayer(teamInjuries, player),
    }))
  );

  const valid = logEntries.filter(e => e.log && e.log.gamesPlayed >= 3) as Array<{
    player: RosterEntry;
    log: PlayerLogData;
    injury?: InjuryEntry;
  }>;

  if (valid.length === 0) {
    return {
      teamId: team.id,
      teamName: team.name,
      abbr: team.abbr,
      keyAbsences: [],
      watchlistAbsences: [],
      combinedMissing: { ppg: 0, apg: 0, rpg: 0, mpg: 0 },
      beneficiaries: [],
    };
  }

  // Rank top-2 PPG, APG, RPG and top-3 MPG across the team
  const top2Pts = new Set(
    [...valid].sort((a, b) => b.log.ppg - a.log.ppg).slice(0, 2).map(e => e.player.athleteId)
  );
  const top2Ast = new Set(
    [...valid].sort((a, b) => b.log.apg - a.log.apg).slice(0, 2).map(e => e.player.athleteId)
  );
  const top2Reb = new Set(
    [...valid].sort((a, b) => b.log.rpg - a.log.rpg).slice(0, 2).map(e => e.player.athleteId)
  );
  const top3Min = new Set(
    [...valid].sort((a, b) => b.log.mpg - a.log.mpg).slice(0, 3).map(e => e.player.athleteId)
  );

  const keyAbsences: InjuryTrigger[] = [];
  const watchlistAbsences: InjuryTrigger[] = [];

  for (const e of valid) {
    if (!e.injury) continue;

    // Ignore long-term / season-ending injuries older than 7 days whose minutes have already leveled out
    // (unless the player actually suited up within the last 7 days or is Questionable/GTD).
    if (e.injury.isConfirmedOut) {
      const injDateMs = e.injury.date ? new Date(e.injury.date).getTime() : NaN;
      const injOlderThanWeek = Number.isFinite(injDateMs) && now - injDateMs > STALE_INJURY_MS;
      const playedRecently =
        e.log.latestGameDateMs > 0 && now - e.log.latestGameDateMs <= STALE_INJURY_MS;
      if (injOlderThanWeek && !playedRecently) {
        continue;
      }
      if (e.injury.isSeasonEnding && !playedRecently && injOlderThanWeek) {
        continue;
      }
    }

    const topCategories: OpportunityCategory[] = [];
    if (top2Pts.has(e.player.athleteId)) topCategories.push('PTS');
    if (top2Ast.has(e.player.athleteId)) topCategories.push('AST');
    if (top2Reb.has(e.player.athleteId)) topCategories.push('REB');
    const isHighMinutesStarter = top3Min.has(e.player.athleteId) && e.log.mpg >= 25;

    if (topCategories.length === 0 && !isHighMinutesStarter) continue;

    const trigger: InjuryTrigger = {
      athleteId: e.player.athleteId,
      name: e.player.name,
      position: e.player.position,
      posGroup: e.player.posGroup,
      status: e.injury.status,
      isConfirmedOut: e.injury.isConfirmedOut,
      detail: e.injury.detail,
      ppg: round1(e.log.ppg),
      apg: round1(e.log.apg),
      rpg: round1(e.log.rpg),
      mpg: round1(e.log.mpg),
      gamesPlayed: e.log.gamesPlayed,
      topCategories,
      isHighMinutesStarter,
    };

    if (e.injury.isConfirmedOut) {
      keyAbsences.push(trigger);
    } else if (e.injury.isWatch) {
      watchlistAbsences.push(trigger);
    }
  }

  // Sort most impactful absences first
  const sortTriggers = (a: InjuryTrigger, b: InjuryTrigger) =>
    b.ppg + b.apg * 1.5 + b.rpg * 1.1 - (a.ppg + a.apg * 1.5 + a.rpg * 1.1);
  keyAbsences.sort(sortTriggers);
  watchlistAbsences.sort(sortTriggers);

  const activeTriggers = keyAbsences.length > 0 ? keyAbsences : watchlistAbsences;
  const isWatchOnly = keyAbsences.length === 0 && watchlistAbsences.length > 0;
  const combinedMissing = sumMissing(keyAbsences.length > 0 ? keyAbsences : watchlistAbsences);

  if (activeTriggers.length === 0) {
    const clean: TeamOpportunityReport = {
      teamId: team.id,
      teamName: team.name,
      abbr: team.abbr,
      keyAbsences: [],
      watchlistAbsences: [],
      combinedMissing: { ppg: 0, apg: 0, rpg: 0, mpg: 0 },
      beneficiaries: [],
    };
    REPORT_CACHE.set(team.id, { expiresAt: now + REPORT_TTL_MS, data: clean });
    return clean;
  }

  // Precompute absent eventIds per trigger
  const triggerLogMap = new Map<string, PlayerLogData>();
  for (const e of valid) triggerLogMap.set(e.player.athleteId, e.log);

  const completedSet = new Set(completedEventIds);
  const triggerMissedEvents = new Map<string, Set<string>>();
  for (const t of activeTriggers) {
    const tLog = triggerLogMap.get(t.athleteId);
    const missed = new Set<string>();
    if (tLog && completedSet.size > 0) {
      for (const evId of completedSet) {
        if (!tLog.playedEventIds.has(evId)) missed.add(evId);
      }
    }
    triggerMissedEvents.set(t.athleteId, missed);
  }

  // Stacked missing categories across all active triggers
  const missingCategories = new Set<OpportunityCategory>();
  for (const t of activeTriggers) {
    for (const c of t.topCategories) missingCategories.add(c);
  }
  if (missingCategories.size === 0) missingCategories.add('PTS');

  const minMpgFloor = activeTriggers.length >= 4 ? 0 : activeTriggers.length >= 2 ? 10 : 14;
  const minScoreFloor = activeTriggers.length >= 3 ? 20 : 32;

  // Evaluate healthy active teammates
  const candidates = valid.filter(e => !e.injury && e.log.mpg >= minMpgFloor);
  const beneficiaries: BeneficiaryOpportunity[] = [];

  for (const c of candidates) {
    // Rank relevant triggers: same position group first, then highest impact
    const relevantTriggers = [...activeTriggers].sort((a, b) => {
      const aPosMatch = a.posGroup !== 'unknown' && a.posGroup === c.player.posGroup ? 1 : 0;
      const bPosMatch = b.posGroup !== 'unknown' && b.posGroup === c.player.posGroup ? 1 : 0;
      if (aPosMatch !== bPosMatch) return bPosMatch - aPosMatch;
      return sortTriggers(a, b);
    });

    const primaryTrigger = relevantTriggers[0];
    const primaryMissed = triggerMissedEvents.get(primaryTrigger.athleteId) || new Set<string>();

    // Games where candidate played WITH vs WITHOUT the primary absent star
    const withGames: GameRow[] = [];
    const withoutGames: GameRow[] = [];
    for (const g of c.log.games) {
      if (primaryMissed.has(g.eventId)) {
        withoutGames.push(g);
      } else if (completedSet.has(g.eventId) || triggerLogMap.get(primaryTrigger.athleteId)?.playedEventIds.has(g.eventId)) {
        withGames.push(g);
      }
    }

    const withMpg = avgStat(withGames, 'min');
    const withoutMpg = avgStat(withoutGames, 'min');
    const minDelta =
      withMpg !== null && withoutMpg !== null ? round1(withoutMpg - withMpg) : null;

    const buildSplit = (cat: OpportunityCategory, field: 'pts' | 'ast' | 'reb'): StatSplit => {
      const seasonAvg = round1(
        field === 'pts' ? c.log.ppg : field === 'ast' ? c.log.apg : c.log.rpg
      );
      const withAvg = avgStat(withGames, field);
      const withoutAvg = avgStat(withoutGames, field);
      const delta =
        withAvg !== null && withoutAvg !== null ? round1(withoutAvg - withAvg) : null;
      return {
        category: cat,
        seasonAvg,
        withAvg,
        withoutAvg,
        delta,
        gamesWith: withGames.length,
        gamesWithout: withoutGames.length,
        confidence: confidenceFromGames(withoutGames.length),
      };
    };

    const allSplits: StatSplit[] = [
      buildSplit('PTS', 'pts'),
      buildSplit('AST', 'ast'),
      buildSplit('REB', 'reb'),
    ];

    // Weight categories by (1) injured team need, (2) position match, (3) real split delta
    const posMatch =
      primaryTrigger.posGroup !== 'unknown' && primaryTrigger.posGroup === c.player.posGroup;

    const catScores: Record<OpportunityCategory, number> = { PTS: 0, AST: 0, REB: 0 };
    for (const sp of allSplits) {
      const catNeeded = missingCategories.has(sp.category);
      const isRoleFit =
        (sp.category === 'PTS' && (c.log.ppg >= 10 || posMatch)) ||
        (sp.category === 'AST' && (c.log.apg >= 2.5 || c.player.posGroup === 'guard')) ||
        (sp.category === 'REB' && (c.log.rpg >= 4 || c.player.posGroup === 'big'));

      let s = 0;
      if (catNeeded) s += 25;
      if (posMatch) s += 16;
      if (isRoleFit) s += 10;

      // Actual usage/minutes & stat split evidence
      if (sp.delta !== null && sp.gamesWithout >= 1) {
        const mult = sp.category === 'PTS' ? 3.2 : sp.category === 'AST' ? 7 : 5.5;
        const sampleWeight = sp.gamesWithout >= 4 ? 1.0 : sp.gamesWithout >= 2 ? 0.75 : 0.45;
        if (sp.delta > 0) s += Math.min(40, sp.delta * mult * sampleWeight);
        else if (sp.delta < -1) s -= 10;
      }

      if (minDelta !== null && minDelta > 0) {
        const sampleWeight = withoutGames.length >= 4 ? 1.0 : withoutGames.length >= 2 ? 0.75 : 0.45;
        s += Math.min(20, minDelta * 3.0 * sampleWeight);
      }

      // Bonus for multiple stacked injuries opening up big volume
      if (activeTriggers.length >= 2) s += 12;

      // Give solid baseline to high-usage remaining teammates (e.g. #2/#3 scorer when #1 is out)
      if (sp.category === 'PTS' && c.log.ppg >= 13) s += 12;
      if (sp.category === 'AST' && c.log.apg >= 4) s += 10;
      if (sp.category === 'REB' && c.log.rpg >= 6) s += 10;

      catScores[sp.category] = Math.round(s);
    }

    const orderedCats = (['PTS', 'AST', 'REB'] as OpportunityCategory[]).sort(
      (a, b) => catScores[b] - catScores[a]
    );
    const primaryCategory = orderedCats[0];
    const topScore = catScores[primaryCategory];

    if (topScore < minScoreFloor) continue;

    const highlightedCats = orderedCats.filter(
      cat => catScores[cat] >= minScoreFloor + 4 || (cat === primaryCategory && topScore >= minScoreFloor)
    );
    const bestSplit = allSplits.find(s => s.category === primaryCategory) || allSplits[0];

    let tier: OpportunityTier = 'boost';
    if (isWatchOnly) {
      tier = 'watch';
    } else if (
      topScore >= 68 ||
      (activeTriggers.length >= 2 && topScore >= 55) ||
      (bestSplit.gamesWithout >= 2 &&
        ((bestSplit.category === 'PTS' && (bestSplit.delta ?? 0) >= 3.5) ||
          (bestSplit.category === 'AST' && (bestSplit.delta ?? 0) >= 1.5) ||
          (bestSplit.category === 'REB' && (bestSplit.delta ?? 0) >= 2.0)))
    ) {
      tier = 'big_boost';
    }

    const triggerSummaryNames = activeTriggers.slice(0, 2).map(t => t.name);
    const extraCount = activeTriggers.length - triggerSummaryNames.length;
    const reasonSummary =
      `${triggerSummaryNames.join(' + ')}` +
      (extraCount > 0 ? ` +${extraCount} more` : '') +
      ` ${isWatchOnly ? 'questionable' : 'out'}`;

    beneficiaries.push({
      athleteId: c.player.athleteId,
      name: c.player.name,
      teamName: team.name,
      position: c.player.position,
      posGroup: c.player.posGroup,
      tier,
      isWatchOnly,
      categories: highlightedCats.slice(0, activeTriggers.length >= 3 ? 3 : 2),
      primaryCategory,
      score: topScore,
      reasonSummary,
      triggers: relevantTriggers.map(t => ({
        name: t.name,
        status: t.status,
        isConfirmedOut: t.isConfirmedOut,
        posGroup: t.posGroup,
        ppg: t.ppg,
        apg: t.apg,
        rpg: t.rpg,
        mpg: t.mpg,
        topCategories: t.topCategories,
      })),
      combinedMissing,
      splitSourceLabel: primaryTrigger.name,
      splits: allSplits,
      minutesSplit: {
        seasonMpg: round1(c.log.mpg),
        withMpg,
        withoutMpg,
        delta: minDelta,
        gamesWith: withGames.length,
        gamesWithout: withoutGames.length,
      },
      bestSplit,
      sampleGamesWithout: withoutGames.length,
      confidence: confidenceFromGames(withoutGames.length),
    });
  }

  // Keep all qualifying beneficiaries on heavily injured teams so backups aren't dropped
  // (e.g. a depleted OKC roster where 5+ rotation players are out).
  beneficiaries.sort((a, b) => b.score - a.score);
  const maxBeneficiaries = activeTriggers.length >= 3 ? 10 : activeTriggers.length >= 2 ? 6 : 5;
  const topBeneficiaries = beneficiaries.slice(0, maxBeneficiaries);

  const report: TeamOpportunityReport = {
    teamId: team.id,
    teamName: team.name,
    abbr: team.abbr,
    keyAbsences,
    watchlistAbsences,
    combinedMissing,
    beneficiaries: topBeneficiaries,
  };

  REPORT_CACHE.set(team.id, { expiresAt: now + REPORT_TTL_MS, data: report });
  return report;
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const awayTeam = sp.get('awayTeam') || '';
    const homeTeam = sp.get('homeTeam') || '';
    const singleTeam = sp.get('team') || '';

    const requestedNames = singleTeam
      ? [singleTeam]
      : [awayTeam, homeTeam].filter(Boolean);

    if (requestedNames.length === 0) {
      return NextResponse.json(
        { success: false, reports: {}, byPlayerName: {}, message: 'Provide awayTeam/homeTeam or team' },
        { status: 400 }
      );
    }

    const [teams, injuriesMap] = await Promise.all([getTeams(), getInjuriesMap()]);
    const resolved = requestedNames
      .map(n => resolveTeam(teams, n))
      .filter((t): t is TeamInfo => t !== null);

    const reportList = await Promise.all(resolved.map(t => buildTeamReport(t, injuriesMap)));

    const reports: Record<string, TeamOpportunityReport> = {};
    const byPlayerName: Record<string, BeneficiaryOpportunity> = {};

    for (const r of reportList) {
      reports[normTeamKey(r.teamName)] = r;
      for (const b of r.beneficiaries) {
        byPlayerName[normalizePlayerKey(b.name)] = b;
      }
    }

    return NextResponse.json(
      {
        success: true,
        reports,
        byPlayerName,
        teamReports: reportList,
        updatedAt: new Date().toISOString(),
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=600',
        },
      }
    );
  } catch (err: any) {
    console.error('Error in /api/nba-opportunity:', err);
    return NextResponse.json(
      { success: false, reports: {}, byPlayerName: {}, teamReports: [], error: err?.message },
      { status: 200 }
    );
  }
}
