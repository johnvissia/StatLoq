import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export interface TeamScheduleGame {
  id: string;
  date: string;
  isHome: boolean;
  opponentName: string;
  opponentAbbr: string;
  opponentLogo: string;
  completed: boolean;
  teamScore: string | null;
  oppScore: string | null;
  result: 'W' | 'L' | 'T' | null;
  weekLabel?: string;
}

export interface TeamDetailPayload {
  sport: string;
  teamId: string;
  form: Array<'W' | 'L' | 'T'>;
  nflExtra?: {
    redZoneTdPct: number | null;
    redZoneScoringPct: number | null;
    thirdDownEff: string | null;
    fourthDownEff: string | null;
    penaltiesYards: string | null;
    firstDowns: number | null;
    completionPct: number | null;
    passingTds: number | null;
    rushingTds: number | null;
    interceptionsThrown: number | null;
    interceptionsDef: number | null;
    sackYardsDef: number | null;
    fumblesRecovered: number | null;
    totalTouchdowns: number | null;
  };
  schedule: TeamScheduleGame[];
}

const DETAIL_CACHE = new Map<string, { expiresAt: number; payload: TeamDetailPayload }>();
const TTL_MS = 30 * 60 * 1000;

function getEspnSportPath(sport: string): string | null {
  switch (sport.toUpperCase().trim()) {
    case 'NFL': return 'football/nfl';
    case 'NBA': return 'basketball/nba';
    case 'NCAAM': return 'basketball/mens-college-basketball';
    case 'MLB': return 'baseball/mlb';
    case 'NHL': return 'hockey/nhl';
    case 'EPL': return 'soccer/eng.1';
    case 'UCL': return 'soccer/uefa.champions';
    case 'LALIGA': return 'soccer/esp.1';
    case 'BUNDESLIGA': return 'soccer/ger.1';
    case 'SERIE A': return 'soccer/ita.1';
    case 'LIGUE 1': return 'soccer/fra.1';
    default: return null;
  }
}

function getCurrentSeasonYear(sport: string): number {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  if (sport === 'NFL') return m >= 8 ? y : y - 1;
  if (sport === 'NBA' || sport === 'NCAAM' || sport === 'NHL') return m >= 10 ? y + 1 : y;
  return y;
}

function pickLogo(teamObj: any): string {
  if (typeof teamObj?.logo === 'string' && teamObj.logo) return teamObj.logo;
  const arr = Array.isArray(teamObj?.logos) ? teamObj.logos : [];
  return arr[0]?.href || '';
}

function findStat(cats: any[], catName: string, statName: string): { val: number | null; display: string | null } {
  const cat = cats.find(c => c?.name === catName);
  const stat = cat?.stats?.find((s: any) => s?.name === statName);
  if (!stat) return { val: null, display: null };
  const val = typeof stat.value === 'number' && Number.isFinite(stat.value) ? stat.value : null;
  const display = stat.displayValue !== undefined && stat.displayValue !== null ? String(stat.displayValue) : null;
  return { val, display };
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const sport = (sp.get('sport') || '').toUpperCase().trim();
  const teamId = (sp.get('teamId') || '').trim();

  const sportPath = getEspnSportPath(sport);
  if (!sportPath || !/^\d+$/.test(teamId)) {
    return NextResponse.json(
      { success: false, error: 'Valid sport and numeric teamId required.' },
      { status: 400 }
    );
  }

  const cacheKey = `${sportPath}:${teamId}`;
  const now = Date.now();
  const cached = DETAIL_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(
      { success: true, ...cached.payload },
      { headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600' } }
    );
  }

  const season = getCurrentSeasonYear(sport);
  const schedUrl = `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/teams/${encodeURIComponent(teamId)}/schedule`;
  const statsUrl = sport === 'NFL'
    ? `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/teams/${encodeURIComponent(teamId)}/statistics?season=${season}`
    : null;

  const [schedJson, statsJson] = await Promise.all([
    fetch(schedUrl, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null),
    statsUrl ? fetch(statsUrl, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null),
  ]);

  const rawEvents: any[] = Array.isArray(schedJson?.events) ? schedJson.events : [];
  const schedule: TeamScheduleGame[] = [];

  for (const ev of rawEvents) {
    const comp = ev?.competitions?.[0];
    const competitors: any[] = Array.isArray(comp?.competitors) ? comp.competitors : [];
    const me = competitors.find(c => String(c?.team?.id || '') === teamId);
    const opp = competitors.find(c => String(c?.team?.id || '') !== teamId);
    if (!me || !opp) continue;

    const completed = Boolean(comp?.status?.type?.completed);
    const teamScoreRaw = me?.score?.displayValue ?? (me?.score?.value !== undefined ? String(me.score.value) : null);
    const oppScoreRaw = opp?.score?.displayValue ?? (opp?.score?.value !== undefined ? String(opp.score.value) : null);

    let result: 'W' | 'L' | 'T' | null = null;
    if (completed) {
      if (me?.winner === true) result = 'W';
      else if (opp?.winner === true) result = 'L';
      else if (teamScoreRaw !== null && oppScoreRaw !== null && Number(teamScoreRaw) === Number(oppScoreRaw)) result = 'T';
    }

    schedule.push({
      id: String(ev?.id || ''),
      date: String(ev?.date || ''),
      isHome: me?.homeAway === 'home',
      opponentName: String(opp?.team?.shortDisplayName || opp?.team?.displayName || 'TBD'),
      opponentAbbr: String(opp?.team?.abbreviation || ''),
      opponentLogo: pickLogo(opp?.team),
      completed,
      teamScore: teamScoreRaw,
      oppScore: oppScoreRaw,
      result,
      weekLabel: ev?.week?.text ? String(ev.week.text) : undefined,
    });
  }

  // Last 5 completed results (most recent first, or chronological — let's do chronological like W-L-W-W-W)
  const completedResults = schedule.filter(g => g.completed && g.result !== null);
  const form = completedResults.slice(-5).map(g => g.result as 'W' | 'L' | 'T');

  let nflExtra: TeamDetailPayload['nflExtra'] | undefined;
  if (sport === 'NFL' && statsJson) {
    const cats: any[] = statsJson?.results?.stats?.categories || [];
    const rzTd = findStat(cats, 'miscellaneous', 'redzoneTouchdownPct').val;
    const rzScore = findStat(cats, 'miscellaneous', 'redzoneScoringPct').val;
    nflExtra = {
      redZoneTdPct: rzTd !== null ? Math.round(rzTd * 10) / 10 : null,
      redZoneScoringPct: rzScore !== null ? Math.round(rzScore * 10) / 10 : null,
      thirdDownEff: findStat(cats, 'miscellaneous', 'thirdDownEff').display,
      fourthDownEff: findStat(cats, 'miscellaneous', 'fourthDownEff').display,
      penaltiesYards: findStat(cats, 'miscellaneous', 'totalPenaltiesYards').display,
      firstDowns: findStat(cats, 'miscellaneous', 'firstDowns').val,
      completionPct: findStat(cats, 'passing', 'completionPct').val,
      passingTds: findStat(cats, 'passing', 'passingTouchdowns').val,
      rushingTds: findStat(cats, 'rushing', 'rushingTouchdowns').val,
      interceptionsThrown: findStat(cats, 'passing', 'interceptions').val,
      interceptionsDef: findStat(cats, 'defensiveInterceptions', 'interceptions').val,
      sackYardsDef: findStat(cats, 'defensive', 'sackYards').val,
      fumblesRecovered: findStat(cats, 'general', 'fumblesRecovered').val,
      totalTouchdowns: findStat(cats, 'scoring', 'totalTouchdowns').val,
    };
  }

  const payload: TeamDetailPayload = {
    sport,
    teamId,
    form,
    nflExtra,
    schedule,
  };

  DETAIL_CACHE.set(cacheKey, { expiresAt: now + TTL_MS, payload });

  return NextResponse.json(
    { success: true, ...payload },
    { headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600' } }
  );
}
