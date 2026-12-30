import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export interface RosterPlayer {
  id: string;
  name: string;
  jersey: string;
  position: string;
  posAbbr: string;
  age: number | null;
  country: string;
  injury: string | null;
  ppg?: number | null;
  apg?: number | null;
  rpg?: number | null;
  threesPg?: number | null;
}

interface RosterPayload {
  sport: string;
  team: {
    id: string;
    name: string;
    logo: string;
    record: string;
  };
  coach: string | null;
  players: RosterPlayer[];
}

const TEAMS_CACHE = new Map<string, { expiresAt: number; teams: Array<{ id: string; name: string; shortName: string; altNames: string[] }> }>();
const ROSTER_CACHE = new Map<string, { expiresAt: number; payload: RosterPayload }>();

function getEspnSportPath(sport: string): string {
  switch (sport.toUpperCase().trim()) {
    case 'NBA': return 'basketball/nba';
    case 'NCAAM': return 'basketball/mens-college-basketball';
    case 'WNBA': return 'basketball/wnba';
    case 'NFL': return 'football/nfl';
    case 'NHL': return 'hockey/nhl';
    case 'MLB': return 'baseball/mlb';
    case 'EPL': return 'soccer/eng.1';
    case 'UCL': return 'soccer/uefa.champions';
    case 'LALIGA': return 'soccer/esp.1';
    case 'BUNDESLIGA': return 'soccer/ger.1';
    case 'SERIE A': return 'soccer/ita.1';
    case 'LIGUE 1': return 'soccer/fra.1';
    default: return 'basketball/nba';
  }
}

function norm(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

async function resolveTeamId(sportPath: string, teamName: string): Promise<string | null> {
  const target = norm(teamName);
  if (!target) return null;

  const now = Date.now();
  let entry = TEAMS_CACHE.get(sportPath);
  if (!entry || entry.expiresAt < now) {
    const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${sportPath}/teams?limit=150`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    const rawTeams: any[] = data?.sports?.[0]?.leagues?.[0]?.teams || [];
    entry = {
      expiresAt: now + 24 * 60 * 60 * 1000,
      teams: rawTeams
        .map((t: any) => {
          const team = t?.team || {};
          return {
            id: String(team.id || ''),
            name: String(team.displayName || ''),
            shortName: String(team.shortDisplayName || team.name || ''),
            altNames: [team.displayName, team.shortDisplayName, team.name, team.location, team.abbreviation]
              .filter(Boolean)
              .map((s: any) => norm(String(s))),
          };
        })
        .filter(t => t.id && t.name),
    };
    TEAMS_CACHE.set(sportPath, entry);
  }

  // 1. Exact match
  const exact = entry.teams.find(t => t.altNames.includes(target));
  if (exact) return exact.id;

  // 2. Partial match
  const partial = entry.teams.find(
    t => norm(t.name).includes(target) || target.includes(norm(t.shortName)) || target.includes(norm(t.name))
  );
  if (partial) return partial.id;

  return null;
}

interface PlayerSeasonAverages {
  ppg: number | null;
  apg: number | null;
  rpg: number | null;
  threesPg: number | null;
}

const EMPTY_AVERAGES: PlayerSeasonAverages = {
  ppg: null,
  apg: null,
  rpg: null,
  threesPg: null,
};

async function fetchPlayerAverages(
  sportPath: string,
  athleteId: string
): Promise<PlayerSeasonAverages> {
  if (!athleteId) return EMPTY_AVERAGES;
  try {
    const res = await fetch(
      `https://site.web.api.espn.com/apis/common/v3/sports/${sportPath}/athletes/${encodeURIComponent(athleteId)}/gamelog`,
      { cache: 'no-store' }
    );
    if (!res.ok) return EMPTY_AVERAGES;
    const data = await res.json();
    const statNames: string[] = Array.isArray(data?.names) ? data.names : [];
    const ptsIdx = statNames.indexOf('points');
    const astIdx = statNames.indexOf('assists');
    const rebIdx = statNames.indexOf('totalRebounds');
    const threesIdx = statNames.findIndex(n => n.includes('threePointFieldGoalsMade'));
    const minIdx = statNames.indexOf('minutes');
    if (ptsIdx === -1) return EMPTY_AVERAGES;

    const seasonTypes: any[] = Array.isArray(data?.seasonTypes) ? data.seasonTypes : [];
    const reg =
      seasonTypes.find(st => /regular/i.test(String(st?.displayName || ''))) || seasonTypes[0];
    const events: any[] = Array.isArray(reg?.categories)
      ? reg.categories.flatMap((c: any) => (Array.isArray(c?.events) ? c.events : []))
      : [];

    const parseLeading = (raw: any): number => {
      if (raw === null || raw === undefined || raw === '' || raw === '-') return 0;
      const n = Number(String(raw).split('-')[0]);
      return Number.isFinite(n) ? n : 0;
    };

    const seen = new Set<string>();
    let totalPts = 0;
    let totalAst = 0;
    let totalReb = 0;
    let totalThrees = 0;
    let gp = 0;

    for (const e of events) {
      const id = String(e?.eventId || '');
      if (!id || seen.has(id)) continue;
      const stats = Array.isArray(e?.stats) ? e.stats : [];
      if (minIdx !== -1) {
        const m = String(stats[minIdx] ?? '');
        if (!m || m === '0' || m === '0:00' || m === '-') continue;
      }
      const pts = Number(String(stats[ptsIdx] ?? '').split('-')[0]);
      if (!Number.isFinite(pts)) continue;
      seen.add(id);
      totalPts += pts;
      if (astIdx !== -1) totalAst += parseLeading(stats[astIdx]);
      if (rebIdx !== -1) totalReb += parseLeading(stats[rebIdx]);
      if (threesIdx !== -1) totalThrees += parseLeading(stats[threesIdx]);
      gp++;
    }

    if (gp === 0) return EMPTY_AVERAGES;
    const round1 = (v: number) => Math.round((v / gp) * 10) / 10;
    return {
      ppg: round1(totalPts),
      apg: astIdx !== -1 ? round1(totalAst) : null,
      rpg: rebIdx !== -1 ? round1(totalReb) : null,
      threesPg: threesIdx !== -1 ? round1(totalThrees) : null,
    };
  } catch {
    return EMPTY_AVERAGES;
  }
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const sport = (sp.get('sport') || 'EPL').toUpperCase().trim();
    let teamId = (sp.get('teamId') || '').trim();
    const teamName = (sp.get('teamName') || '').trim();

    if (teamId && !/^\d+$/.test(teamId)) {
      return NextResponse.json({ success: false, error: 'Invalid teamId.' }, { status: 400 });
    }
    if (!teamId && !teamName) {
      return NextResponse.json({ success: false, error: 'teamId or teamName is required.' }, { status: 400 });
    }

    const sportPath = getEspnSportPath(sport);
    if (!teamId && teamName) {
      const resolved = await resolveTeamId(sportPath, teamName);
      if (resolved) teamId = resolved;
    }

    if (!teamId) {
      return NextResponse.json({ success: false, error: 'Team not found.' }, { status: 404 });
    }

    const cacheKey = `${sportPath}:${teamId}`;
    const now = Date.now();
    const cached = ROSTER_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return NextResponse.json(
        { success: true, ...cached.payload },
        { headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600' } }
      );
    }

    const res = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/teams/${encodeURIComponent(teamId)}/roster`,
      { cache: 'no-store' }
    );
    if (!res.ok) {
      return NextResponse.json(
        { success: false, error: `ESPN roster unavailable (HTTP ${res.status})` },
        { status: 502 }
      );
    }

    const data = await res.json();
    const rawAthletes: any[] = Array.isArray(data?.athletes) ? data.athletes : [];
    const flat = rawAthletes.flatMap((entry: any) =>
      Array.isArray(entry?.items) ? entry.items : [entry]
    );

    const posRank = (posAbbr: string, position: string) => {
      const k = `${posAbbr} ${position}`.toLowerCase();
      if (/\bgk\b|^g\b|goalkeeper/.test(k)) return 0;
      if (/\bdef|^d\b|defender|back/.test(k)) return 1;
      if (/\bmid|^m\b|midfielder/.test(k)) return 2;
      if (/\bfwd|^f\b|forward|striker/.test(k)) return 3;
      return 4;
    };

    const isSoccer = ['EPL', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1'].includes(sport);
    const isBasketball = ['NBA', 'NCAAM', 'WNBA'].includes(sport);
    const basePlayers: RosterPlayer[] = flat
      .filter((a: any) => a?.displayName)
      .map((a: any) => {
        const injuryObj = Array.isArray(a?.injuries) && a.injuries[0] ? a.injuries[0] : null;
        return {
          id: String(a.id || ''),
          name: String(a.displayName || ''),
          jersey: a.jersey ? String(a.jersey) : '',
          position: String(a.position?.displayName || a.position?.name || ''),
          posAbbr: String(a.position?.abbreviation || ''),
          age: Number.isFinite(Number(a.age)) ? Number(a.age) : null,
          country: String(a.flag?.alt || a.birthPlace?.country || ''),
          injury: injuryObj?.status ? String(injuryObj.status) : null,
        };
      });

    if (isBasketball) {
      const averages = await Promise.all(
        basePlayers.map(p => fetchPlayerAverages(sportPath, p.id))
      );
      basePlayers.forEach((p, idx) => {
        p.ppg = averages[idx].ppg;
        p.apg = averages[idx].apg;
        p.rpg = averages[idx].rpg;
        p.threesPg = averages[idx].threesPg;
      });
    }

    const players: RosterPlayer[] = basePlayers.sort((a, b) => {
      if (isBasketball) {
        const pa = typeof a.ppg === 'number' ? a.ppg : -1;
        const pb = typeof b.ppg === 'number' ? b.ppg : -1;
        if (pa !== pb) return pb - pa;
      }
      if (isSoccer) {
        const pa = posRank(a.posAbbr, a.position);
        const pb = posRank(b.posAbbr, b.position);
        if (pa !== pb) return pa - pb;
      }
      const ja = Number(a.jersey) || 999;
      const jb = Number(b.jersey) || 999;
      if (ja !== jb) return ja - jb;
      return a.name.localeCompare(b.name);
    });

    const coachEntry = Array.isArray(data?.coach) ? data.coach[0] : null;
    const coach = coachEntry ? [coachEntry.firstName, coachEntry.lastName].filter(Boolean).join(' ') || null : null;

    const payload: RosterPayload = {
      sport,
      team: {
        id: String(data?.team?.id || teamId),
        name: String(data?.team?.displayName || teamName),
        logo: String(data?.team?.logo || ''),
        record: String(data?.team?.recordSummary || ''),
      },
      coach,
      players,
    };

    ROSTER_CACHE.set(cacheKey, { expiresAt: now + 60 * 60 * 1000, payload });

    return NextResponse.json(
      { success: true, ...payload },
      { headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600' } }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'Failed to load team roster.' },
      { status: 500 }
    );
  }
}
