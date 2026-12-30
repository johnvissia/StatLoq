import { NextRequest, NextResponse } from 'next/server';
import { power4ConferenceMap } from '@/lib/power-4-teams';

export const dynamic = 'force-dynamic';

export type DirectorySport =
  | 'NFL'
  | 'NBA'
  | 'NCAAM'
  | 'MLB'
  | 'NHL'
  | 'EPL'
  | 'UCL'
  | 'LALIGA'
  | 'BUNDESLIGA'
  | 'SERIE A'
  | 'LIGUE 1';

export interface RankedStat {
  value: number | null;
  display: string;
  rank: number | null;
}

export interface TeamDirectoryEntry {
  id: string;
  name: string;
  shortName: string;
  abbr: string;
  logo: string;
  color?: string;
  altColor?: string;
  record: string;
  winPct: number;
  conference?: string;
  conferenceAbbr?: string;
  division?: string;
  // Standings context
  streak?: string;
  playoffSeed?: number | null;
  clincher?: string;
  clincherLabel?: string;
  pointDiff?: RankedStat;
  homeRecord?: string;
  roadRecord?: string;
  divRecord?: string;
  confRecord?: string;
  lastTen?: string;
  isLateSeason?: boolean;
  // NFL Offense & Defense
  totalOff?: RankedStat;
  totalDef?: RankedStat;
  passOff?: RankedStat;
  passDef?: RankedStat;
  rushOff?: RankedStat;
  rushDef?: RankedStat;
  thirdDownOff?: RankedStat;
  fourthDownOff?: RankedStat;
  takeaways?: RankedStat;
  giveaways?: RankedStat;
  turnoverDiff?: RankedStat;
  sacksDef?: RankedStat;
  sacksAllowed?: RankedStat;
  // NBA Offense & Defense
  ortg?: RankedStat;
  drtg?: RankedStat;
  fgPct?: RankedStat;
  oppFgPct?: RankedStat;
  threePtPct?: RankedStat;
  assists?: RankedStat;
  rebounds?: RankedStat;
  defRebounds?: RankedStat;
  steals?: RankedStat;
  blocks?: RankedStat;
  turnovers?: RankedStat;
  // Shared Scoring
  ppg?: RankedStat;
  papg?: RankedStat;
  // Soccer
  points?: number;
  gf?: number;
  ga?: number;
  gd?: string;
}

const CACHE_VERSION = 'v2';
const CACHE = new Map<string, { expiresAt: number; teams: TeamDirectoryEntry[] }>();
const TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function norm(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function cleanHex(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  return undefined;
}

function mkStat(v: number | null, opts?: { signed?: boolean; decimals?: number }): RankedStat {
  if (v === null || !Number.isFinite(v)) {
    return { value: null, display: '—', rank: null };
  }
  const decimals = opts?.decimals ?? 1;
  const rounded = decimals === 0 ? Math.round(v) : Number(v.toFixed(decimals));
  const core = decimals === 0 ? String(Math.round(rounded)) : rounded.toFixed(decimals);
  const display = opts?.signed && rounded > 0 ? `+${core}` : core;
  return { value: rounded, display, rank: null };
}

function assignRanks(
  rows: TeamDirectoryEntry[],
  getter: (t: TeamDirectoryEntry) => RankedStat | undefined,
  lowerIsBetter: boolean
) {
  const valid = rows
    .map(r => ({ stat: getter(r), val: getter(r)?.value }))
    .filter((x): x is { stat: RankedStat; val: number } => Boolean(x.stat) && typeof x.val === 'number' && Number.isFinite(x.val));

  valid.sort((a, b) => (lowerIsBetter ? a.val - b.val : b.val - a.val));

  let currentRank = 1;
  valid.forEach((item, idx) => {
    if (idx > 0 && Math.abs(item.val - valid[idx - 1].val) > 0.001) {
      currentRank = idx + 1;
    }
    item.stat.rank = currentRank;
  });
}

function pickLogo(teamObj: any): string {
  if (typeof teamObj?.logo === 'string' && teamObj.logo) return teamObj.logo;
  const arr = Array.isArray(teamObj?.logos) ? teamObj.logos : [];
  return arr[0]?.href || '';
}

function getConfAbbr(confName: string): string {
  const lower = confName.toLowerCase();
  if (lower.includes('national football')) return 'NFC';
  if (lower.includes('american football')) return 'AFC';
  if (lower.includes('eastern')) return 'East';
  if (lower.includes('western')) return 'West';
  if (lower.includes('national league')) return 'NL';
  if (lower.includes('american league')) return 'AL';
  return confName;
}

function formatClincherLabel(code: string, desc: string): string {
  const c = code.toLowerCase().trim();
  if (c === '*') return 'Clinched #1 Seed';
  if (c === 'z') return desc && /bye|home/i.test(desc) ? 'Clinched #1 Seed' : 'Clinched Division';
  if (c === 'y') return 'Clinched Division';
  if (c === 'x') return 'Clinched Playoffs';
  if (c === 'e') return 'Eliminated';
  if (desc) return desc.replace(/Berth$/i, '').trim() || desc;
  return '';
}

interface StandingMeta {
  record: string;
  winPct: number;
  division?: string;
  conference?: string;
  conferenceAbbr?: string;
  streak?: string;
  playoffSeed?: number | null;
  clincher?: string;
  clincherLabel?: string;
  pointDiffVal?: number | null;
  homeRecord?: string;
  roadRecord?: string;
  divRecord?: string;
  confRecord?: string;
  lastTen?: string;
  gamesPlayed: number;
}

function extractStandingEntries(standingsJson: any): Array<{ entry: any; groupName: string; conferenceName: string }> {
  const out: Array<{ entry: any; groupName: string; conferenceName: string }> = [];
  const walk = (node: any, confName: string) => {
    if (!node) return;
    const nodeName = String(node.name || node.abbreviation || '');
    const isConf = /conference|league/i.test(nodeName) && !/north|south|east|west|central|pacific|atlantic|metropolitan|division/i.test(nodeName);
    const nextConf = isConf ? nodeName : (confName || nodeName);
    if (Array.isArray(node?.standings?.entries)) {
      for (const e of node.standings.entries) {
        out.push({ entry: e, groupName: nodeName, conferenceName: nextConf });
      }
    }
    if (Array.isArray(node?.children)) {
      for (const c of node.children) walk(c, nextConf);
    }
  };
  walk(standingsJson, '');
  return out;
}

function getStandingStat(entry: any, names: string[]): { val: number | null; display: string; description: string } {
  const stats: any[] = Array.isArray(entry?.stats) ? entry.stats : [];
  for (const name of names) {
    const found = stats.find(s => s?.name === name);
    if (found) {
      const val = typeof found.value === 'number' && Number.isFinite(found.value)
        ? found.value
        : Number.isFinite(Number(found.displayValue))
          ? Number(found.displayValue)
          : null;
      return {
        val,
        display: String(found.displayValue ?? (val !== null ? val : '')),
        description: String(found.description || ''),
      };
    }
  }
  return { val: null, display: '', description: '' };
}

function extractOverallRecord(entry: any, isSoccer = false): string {
  const explicit = getStandingStat(entry, ['overall', 'Division Standings', 'Conference Standings']).display;
  if (explicit) return explicit;
  const wins = getStandingStat(entry, ['wins']).val;
  const losses = getStandingStat(entry, ['losses']).val;
  const ties = getStandingStat(entry, ['ties', 'otLosses']).val;
  if (wins !== null && losses !== null) {
    if (isSoccer && ties !== null) return `${wins}-${ties}-${losses}`;
    if (ties !== null && ties > 0) return `${wins}-${losses}-${ties}`;
    return `${wins}-${losses}`;
  }
  return '—';
}

function extractStandingMeta(entry: any, groupName: string, conferenceName: string, isSoccer = false): StandingMeta {
  const wins = getStandingStat(entry, ['wins']).val ?? 0;
  const losses = getStandingStat(entry, ['losses']).val ?? 0;
  const ties = getStandingStat(entry, ['ties', 'otLosses']).val ?? 0;
  const gp = wins + losses + ties;
  const winPct = getStandingStat(entry, ['winPercent']).val ?? (gp > 0 ? wins / gp : 0);

  const clincherStat = getStandingStat(entry, ['clincher']);
  const clincherCode = clincherStat.display.trim();
  const clincherLabel = clincherCode ? formatClincherLabel(clincherCode, clincherStat.description) : undefined;

  const seedRaw = getStandingStat(entry, ['playoffSeed']).val;
  const diffRaw = getStandingStat(entry, ['pointDifferential', 'differential']).val;

  return {
    record: extractOverallRecord(entry, isSoccer),
    winPct,
    division: groupName || undefined,
    conference: conferenceName || undefined,
    conferenceAbbr: conferenceName ? getConfAbbr(conferenceName) : undefined,
    streak: getStandingStat(entry, ['streak']).display || undefined,
    playoffSeed: seedRaw !== null && Number.isFinite(seedRaw) ? Math.round(seedRaw) : null,
    clincher: clincherCode || undefined,
    clincherLabel,
    pointDiffVal: diffRaw,
    homeRecord: getStandingStat(entry, ['Home']).display || undefined,
    roadRecord: getStandingStat(entry, ['Road']).display || undefined,
    divRecord: getStandingStat(entry, ['vs. Div.', 'divisionRecord']).display || undefined,
    confRecord: getStandingStat(entry, ['vs. Conf.']).display || undefined,
    lastTen: getStandingStat(entry, ['Last Ten Games']).display || undefined,
    gamesPlayed: gp,
  };
}

function getCategoryValue(
  categories: any[],
  defs: any[],
  catName: string,
  occurrence: number,
  fieldName: string
): number | null {
  const matches = categories.filter(c => c?.name === catName);
  const cat = matches[occurrence];
  const def = defs.find(d => d?.name === catName && Array.isArray(d?.names));
  if (!cat || !def || !Array.isArray(cat.values)) return null;
  const idx = def.names.indexOf(fieldName);
  if (idx === -1) return null;
  const v = Number(cat.values[idx]);
  return Number.isFinite(v) ? v : null;
}

async function fetchJsonSafe(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchTeamColors(sportPath: string): Promise<Map<string, { color?: string; altColor?: string }>> {
  const map = new Map<string, { color?: string; altColor?: string }>();
  const data = await fetchJsonSafe(`https://site.api.espn.com/apis/site/v2/sports/${sportPath}/teams?limit=150`);
  const list: any[] = data?.sports?.[0]?.leagues?.[0]?.teams || [];
  for (const item of list) {
    const team = item?.team || {};
    const id = String(team.id || '');
    if (!id) continue;
    map.set(id, {
      color: cleanHex(team.color),
      altColor: cleanHex(team.alternateColor),
    });
  }
  return map;
}

function getNflSeasonCandidates(): number[] {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const primary = m >= 8 ? y : y - 1;
  return [primary, primary - 1];
}

function getNbaSeasonCandidates(): number[] {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const primary = m >= 10 ? y + 1 : y;
  return [primary, primary - 1];
}

async function buildNflDirectory(): Promise<TeamDirectoryEntry[]> {
  let byTeam: any = null;
  const [standings, colors] = await Promise.all([
    fetchJsonSafe('https://site.api.espn.com/apis/v2/sports/football/nfl/standings?level=3'),
    fetchTeamColors('football/nfl'),
  ]);

  for (const season of getNflSeasonCandidates()) {
    const data = await fetchJsonSafe(
      `https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/statistics/byteam?season=${season}&seasontype=2&limit=35`
    );
    if (data && Array.isArray(data.teams) && data.teams.length > 0) {
      byTeam = data;
      break;
    }
  }

  const metaById = new Map<string, StandingMeta>();
  let maxGp = 0;
  if (standings) {
    for (const { entry, groupName, conferenceName } of extractStandingEntries(standings)) {
      const id = String(entry?.team?.id || '');
      if (!id) continue;
      const meta = extractStandingMeta(entry, groupName, conferenceName, false);
      maxGp = Math.max(maxGp, meta.gamesPlayed);
      metaById.set(id, meta);
    }
  }
  // Last 4 weeks of the NFL 17-game season (week 15+ => maxGp >= 13)
  const isLateSeason = maxGp >= 13;

  const defs: any[] = Array.isArray(byTeam?.categories) ? byTeam.categories : [];
  const rawTeams: any[] = Array.isArray(byTeam?.teams) ? byTeam.teams : [];

  const rows: TeamDirectoryEntry[] = rawTeams.map(t => {
    const team = t.team || {};
    const id = String(team.id || '');
    const cats: any[] = Array.isArray(t.categories) ? t.categories : [];
    const meta = metaById.get(id);
    const clr = colors.get(id);

    const passOffVal = getCategoryValue(cats, defs, 'passing', 0, 'netPassingYardsPerGame');
    const passDefVal = getCategoryValue(cats, defs, 'passing', 1, 'netPassingYardsPerGame');
    const rushOffVal = getCategoryValue(cats, defs, 'rushing', 0, 'rushingYardsPerGame');
    const rushDefVal = getCategoryValue(cats, defs, 'rushing', 1, 'rushingYardsPerGame');
    const rawTotalOff = getCategoryValue(cats, defs, 'passing', 0, 'netYardsPerGame');
    const rawTotalDef = getCategoryValue(cats, defs, 'passing', 1, 'netYardsPerGame');
    const totalOffVal = rawTotalOff !== null
      ? rawTotalOff
      : passOffVal !== null && rushOffVal !== null
        ? passOffVal + rushOffVal
        : null;
    const totalDefVal = rawTotalDef !== null
      ? rawTotalDef
      : passDefVal !== null && rushDefVal !== null
        ? passDefVal + rushDefVal
        : null;
    const ppgVal = getCategoryValue(cats, defs, 'passing', 0, 'totalPointsPerGame');
    const papgVal = getCategoryValue(cats, defs, 'passing', 1, 'totalPointsPerGame');
    const thirdDownOffVal = getCategoryValue(cats, defs, 'miscellaneous', 0, 'thirdDownConvPct');
    const fourthDownOffVal = getCategoryValue(cats, defs, 'miscellaneous', 0, 'fourthDownConvPct');
    // Note: in ESPN NFL byteam misc, occurrence 0 holds team takeaways, giveaways, and turnover differential
    const takeawaysVal = getCategoryValue(cats, defs, 'miscellaneous', 0, 'totalTakeaways');
    const giveawaysVal = getCategoryValue(cats, defs, 'miscellaneous', 0, 'totalGiveaways');
    const toDiffVal = getCategoryValue(cats, defs, 'miscellaneous', 0, 'turnOverDifferential');
    const sacksDefVal = getCategoryValue(cats, defs, 'passing', 1, 'sacks');
    const sacksAllowedVal = getCategoryValue(cats, defs, 'passing', 0, 'sacks');

    return {
      id,
      name: String(team.displayName || ''),
      shortName: String(team.shortDisplayName || team.name || team.displayName || ''),
      abbr: String(team.abbreviation || ''),
      logo: pickLogo(team),
      color: clr?.color,
      altColor: clr?.altColor,
      record: meta?.record || '—',
      winPct: meta?.winPct ?? 0,
      conference: meta?.conference,
      conferenceAbbr: meta?.conferenceAbbr,
      division: meta?.division,
      streak: meta?.streak,
      playoffSeed: meta?.playoffSeed ?? null,
      clincher: meta?.clincher,
      clincherLabel: meta?.clincherLabel,
      pointDiff: mkStat(meta?.pointDiffVal ?? null, { signed: true, decimals: 0 }),
      homeRecord: meta?.homeRecord,
      roadRecord: meta?.roadRecord,
      divRecord: meta?.divRecord,
      confRecord: meta?.confRecord,
      isLateSeason,
      totalOff: mkStat(totalOffVal),
      totalDef: mkStat(totalDefVal),
      passOff: mkStat(passOffVal),
      passDef: mkStat(passDefVal),
      rushOff: mkStat(rushOffVal),
      rushDef: mkStat(rushDefVal),
      ppg: mkStat(ppgVal),
      papg: mkStat(papgVal),
      thirdDownOff: mkStat(thirdDownOffVal),
      fourthDownOff: mkStat(fourthDownOffVal),
      takeaways: mkStat(takeawaysVal, { decimals: 0 }),
      giveaways: mkStat(giveawaysVal, { decimals: 0 }),
      turnoverDiff: mkStat(toDiffVal, { signed: true, decimals: 0 }),
      sacksDef: mkStat(sacksDefVal, { decimals: 0 }),
      sacksAllowed: mkStat(sacksAllowedVal, { decimals: 0 }),
    };
  });

  assignRanks(rows, r => r.totalOff, false);
  assignRanks(rows, r => r.totalDef, true);
  assignRanks(rows, r => r.passOff, false);
  assignRanks(rows, r => r.passDef, true);
  assignRanks(rows, r => r.rushOff, false);
  assignRanks(rows, r => r.rushDef, true);
  assignRanks(rows, r => r.ppg, false);
  assignRanks(rows, r => r.papg, true);
  assignRanks(rows, r => r.thirdDownOff, false);
  assignRanks(rows, r => r.fourthDownOff, false);
  assignRanks(rows, r => r.takeaways, false);
  assignRanks(rows, r => r.giveaways, true);
  assignRanks(rows, r => r.turnoverDiff, false);
  assignRanks(rows, r => r.sacksDef, false);
  assignRanks(rows, r => r.sacksAllowed, true);
  assignRanks(rows, r => r.pointDiff, false);

  rows.sort((a, b) => b.winPct - a.winPct || a.name.localeCompare(b.name));
  return rows;
}

async function buildNbaDirectory(): Promise<TeamDirectoryEntry[]> {
  const [standings, colors] = await Promise.all([
    fetchJsonSafe('https://site.api.espn.com/apis/v2/sports/basketball/nba/standings?level=3'),
    fetchTeamColors('basketball/nba'),
  ]);

  let byTeam: any = null;
  for (const season of getNbaSeasonCandidates()) {
    const data = await fetchJsonSafe(
      `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byteam?season=${season}&seasontype=2&limit=35`
    );
    if (data && Array.isArray(data.teams) && data.teams.length > 0) {
      byTeam = data;
      break;
    }
  }

  const metaById = new Map<string, StandingMeta>();
  if (standings) {
    for (const { entry, groupName, conferenceName } of extractStandingEntries(standings)) {
      const id = String(entry?.team?.id || '');
      if (!id) continue;
      metaById.set(id, extractStandingMeta(entry, groupName, conferenceName, false));
    }
  }

  const defs: any[] = Array.isArray(byTeam?.categories) ? byTeam.categories : [];
  const rawTeams: any[] = Array.isArray(byTeam?.teams) ? byTeam.teams : [];

  const rows: TeamDirectoryEntry[] = rawTeams.map(t => {
    const team = t.team || {};
    const id = String(team.id || '');
    const cats: any[] = Array.isArray(t.categories) ? t.categories : [];
    const meta = metaById.get(id);
    const clr = colors.get(id);

    const ppgVal = getCategoryValue(cats, defs, 'offensive', 0, 'avgPoints');
    const papgVal = getCategoryValue(cats, defs, 'offensive', 1, 'avgPoints');
    const fgPctVal = getCategoryValue(cats, defs, 'offensive', 0, 'fieldGoalPct');
    const oppFgPctVal = getCategoryValue(cats, defs, 'offensive', 1, 'fieldGoalPct');
    const threePtPctVal = getCategoryValue(cats, defs, 'offensive', 0, 'threePointFieldGoalPct');
    const astVal = getCategoryValue(cats, defs, 'offensive', 0, 'avgAssists');
    const tovVal = getCategoryValue(cats, defs, 'offensive', 0, 'avgTurnovers');
    const rebVal = getCategoryValue(cats, defs, 'general', 0, 'avgRebounds');
    const drebVal = getCategoryValue(cats, defs, 'defensive', 0, 'avgDefensiveRebounds');
    const stlVal = getCategoryValue(cats, defs, 'defensive', 0, 'avgSteals');
    const blkVal = getCategoryValue(cats, defs, 'defensive', 0, 'avgBlocks');

    const offPts = getCategoryValue(cats, defs, 'offensive', 0, 'points');
    const offFga = getCategoryValue(cats, defs, 'offensive', 0, 'fieldGoalsAttempted');
    const offOrb = getCategoryValue(cats, defs, 'offensive', 0, 'offensiveRebounds');
    const offTo = getCategoryValue(cats, defs, 'offensive', 0, 'turnovers');
    const offFta = getCategoryValue(cats, defs, 'offensive', 0, 'freeThrowsAttempted');

    const oppPts = getCategoryValue(cats, defs, 'offensive', 1, 'points');
    const oppFga = getCategoryValue(cats, defs, 'offensive', 1, 'fieldGoalsAttempted');
    const oppOrb = getCategoryValue(cats, defs, 'offensive', 1, 'offensiveRebounds');
    const oppTo = getCategoryValue(cats, defs, 'offensive', 1, 'turnovers');
    const oppFta = getCategoryValue(cats, defs, 'offensive', 1, 'freeThrowsAttempted');

    let ortgVal: number | null = null;
    let drtgVal: number | null = null;
    if (
      offPts !== null && offFga !== null && offOrb !== null && offTo !== null && offFta !== null &&
      oppPts !== null && oppFga !== null && oppOrb !== null && oppTo !== null && oppFta !== null
    ) {
      const teamPoss = offFga - offOrb + offTo + 0.44 * offFta;
      const oppPoss = oppFga - oppOrb + oppTo + 0.44 * oppFta;
      const avgPoss = (teamPoss + oppPoss) / 2;
      if (avgPoss > 0) {
        ortgVal = (offPts / avgPoss) * 100;
        drtgVal = (oppPts / avgPoss) * 100;
      }
    }

    return {
      id,
      name: String(team.displayName || ''),
      shortName: String(team.shortDisplayName || team.name || team.displayName || ''),
      abbr: String(team.abbreviation || ''),
      logo: pickLogo(team),
      color: clr?.color,
      altColor: clr?.altColor,
      record: meta?.record || '—',
      winPct: meta?.winPct ?? 0,
      conference: meta?.conference,
      conferenceAbbr: meta?.conferenceAbbr,
      division: meta?.division,
      streak: meta?.streak,
      playoffSeed: meta?.playoffSeed ?? null,
      clincher: meta?.clincher,
      clincherLabel: meta?.clincherLabel,
      pointDiff: mkStat(meta?.pointDiffVal ?? null, { signed: true, decimals: 0 }),
      homeRecord: meta?.homeRecord,
      roadRecord: meta?.roadRecord,
      lastTen: meta?.lastTen,
      ortg: mkStat(ortgVal),
      drtg: mkStat(drtgVal),
      ppg: mkStat(ppgVal),
      papg: mkStat(papgVal),
      fgPct: mkStat(fgPctVal),
      oppFgPct: mkStat(oppFgPctVal),
      threePtPct: mkStat(threePtPctVal),
      assists: mkStat(astVal),
      rebounds: mkStat(rebVal),
      defRebounds: mkStat(drebVal),
      steals: mkStat(stlVal),
      blocks: mkStat(blkVal),
      turnovers: mkStat(tovVal),
    };
  });

  assignRanks(rows, r => r.ortg, false);
  assignRanks(rows, r => r.drtg, true);
  assignRanks(rows, r => r.ppg, false);
  assignRanks(rows, r => r.papg, true);
  assignRanks(rows, r => r.fgPct, false);
  assignRanks(rows, r => r.oppFgPct, true);
  assignRanks(rows, r => r.threePtPct, false);
  assignRanks(rows, r => r.assists, false);
  assignRanks(rows, r => r.rebounds, false);
  assignRanks(rows, r => r.defRebounds, false);
  assignRanks(rows, r => r.steals, false);
  assignRanks(rows, r => r.blocks, false);
  assignRanks(rows, r => r.turnovers, true);
  assignRanks(rows, r => r.pointDiff, false);

  rows.sort((a, b) => b.winPct - a.winPct || a.name.localeCompare(b.name));
  return rows;
}

async function buildStandingsDirectory(sport: DirectorySport): Promise<TeamDirectoryEntry[]> {
  const paths: Record<string, string> = {
    NCAAM: 'basketball/mens-college-basketball',
    MLB: 'baseball/mlb',
    NHL: 'hockey/nhl',
    EPL: 'soccer/eng.1',
    UCL: 'soccer/uefa.champions',
    LALIGA: 'soccer/esp.1',
    BUNDESLIGA: 'soccer/ger.1',
    'SERIE A': 'soccer/ita.1',
    'LIGUE 1': 'soccer/fra.1',
  };
  const path = paths[sport];
  if (!path) return [];

  const levelSuffix = ['MLB', 'NHL'].includes(sport) ? '?level=3' : '';
  const [json, colors] = await Promise.all([
    fetchJsonSafe(`https://site.api.espn.com/apis/v2/sports/${path}/standings${levelSuffix}`),
    fetchTeamColors(path),
  ]);
  if (!json) return [];

  const isSoccer = ['EPL', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1'].includes(sport);
  const rawEntries = extractStandingEntries(json);
  const seen = new Set<string>();
  const rows: TeamDirectoryEntry[] = [];

  for (const { entry, groupName, conferenceName } of rawEntries) {
    const team = entry?.team || {};
    const id = String(team.id || '');
    const name = String(team.displayName || '');
    if (!id || !name || seen.has(id)) continue;

    let conference: string | undefined;
    if (sport === 'NCAAM') {
      const mapped = power4ConferenceMap.get(name);
      if (!mapped) {
        const target = norm(name);
        let found: string | undefined;
        for (const [k, v] of power4ConferenceMap.entries()) {
          if (norm(k) === target) {
            found = v;
            break;
          }
        }
        if (!found) continue;
        conference = found;
      } else {
        conference = mapped;
      }
    } else if (groupName) {
      conference = groupName;
    }

    seen.add(id);

    const meta = extractStandingMeta(entry, conference || groupName, conferenceName, isSoccer);
    const clr = colors.get(id);

    const entryOut: TeamDirectoryEntry = {
      id,
      name,
      shortName: String(team.shortDisplayName || team.name || name),
      abbr: String(team.abbreviation || ''),
      logo: pickLogo(team),
      color: clr?.color,
      altColor: clr?.altColor,
      record: meta.record,
      winPct: meta.winPct,
      conference,
      conferenceAbbr: meta.conferenceAbbr,
      division: conference,
      streak: meta.streak,
      playoffSeed: meta.playoffSeed ?? null,
      clincher: meta.clincher,
      clincherLabel: meta.clincherLabel,
      pointDiff: mkStat(meta.pointDiffVal ?? null, { signed: true, decimals: 0 }),
      homeRecord: meta.homeRecord,
      roadRecord: meta.roadRecord,
      lastTen: meta.lastTen,
    };

    if (isSoccer) {
      entryOut.points = getStandingStat(entry, ['points']).val ?? undefined;
      entryOut.gf = getStandingStat(entry, ['pointsFor']).val ?? undefined;
      entryOut.ga = getStandingStat(entry, ['pointsAgainst']).val ?? undefined;
      entryOut.gd = getStandingStat(entry, ['pointDifferential']).display || undefined;
    } else {
      const avgFor = getStandingStat(entry, ['avgPointsFor']).val;
      const avgAg = getStandingStat(entry, ['avgPointsAgainst']).val;
      const totFor = getStandingStat(entry, ['pointsFor']).val;
      const totAg = getStandingStat(entry, ['pointsAgainst']).val;
      const ppgVal = avgFor !== null ? avgFor : totFor !== null && meta.gamesPlayed > 0 ? totFor / meta.gamesPlayed : null;
      const papgVal = avgAg !== null ? avgAg : totAg !== null && meta.gamesPlayed > 0 ? totAg / meta.gamesPlayed : null;
      entryOut.ppg = mkStat(ppgVal !== null ? round1(ppgVal) : null);
      entryOut.papg = mkStat(papgVal !== null ? round1(papgVal) : null);
    }

    rows.push(entryOut);
  }

  if (!isSoccer) {
    assignRanks(rows, r => r.ppg, false);
    assignRanks(rows, r => r.papg, true);
    assignRanks(rows, r => r.pointDiff, false);
  }

  if (isSoccer) {
    rows.sort((a, b) => (b.points ?? 0) - (a.points ?? 0) || a.name.localeCompare(b.name));
  } else {
    rows.sort((a, b) => b.winPct - a.winPct || a.name.localeCompare(b.name));
  }

  return rows;
}

const VALID_SPORTS = new Set<DirectorySport>([
  'NFL',
  'NBA',
  'NCAAM',
  'MLB',
  'NHL',
  'EPL',
  'UCL',
  'LALIGA',
  'BUNDESLIGA',
  'SERIE A',
  'LIGUE 1',
]);

export async function GET(request: NextRequest) {
  const rawSport = (request.nextUrl.searchParams.get('sport') || '').toUpperCase().trim() as DirectorySport;
  if (!VALID_SPORTS.has(rawSport)) {
    return NextResponse.json(
      { success: false, teams: [], error: 'Valid sport parameter required.' },
      { status: 400 }
    );
  }

  const now = Date.now();
  const cacheKey = `${CACHE_VERSION}:${rawSport}`;
  const cached = CACHE.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(
      { success: true, sport: rawSport, teams: cached.teams, cached: true },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
        },
      }
    );
  }

  let teams: TeamDirectoryEntry[] = [];
  if (rawSport === 'NFL') {
    teams = await buildNflDirectory();
  } else if (rawSport === 'NBA') {
    teams = await buildNbaDirectory();
  } else {
    teams = await buildStandingsDirectory(rawSport);
  }

  CACHE.set(cacheKey, { expiresAt: now + TTL_MS, teams });

  return NextResponse.json(
    { success: true, sport: rawSport, teams, cached: false },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    }
  );
}
