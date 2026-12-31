import { NextRequest, NextResponse } from 'next/server';
import type { SportName } from '@/lib/types';
import {
  type EspnScoreboardEvent,
  type ParsedBoxScorePlayer,
  resolveCanonicalSport,
  getEspnSportPath,
  getCandidateDatesYYYYMMDD,
  parseEspnScoreboardEvents,
  findMatchingEspnEvent,
  parseEspnSummaryBoxScore,
  getPlayerPropCurrentStat,
  isPlayerDnpInBoxScore,
} from '@/lib/espn-grading';

export const dynamic = 'force-dynamic';

export interface LivePropProgressRequestItem {
  key: string;
  sport?: string;
  gameId?: string;
  espnEventId?: string;
  matchup?: string;
  commenceTime?: string;
  playerId?: string;
  playerName?: string;
  market?: string;
  line?: number;
  pick: string;
}

interface PlayerVisualMeta {
  color?: string;
  altColor?: string;
  jersey?: string;
  logo?: string;
  abbr?: string;
  teamName?: string;
}

export interface LivePropProgressItem {
  current: number;
  target: number;
  displayTarget: string;
  isUnder: boolean;
  isLive: boolean;
  isFinal: boolean;
  statusDetail: string;
  hit: boolean;
  busted: boolean;
  dnp?: boolean;
  teamColor?: string;
  teamAltColor?: string;
  jersey?: string;
  teamLogo?: string;
  teamAbbr?: string;
  teamName?: string;
}

const SCOREBOARD_CACHE = new Map<
  string,
  { expiresAt: number; events: EspnScoreboardEvent[] }
>();
const BOXSCORE_CACHE = new Map<
  string,
  {
    expiresAt: number;
    statusDetail: string;
    state: EspnScoreboardEvent['state'];
    box: { byId: Map<string, ParsedBoxScorePlayer>; byName: Map<string, ParsedBoxScorePlayer> };
    visualById: Map<string, PlayerVisualMeta>;
    visualByName: Map<string, PlayerVisualMeta>;
  }
>();
const LIVE_TTL_MS = 25 * 1000;
const FINAL_TTL_MS = 30 * 60 * 1000;

function normPlayerKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function extractPlayerVisualMeta(summary: any): {
  visualById: Map<string, PlayerVisualMeta>;
  visualByName: Map<string, PlayerVisualMeta>;
} {
  const visualById = new Map<string, PlayerVisualMeta>();
  const visualByName = new Map<string, PlayerVisualMeta>();

  const teamInfoById = new Map<string, Omit<PlayerVisualMeta, 'jersey'>>();
  const pickLogo = (teamObj: any): string | undefined => {
    if (typeof teamObj?.logo === 'string' && teamObj.logo) return teamObj.logo;
    const arr = Array.isArray(teamObj?.logos) ? teamObj.logos : [];
    return arr[0]?.href || undefined;
  };

  for (const c of summary?.header?.competitions?.[0]?.competitors || []) {
    const id = String(c?.id || c?.team?.id || '');
    if (!id) continue;
    teamInfoById.set(id, {
      color: c?.team?.color,
      altColor: c?.team?.alternateColor,
      logo: pickLogo(c?.team),
      abbr: c?.team?.abbreviation,
      teamName: c?.team?.displayName,
    });
  }
  for (const t of summary?.boxscore?.teams || []) {
    const id = String(t?.team?.id || '');
    if (!id) continue;
    const existing = teamInfoById.get(id) || {};
    teamInfoById.set(id, {
      color: existing.color || t?.team?.color,
      altColor: existing.altColor || t?.team?.alternateColor,
      logo: existing.logo || pickLogo(t?.team),
      abbr: existing.abbr || t?.team?.abbreviation,
      teamName: existing.teamName || t?.team?.displayName,
    });
  }

  for (const teamBlock of summary?.boxscore?.players || []) {
    const teamId = String(teamBlock?.team?.id || '');
    const info = teamInfoById.get(teamId) || {
      color: teamBlock?.team?.color,
      altColor: teamBlock?.team?.alternateColor,
      logo: pickLogo(teamBlock?.team),
      abbr: teamBlock?.team?.abbreviation,
      teamName: teamBlock?.team?.displayName,
    };

    for (const statGroup of teamBlock?.statistics || []) {
      for (const a of statGroup?.athletes || []) {
        const athId = String(a?.athlete?.id || '');
        const athName = String(a?.athlete?.displayName || '');
        const jersey = a?.athlete?.jersey ? String(a.athlete.jersey).trim() : undefined;
        const meta: PlayerVisualMeta = { ...info, ...(jersey ? { jersey } : {}) };
        if (athId) visualById.set(athId, meta);
        if (athName) visualByName.set(normPlayerKey(athName), meta);
      }
    }
  }

  for (const roster of summary?.rosters || []) {
    const teamId = String(roster?.team?.id || '');
    const info = teamInfoById.get(teamId) || {
      color: roster?.team?.color,
      altColor: roster?.team?.alternateColor,
      logo: pickLogo(roster?.team),
      abbr: roster?.team?.abbreviation,
      teamName: roster?.team?.displayName,
    };
    for (const entry of roster?.roster || []) {
      const athId = String(entry?.athlete?.id || '');
      const athName = String(entry?.athlete?.displayName || '');
      const jersey = entry?.jersey ? String(entry.jersey).trim() : entry?.athlete?.jersey ? String(entry.athlete.jersey).trim() : undefined;
      const meta: PlayerVisualMeta = { ...info, ...(jersey ? { jersey } : {}) };
      if (athId) visualById.set(athId, meta);
      if (athName) visualByName.set(normPlayerKey(athName), meta);
    }
  }

  return { visualById, visualByName };
}

function extractTargetFromPick(item: LivePropProgressRequestItem): {
  target: number;
  displayTarget: string;
  isUnder: boolean;
} | null {
  const rawPick = (item.pick || '').trim();
  const lower = rawPick.toLowerCase();
  const isUnder = lower.includes('under');

  // One-sided TD / Goalscorer markets
  if (lower.includes('anytime') || lower.includes('(yes)')) {
    const multiTdMatch = rawPick.match(/(\d+)\+\s*tds?/i);
    const t = multiTdMatch ? parseInt(multiTdMatch[1], 10) : 1;
    return { target: t, displayTarget: String(t), isUnder: false };
  }

  let line = typeof item.line === 'number' && Number.isFinite(item.line) ? item.line : NaN;
  if (!Number.isFinite(line)) {
    const m = rawPick.match(/(\d+(?:\.\d+)?)/);
    if (m) line = parseFloat(m[1]);
  }
  if (!Number.isFinite(line) || line <= 0) return null;

  if (isUnder) {
    return { target: line, displayTarget: String(line), isUnder: true };
  }

  // Over / milestone (e.g. "Over 16.5" keeps "16.5", milestone "17+" stays "17")
  const isMilestone = !lower.includes('over');
  const target = isMilestone && !Number.isInteger(line) ? Math.ceil(line) : line;
  return { target, displayTarget: String(target), isUnder: false };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const items: LivePropProgressRequestItem[] = Array.isArray(body?.items)
      ? body.items.slice(0, 40)
      : [];

    if (items.length === 0) {
      return NextResponse.json({ success: true, progress: {} });
    }

    const now = Date.now();
    const targets: Array<{ sport: SportName; sportPath: string; date: string; key: string }> = [];
    const seenTargetKeys = new Set<string>();

    for (const item of items) {
      const sport = resolveCanonicalSport(item.sport);
      const sportPath = getEspnSportPath(item.sport);
      if (!sport || !sportPath || !item.commenceTime) continue;
      for (const date of getCandidateDatesYYYYMMDD(item.commenceTime)) {
        const key = `${sportPath}:${date}`;
        if (!seenTargetKeys.has(key)) {
          seenTargetKeys.add(key);
          targets.push({ sport, sportPath, date, key });
        }
      }
    }

    const eventsById = new Map<string, EspnScoreboardEvent>();
    const allEvents: EspnScoreboardEvent[] = [];

    await Promise.allSettled(
      targets.map(async t => {
        const cached = SCOREBOARD_CACHE.get(t.key);
        let events: EspnScoreboardEvent[];
        if (cached && cached.expiresAt > now) {
          events = cached.events;
        } else {
          const res = await fetch(
            `https://site.api.espn.com/apis/site/v2/sports/${t.sportPath}/scoreboard?dates=${t.date}`,
            { cache: 'no-store' }
          );
          if (!res.ok) return;
          const json = await res.json();
          events = parseEspnScoreboardEvents(t.sport, t.sportPath, json);
          SCOREBOARD_CACHE.set(t.key, { expiresAt: now + LIVE_TTL_MS, events });
        }
        for (const ev of events) {
          if (!eventsById.has(ev.id)) {
            eventsById.set(ev.id, ev);
            allEvents.push(ev);
          }
        }
      })
    );

    const matchedByKey = new Map<string, EspnScoreboardEvent>();
    const summariesNeeded = new Map<string, EspnScoreboardEvent>();

    for (const item of items) {
      const ev = findMatchingEspnEvent(
        {
          sport: item.sport,
          commenceTime: item.commenceTime,
          gameId: item.gameId,
          espnEventId: item.espnEventId,
          matchup: item.matchup,
          pick: item.pick,
        },
        eventsById,
        allEvents
      );
      if (!ev) continue;
      const startMs = new Date(ev.commenceTime).getTime();
      const started = ev.state === 'final' || (Number.isFinite(startMs) && now >= startMs);
      if (!started || ev.state === 'canceled' || ev.state === 'postponed') continue;
      matchedByKey.set(item.key, ev);
      summariesNeeded.set(ev.id, ev);
    }

    const boxes = new Map<
      string,
      {
        statusDetail: string;
        state: EspnScoreboardEvent['state'];
        box: { byId: Map<string, ParsedBoxScorePlayer>; byName: Map<string, ParsedBoxScorePlayer> };
        visualById: Map<string, PlayerVisualMeta>;
        visualByName: Map<string, PlayerVisualMeta>;
      }
    >();

    await Promise.allSettled(
      Array.from(summariesNeeded.values()).map(async ev => {
        const cached = BOXSCORE_CACHE.get(ev.id);
        if (cached && cached.expiresAt > now) {
          boxes.set(ev.id, cached);
          return;
        }
        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/${ev.sportPath}/summary?event=${ev.id}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const json = await res.json();
        const statusDetail = String(
          json?.header?.competitions?.[0]?.status?.type?.shortDetail || ev.statusName || ''
        );
        const box = parseEspnSummaryBoxScore(ev.sport, json);
        const { visualById, visualByName } = extractPlayerVisualMeta(json);
        const entry = {
          expiresAt: now + (ev.state === 'final' ? FINAL_TTL_MS : LIVE_TTL_MS),
          statusDetail,
          state: ev.state,
          box,
          visualById,
          visualByName,
        };
        BOXSCORE_CACHE.set(ev.id, entry);
        boxes.set(ev.id, entry);
      })
    );

    const progress: Record<string, LivePropProgressItem> = {};

    for (const item of items) {
      const ev = matchedByKey.get(item.key);
      if (!ev) continue;
      const boxEntry = boxes.get(ev.id);
      if (!boxEntry) continue;

      const parsedTarget = extractTargetFromPick(item);
      if (!parsedTarget) continue;

      const isFinal = boxEntry.state === 'final';
      const isLive = !isFinal;
      const hasBoxRows = boxEntry.box.byId.size > 0 || boxEntry.box.byName.size > 0;

      const findVisual = () =>
        (item.playerId && boxEntry.visualById.get(item.playerId)) ||
        (item.playerName ? boxEntry.visualByName.get(normPlayerKey(item.playerName)) : undefined) ||
        (() => {
          const beforeDash = (item.pick || '').split(' - ')[0] || '';
          let cleaned = beforeDash.replace(/\s+(over|under|\d+\+?|anytime).*$/i, '').trim();
          if (item.market && item.market.trim()) {
            const escaped = item.market.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            cleaned = cleaned.replace(new RegExp(`\\s+${escaped}$`, 'i'), '').trim() || cleaned;
          }
          cleaned = cleaned
            .replace(/\s+(points|assists|rebounds|3-pointers|threes|shots on target|total shots|shots|goals|goalscorer|passing yards|rushing yards|receiving yards|receptions|passing tds|touchdowns|yards|tds)$/i, '')
            .trim();
          const k = normPlayerKey(cleaned);
          if (!k) return undefined;
          const exact = boxEntry.visualByName.get(k);
          if (exact) return exact;
          for (const [nameKey, pal] of boxEntry.visualByName.entries()) {
            if (nameKey.includes(k) || k.includes(nameKey)) return pal;
          }
          return undefined;
        })();

      // Zero minutes / DNP in a completed game -> void/refund (never show as 0 / target Missed)
      if (
        isFinal &&
        hasBoxRows &&
        isPlayerDnpInBoxScore(
          {
            playerId: item.playerId,
            playerName: item.playerName,
            pick: item.pick,
            market: item.market,
          },
          boxEntry.box
        )
      ) {
        const visual = findVisual();
        progress[item.key] = {
          current: 0,
          target: parsedTarget.target,
          displayTarget: parsedTarget.displayTarget,
          isUnder: parsedTarget.isUnder,
          isLive: false,
          isFinal: true,
          statusDetail: boxEntry.statusDetail,
          hit: false,
          busted: false,
          dnp: true,
          ...(visual?.color ? { teamColor: visual.color } : {}),
          ...(visual?.altColor ? { teamAltColor: visual.altColor } : {}),
          ...(visual?.jersey ? { jersey: visual.jersey } : {}),
          ...(visual?.logo ? { teamLogo: visual.logo } : {}),
          ...(visual?.abbr ? { teamAbbr: visual.abbr } : {}),
          ...(visual?.teamName ? { teamName: visual.teamName } : {}),
        };
        continue;
      }

      const current = getPlayerPropCurrentStat(
        {
          playerId: item.playerId,
          playerName: item.playerName,
          pick: item.pick,
          market: item.market,
        },
        boxEntry.box
      );
      if (current === null) continue;

      const hit = parsedTarget.isUnder
        ? isFinal && current < parsedTarget.target
        : current >= parsedTarget.target;
      const busted = parsedTarget.isUnder ? current > parsedTarget.target : false;
      const visual = findVisual();

      progress[item.key] = {
        current,
        target: parsedTarget.target,
        displayTarget: parsedTarget.displayTarget,
        isUnder: parsedTarget.isUnder,
        isLive,
        isFinal,
        statusDetail: boxEntry.statusDetail,
        hit,
        busted,
        ...(visual?.color ? { teamColor: visual.color } : {}),
        ...(visual?.altColor ? { teamAltColor: visual.altColor } : {}),
        ...(visual?.jersey ? { jersey: visual.jersey } : {}),
        ...(visual?.logo ? { teamLogo: visual.logo } : {}),
        ...(visual?.abbr ? { teamAbbr: visual.abbr } : {}),
        ...(visual?.teamName ? { teamName: visual.teamName } : {}),
      };
    }

    return NextResponse.json({ success: true, progress });
  } catch (err: any) {
    console.error('[user/live-prop-progress] Error:', err);
    return NextResponse.json({ success: false, progress: {} }, { status: 200 });
  }
}
