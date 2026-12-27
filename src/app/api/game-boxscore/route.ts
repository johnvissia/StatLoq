import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

interface StatRow {
  key: string;
  label: string;
  away: string;
  home: string;
  awayNum: number | null;
  homeNum: number | null;
  lowerIsBetter?: boolean;
}

interface TeamLeaderItem {
  category: string;
  player: string;
  value: string;
  jersey?: string;
}

interface SoccerGoalItem {
  player: string;
  minute: string;
  isOwnGoal?: boolean;
  isPenalty?: boolean;
}

interface BoxScorePayload {
  sport: string;
  statusState: string;
  statusDetail: string;
  awayName: string;
  homeName: string;
  awayScore: string;
  homeScore: string;
  awayColor?: string;
  awayAltColor?: string;
  homeColor?: string;
  homeAltColor?: string;
  stats: StatRow[];
  awayLeaders: TeamLeaderItem[];
  homeLeaders: TeamLeaderItem[];
  awayGoals: SoccerGoalItem[];
  homeGoals: SoccerGoalItem[];
}

const BOXSCORE_CACHE = new Map<string, { expiresAt: number; payload: BoxScorePayload }>();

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
    case 'MLS': return 'soccer/usa.1';
    default: return 'basketball/nba';
  }
}

interface StatDef {
  keys: string[];
  label: string;
  lowerIsBetter?: boolean;
  suffix?: string;
}

function getSportStatDefs(sport: string): StatDef[] {
  switch (sport.toUpperCase().trim()) {
    case 'NFL':
      return [
        { keys: ['totalYards'], label: 'Total Yards' },
        { keys: ['netPassingYards', 'passingYards'], label: 'Passing Yards' },
        { keys: ['rushingYards'], label: 'Rushing Yards' },
        { keys: ['turnovers'], label: 'Turnovers', lowerIsBetter: true },
        { keys: ['firstDowns'], label: '1st Downs' },
        { keys: ['thirdDownEff'], label: '3rd Down Eff.' },
        { keys: ['possessionTime'], label: 'Time of Possession' },
        { keys: ['totalPenaltiesYards'], label: 'Penalties - Yds', lowerIsBetter: true },
      ];
    case 'NHL':
      return [
        { keys: ['shotsTotal', 'shots'], label: 'Shots on Goal' },
        { keys: ['powerPlayPct', 'powerPlayGoals'], label: 'Power Play %' },
        { keys: ['faceoffPercent'], label: 'Faceoff %', suffix: '%' },
        { keys: ['hits'], label: 'Hits' },
        { keys: ['blockedShots'], label: 'Blocked Shots' },
        { keys: ['penaltyMinutes'], label: 'Penalty Minutes', lowerIsBetter: true },
      ];
    case 'MLB':
      return [
        { keys: ['hits'], label: 'Hits' },
        { keys: ['runs'], label: 'Runs' },
        { keys: ['errors'], label: 'Errors', lowerIsBetter: true },
        { keys: ['homeRuns'], label: 'Home Runs' },
        { keys: ['strikeouts'], label: 'Strikeouts' },
        { keys: ['walks'], label: 'Walks' },
        { keys: ['leftOnBase'], label: 'Left on Base', lowerIsBetter: true },
      ];
    case 'EPL':
    case 'UCL':
    case 'MLS':
      return [
        { keys: ['possessionPct'], label: 'Possession', suffix: '%' },
        { keys: ['totalShots'], label: 'Shots' },
        { keys: ['shotsOnTarget'], label: 'Shots on Target' },
        { keys: ['wonCorners'], label: 'Corners' },
        { keys: ['foulsCommitted'], label: 'Fouls', lowerIsBetter: true },
        { keys: ['yellowCards'], label: 'Yellow Cards', lowerIsBetter: true },
      ];
    default: // NBA / NCAAM / WNBA
      return [
        { keys: ['fieldGoalPct'], label: 'FG%', suffix: '%' },
        { keys: ['threePointFieldGoalPct'], label: '3PT%', suffix: '%' },
        { keys: ['freeThrowPct'], label: 'FT%', suffix: '%' },
        { keys: ['totalRebounds'], label: 'Rebounds' },
        { keys: ['assists'], label: 'Assists' },
        { keys: ['turnovers'], label: 'Turnovers', lowerIsBetter: true },
        { keys: ['steals'], label: 'Steals' },
        { keys: ['blocks'], label: 'Blocks' },
        { keys: ['fastBreakPoints'], label: 'Fast Break Pts' },
        { keys: ['pointsInPaint'], label: 'Points in Paint' },
      ];
  }
}

function parseLeadingNumber(raw: string): number | null {
  if (!raw || raw === '-') return null;
  if (raw.includes(':')) {
    const [m, s] = raw.split(':').map(Number);
    if (Number.isFinite(m) && Number.isFinite(s)) return m * 60 + s;
    return null;
  }
  const match = raw.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return match ? parseFloat(match[0]) : null;
}

function findTeamStatValue(teamBox: any, keys: string[]): string | null {
  const list: any[] = teamBox?.statistics || [];
  for (const key of keys) {
    const found = list.find(
      s => String(s?.name || '').toLowerCase() === key.toLowerCase() ||
           String(s?.label || '').toLowerCase() === key.toLowerCase()
    );
    if (found && found.displayValue !== undefined && found.displayValue !== null && String(found.displayValue).trim() !== '') {
      return String(found.displayValue);
    }
  }
  return null;
}

function extractLeaders(teamEntry: any, sport: string): TeamLeaderItem[] {
  const groups: any[] = teamEntry?.leaders || [];
  const isSoccer = ['EPL', 'UCL', 'MLS'].includes(sport.toUpperCase().trim());
  const out: TeamLeaderItem[] = [];
  for (const g of groups) {
    if (out.length >= 3) break;
    const category = String(g.shortDisplayName || g.displayName || g.name || '');
    if (isSoccer && /pass|intervention/i.test(category)) continue;
    const top = g?.leaders?.[0];
    if (!top) continue;
    const player = top.athlete?.shortName || top.athlete?.displayName || '';
    const value = String(top.displayValue || '');
    const jersey = top.athlete?.jersey ? String(top.athlete.jersey).trim() : undefined;
    if (player && value) {
      out.push({ category, player, value, ...(jersey ? { jersey } : {}) });
    }
  }
  return out;
}

function extractGoalLastName(fullName: string): string {
  const parts = (fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return fullName.trim();
  const last = parts[parts.length - 1];
  if (/^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(last) && parts.length >= 2) {
    return `${parts[parts.length - 2]} ${last}`;
  }
  return last;
}

function extractSoccerGoals(
  data: any,
  sport: string,
  awayId: string,
  homeId: string
): { awayGoals: SoccerGoalItem[]; homeGoals: SoccerGoalItem[] } {
  const isSoccer = ['EPL', 'UCL', 'MLS'].includes(sport.toUpperCase().trim());
  if (!isSoccer) return { awayGoals: [], homeGoals: [] };

  const keyEvents: any[] = Array.isArray(data?.keyEvents) ? data.keyEvents : [];
  const awayGoals: SoccerGoalItem[] = [];
  const homeGoals: SoccerGoalItem[] = [];

  for (const ev of keyEvents) {
    if (!ev?.scoringPlay) continue;
    const typeText = String(ev?.type?.text || '');
    if (/shootout/i.test(typeText)) continue;

    const evTeamId = String(ev?.team?.id || '');
    const rawName = String(
      ev?.participants?.[0]?.athlete?.displayName ||
      ev?.participants?.[0]?.athlete?.shortName ||
      ''
    ).trim();
    const minute = String(ev?.clock?.displayValue || '').trim();
    if (!rawName && !minute) continue;

    const isOwnGoal = /own goal/i.test(typeText) || Boolean(ev?.ownGoal);
    const isPenalty = /penalty/i.test(typeText) || Boolean(ev?.penaltyKick);

    const item: SoccerGoalItem = {
      player: extractGoalLastName(rawName) || 'Goal',
      minute,
      ...(isOwnGoal ? { isOwnGoal: true } : {}),
      ...(isPenalty ? { isPenalty: true } : {}),
    };

    if (evTeamId && evTeamId === awayId) {
      awayGoals.push(item);
    } else if (evTeamId && evTeamId === homeId) {
      homeGoals.push(item);
    }
  }

  return { awayGoals, homeGoals };
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const eventId = (sp.get('eventId') || '').trim();
    const sport = (sp.get('sport') || 'NBA').toUpperCase().trim();

    if (!eventId || !/^\d+$/.test(eventId)) {
      return NextResponse.json(
        { success: false, error: 'Numeric ESPN eventId is required.' },
        { status: 400 }
      );
    }

    const cacheKey = `${sport}:${eventId}`;
    const now = Date.now();
    const cached = BOXSCORE_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return NextResponse.json({ success: true, ...cached.payload });
    }

    const espnPath = getEspnSportPath(sport);
    const url = `https://site.api.espn.com/apis/site/v2/sports/${espnPath}/summary?event=${encodeURIComponent(eventId)}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      return NextResponse.json(
        { success: false, error: `ESPN box score unavailable (HTTP ${res.status})` },
        { status: 200 }
      );
    }

    const data = await res.json();
    const comp = data?.header?.competitions?.[0];
    const competitors: any[] = comp?.competitors || [];
    const awayComp = competitors.find(c => c.homeAway === 'away') || competitors[1];
    const homeComp = competitors.find(c => c.homeAway === 'home') || competitors[0];

    const awayId = String(awayComp?.id || awayComp?.team?.id || '');
    const homeId = String(homeComp?.id || homeComp?.team?.id || '');

    const boxTeams: any[] = data?.boxscore?.teams || [];
    const awayBox = boxTeams.find(t => String(t?.team?.id || '') === awayId) || boxTeams[0];
    const homeBox = boxTeams.find(t => String(t?.team?.id || '') === homeId) || boxTeams[1];

    const defs = getSportStatDefs(sport);
    const stats: StatRow[] = [];

    for (const def of defs) {
      const awayRaw = awayBox ? findTeamStatValue(awayBox, def.keys) : null;
      const homeRaw = homeBox ? findTeamStatValue(homeBox, def.keys) : null;
      if (awayRaw === null && homeRaw === null) continue;

      const formatVal = (raw: string | null) => {
        if (raw === null) return '-';
        if (def.suffix && !raw.endsWith(def.suffix)) return `${raw}${def.suffix}`;
        return raw;
      };

      const awayStr = formatVal(awayRaw);
      const homeStr = formatVal(homeRaw);
      stats.push({
        key: def.keys[0],
        label: def.label,
        away: awayStr,
        home: homeStr,
        awayNum: awayRaw !== null ? parseLeadingNumber(awayRaw) : null,
        homeNum: homeRaw !== null ? parseLeadingNumber(homeRaw) : null,
        lowerIsBetter: def.lowerIsBetter,
      });
    }

    // Fallback: extract leaders matching away/home team ids
    const leaderTeams: any[] = data?.leaders || [];
    const awayLeaderEntry = leaderTeams.find(t => String(t?.team?.id || '') === awayId);
    const homeLeaderEntry = leaderTeams.find(t => String(t?.team?.id || '') === homeId);

    const statusState = String(comp?.status?.type?.state || '');
    const statusDetail = String(comp?.status?.type?.shortDetail || comp?.status?.type?.detail || '');

    const { awayGoals, homeGoals } = extractSoccerGoals(data, sport, awayId, homeId);

    const awayColor = awayComp?.team?.color || awayBox?.team?.color || undefined;
    const awayAltColor = awayComp?.team?.alternateColor || awayBox?.team?.alternateColor || undefined;
    const homeColor = homeComp?.team?.color || homeBox?.team?.color || undefined;
    const homeAltColor = homeComp?.team?.alternateColor || homeBox?.team?.alternateColor || undefined;

    const payload: BoxScorePayload = {
      sport,
      statusState,
      statusDetail,
      awayName: String(awayComp?.team?.displayName || ''),
      homeName: String(homeComp?.team?.displayName || ''),
      awayScore: String(awayComp?.score ?? ''),
      homeScore: String(homeComp?.score ?? ''),
      awayColor,
      awayAltColor,
      homeColor,
      homeAltColor,
      stats,
      awayLeaders: extractLeaders(awayLeaderEntry, sport),
      homeLeaders: extractLeaders(homeLeaderEntry, sport),
      awayGoals,
      homeGoals,
    };

    const ttl = statusState === 'post' ? 24 * 60 * 60 * 1000 : 30 * 1000;
    BOXSCORE_CACHE.set(cacheKey, { expiresAt: now + ttl, payload });

    return NextResponse.json(
      { success: true, ...payload },
      {
        headers: {
          'Cache-Control': statusState === 'post'
            ? 'public, s-maxage=3600, stale-while-revalidate=86400'
            : 'public, s-maxage=20, stale-while-revalidate=20',
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load box score.' },
      { status: 500 }
    );
  }
}
