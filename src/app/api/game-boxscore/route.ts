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

interface PlayerBoxScoreItem {
  id: string;
  name: string;
  shortName: string;
  jersey?: string;
  position?: string;
  starter: boolean;
  onCourt: boolean;
  didNotPlay: boolean;
  reason?: string;
  min: string;
  pts: string;
  ptsNum: number;
  reb: string;
  ast: string;
  stl: string;
  blk: string;
  to: string;
  fg: string;
  threePt: string;
  ft: string;
  pf: string;
  plusMinus: string;
}

interface TeamPlayerBoxScore {
  teamId: string;
  teamName: string;
  teamAbbr: string;
  teamLogo?: string;
  players: PlayerBoxScoreItem[];
  totals?: {
    pts: string;
    reb: string;
    ast: string;
    stl: string;
    blk: string;
    to: string;
    fg: string;
    threePt: string;
    ft: string;
    pf: string;
  };
}

interface NflBoxScorePlayer {
  id: string;
  name: string;
  shortName: string;
  jersey?: string;
  position?: string;
  stats: string[];
  sortValue: number;
}

interface NflBoxScoreGroup {
  key: string;
  label: string;
  labels: string[];
  highlightIdx: number;
  players: NflBoxScorePlayer[];
}

interface TeamNflBoxScore {
  teamId: string;
  teamName: string;
  teamAbbr: string;
  teamLogo?: string;
  groups: NflBoxScoreGroup[];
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
  awayBoxScore?: TeamPlayerBoxScore;
  homeBoxScore?: TeamPlayerBoxScore;
  awayNflBoxScore?: TeamNflBoxScore;
  homeNflBoxScore?: TeamNflBoxScore;
  awayNhlBoxScore?: TeamNflBoxScore;
  homeNhlBoxScore?: TeamNflBoxScore;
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
    case 'LALIGA': return 'soccer/esp.1';
    case 'BUNDESLIGA': return 'soccer/ger.1';
    case 'SERIE A': return 'soccer/ita.1';
    case 'LIGUE 1': return 'soccer/fra.1';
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
    case 'LALIGA':
    case 'BUNDESLIGA':
    case 'SERIE A':
    case 'LIGUE 1':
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
  const isSoccer = ['EPL', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1'].includes(sport.toUpperCase().trim());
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
  const isSoccer = ['EPL', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1'].includes(sport.toUpperCase().trim());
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

function extractNbaTeamBoxScore(entry: any, fallbackLogo?: string): TeamPlayerBoxScore | undefined {
  const sg = entry?.statistics?.[0];
  if (!sg || !Array.isArray(sg.athletes) || sg.athletes.length === 0) return undefined;

  const keys: string[] = Array.isArray(sg.keys) ? sg.keys.map((k: any) => String(k || '').toLowerCase()) : [];
  const labels: string[] = Array.isArray(sg.labels) ? sg.labels.map((l: any) => String(l || '').toUpperCase()) : [];

  const findIdx = (keyCandidates: string[], labelCandidates: string[]): number => {
    for (const k of keyCandidates) {
      const i = keys.indexOf(k.toLowerCase());
      if (i !== -1) return i;
    }
    for (const l of labelCandidates) {
      const i = labels.indexOf(l.toUpperCase());
      if (i !== -1) return i;
    }
    return -1;
  };

  const idxMin = findIdx(['minutes'], ['MIN']);
  const idxPts = findIdx(['points'], ['PTS']);
  const idxFg = findIdx(['fieldgoalsmade-fieldgoalsattempted'], ['FG']);
  const idx3pt = findIdx(['threepointfieldgoalsmade-threepointfieldgoalsattempted'], ['3PT']);
  const idxFt = findIdx(['freethrowsmade-freethrowsattempted'], ['FT']);
  const idxReb = findIdx(['rebounds'], ['REB']);
  const idxAst = findIdx(['assists'], ['AST']);
  const idxTo = findIdx(['turnovers'], ['TO']);
  const idxStl = findIdx(['steals'], ['STL']);
  const idxBlk = findIdx(['blocks'], ['BLK']);
  const idxPf = findIdx(['fouls'], ['PF']);
  const idxPm = findIdx(['plusminus'], ['+/-']);

  const readAt = (arr: any[] | undefined, idx: number, fallback = '-'): string => {
    if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) return fallback;
    const v = arr[idx];
    if (v === undefined || v === null || String(v).trim() === '') return fallback;
    return String(v);
  };

  const players: PlayerBoxScoreItem[] = sg.athletes.map((a: any) => {
    const didNotPlay = Boolean(a?.didNotPlay);
    const statsArr: any[] | undefined = Array.isArray(a?.stats) ? a.stats : undefined;
    const ptsStr = didNotPlay ? '-' : readAt(statsArr, idxPts, '0');
    const parsedPts = didNotPlay ? -1 : parseInt(ptsStr, 10);

    return {
      id: String(a?.athlete?.id || a?.athlete?.displayName || Math.random()),
      name: String(a?.athlete?.displayName || a?.athlete?.shortName || 'Unknown'),
      shortName: String(a?.athlete?.shortName || a?.athlete?.displayName || 'Unknown'),
      jersey: a?.athlete?.jersey ? String(a.athlete.jersey).trim() : undefined,
      position: a?.athlete?.position?.abbreviation ? String(a.athlete.position.abbreviation).trim() : undefined,
      starter: Boolean(a?.starter),
      onCourt: Boolean(a?.active) && !didNotPlay,
      didNotPlay,
      reason: didNotPlay && a?.reason ? String(a.reason) : undefined,
      min: didNotPlay ? '-' : readAt(statsArr, idxMin, '0'),
      pts: ptsStr,
      ptsNum: Number.isFinite(parsedPts) ? parsedPts : -1,
      reb: didNotPlay ? '-' : readAt(statsArr, idxReb, '0'),
      ast: didNotPlay ? '-' : readAt(statsArr, idxAst, '0'),
      stl: didNotPlay ? '-' : readAt(statsArr, idxStl, '0'),
      blk: didNotPlay ? '-' : readAt(statsArr, idxBlk, '0'),
      to: didNotPlay ? '-' : readAt(statsArr, idxTo, '0'),
      fg: didNotPlay ? '-' : readAt(statsArr, idxFg, '0-0'),
      threePt: didNotPlay ? '-' : readAt(statsArr, idx3pt, '0-0'),
      ft: didNotPlay ? '-' : readAt(statsArr, idxFt, '0-0'),
      pf: didNotPlay ? '-' : readAt(statsArr, idxPf, '0'),
      plusMinus: didNotPlay || idxPm === -1 ? '-' : readAt(statsArr, idxPm, '0'),
    };
  });

  const totalsArr: any[] | undefined = Array.isArray(sg.totals) ? sg.totals : undefined;
  const totals = totalsArr
    ? {
        pts: readAt(totalsArr, idxPts, '-'),
        reb: readAt(totalsArr, idxReb, '-'),
        ast: readAt(totalsArr, idxAst, '-'),
        stl: readAt(totalsArr, idxStl, '-'),
        blk: readAt(totalsArr, idxBlk, '-'),
        to: readAt(totalsArr, idxTo, '-'),
        fg: readAt(totalsArr, idxFg, '-'),
        threePt: readAt(totalsArr, idx3pt, '-'),
        ft: readAt(totalsArr, idxFt, '-'),
        pf: readAt(totalsArr, idxPf, '-'),
      }
    : undefined;

  return {
    teamId: String(entry?.team?.id || ''),
    teamName: String(entry?.team?.displayName || ''),
    teamAbbr: String(entry?.team?.abbreviation || ''),
    teamLogo: entry?.team?.logo || fallbackLogo || undefined,
    players,
    totals,
  };
}

function toCompactName(fullName: string): string {
  const parts = (fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return fullName.trim();
  const initial = parts[0].replace(/[^A-Za-z]/g, '')[0];
  if (!initial) return fullName.trim();
  return `${initial.toUpperCase()}. ${parts.slice(1).join(' ')}`;
}

const NFL_BOX_GROUPS: Array<{ key: string; label: string; sortLabel: string }> = [
  { key: 'passing', label: 'Passing', sortLabel: 'YDS' },
  { key: 'rushing', label: 'Rushing', sortLabel: 'YDS' },
  { key: 'receiving', label: 'Receiving', sortLabel: 'YDS' },
  { key: 'defensive', label: 'Defense', sortLabel: 'TOT' },
  { key: 'kicking', label: 'Kicking', sortLabel: 'PTS' },
];

function extractNflTeamBoxScore(entry: any, fallbackLogo?: string): TeamNflBoxScore | undefined {
  const statGroups: any[] = Array.isArray(entry?.statistics) ? entry.statistics : [];
  if (statGroups.length === 0) return undefined;

  const groups: NflBoxScoreGroup[] = [];
  for (const def of NFL_BOX_GROUPS) {
    const sg = statGroups.find(g => String(g?.name || '').toLowerCase() === def.key);
    if (!sg || !Array.isArray(sg.athletes) || sg.athletes.length === 0) continue;

    const labels: string[] = Array.isArray(sg.labels) ? sg.labels.map((l: any) => String(l || '')) : [];
    const upperLabels = labels.map(l => l.toUpperCase());
    const highlightIdx = Math.max(0, upperLabels.indexOf(def.sortLabel));

    const players: NflBoxScorePlayer[] = sg.athletes
      .map((a: any) => {
        const name = String(a?.athlete?.displayName || a?.athlete?.shortName || 'Unknown');
        const shortName = a?.athlete?.shortName ? String(a.athlete.shortName) : toCompactName(name);
        const stats: string[] = Array.isArray(a?.stats)
          ? a.stats.map((v: any) => (v === undefined || v === null || String(v).trim() === '' ? '-' : String(v)))
          : [];
        const rawSort = stats[highlightIdx] || '0';
        const parsedSort = parseLeadingNumber(rawSort);

        return {
          id: `${def.key}_${String(a?.athlete?.id || name)}`,
          name,
          shortName,
          jersey: a?.athlete?.jersey ? String(a.athlete.jersey).trim() : undefined,
          position: a?.athlete?.position?.abbreviation ? String(a.athlete.position.abbreviation).trim() : undefined,
          stats,
          sortValue: parsedSort !== null ? parsedSort : -999,
        };
      })
      .sort((a: NflBoxScorePlayer, b: NflBoxScorePlayer) => {
        if (b.sortValue !== a.sortValue) return b.sortValue - a.sortValue;
        return a.name.localeCompare(b.name);
      });

    if (players.length > 0) {
      groups.push({
        key: def.key,
        label: def.label,
        labels,
        highlightIdx,
        players,
      });
    }
  }

  if (groups.length === 0) return undefined;

  return {
    teamId: String(entry?.team?.id || ''),
    teamName: String(entry?.team?.displayName || ''),
    teamAbbr: String(entry?.team?.abbreviation || ''),
    teamLogo: entry?.team?.logo || fallbackLogo || undefined,
    groups,
  };
}

const NHL_BOX_GROUPS: Array<{ key: string; label: string; isGoalie?: boolean }> = [
  { key: 'forwards', label: 'Forwards' },
  { key: 'defenses', label: 'Defense' },
  { key: 'skaters', label: 'Skaters' },
  { key: 'goalies', label: 'Goalies', isGoalie: true },
];

function extractNhlTeamBoxScore(entry: any, fallbackLogo?: string): TeamNflBoxScore | undefined {
  const statGroups: any[] = Array.isArray(entry?.statistics) ? entry.statistics : [];
  if (statGroups.length === 0) return undefined;

  const groups: NflBoxScoreGroup[] = [];

  for (const def of NHL_BOX_GROUPS) {
    const sg = statGroups.find(g => String(g?.name || '').toLowerCase() === def.key);
    if (!sg || !Array.isArray(sg.athletes) || sg.athletes.length === 0) continue;

    const keys: string[] = Array.isArray(sg.keys) ? sg.keys.map((k: any) => String(k || '').toLowerCase()) : [];
    const labels: string[] = Array.isArray(sg.labels) ? sg.labels.map((l: any) => String(l || '').toUpperCase()) : [];

    const findIdx = (keyCandidates: string[], labelCandidates: string[]): number => {
      for (const k of keyCandidates) {
        const i = keys.indexOf(k.toLowerCase());
        if (i !== -1) return i;
      }
      for (const l of labelCandidates) {
        const i = labels.indexOf(l.toUpperCase());
        if (i !== -1) return i;
      }
      return -1;
    };

    const readAt = (arr: any[] | undefined, idx: number, fallback = '-'): string => {
      if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) return fallback;
      const v = arr[idx];
      if (v === undefined || v === null || String(v).trim() === '') return fallback;
      return String(v);
    };

    if (def.isGoalie) {
      const idxSv = findIdx(['saves'], ['SV']);
      const idxSa = findIdx(['shotsagainst'], ['SA']);
      const idxGa = findIdx(['goalsagainst'], ['GA']);
      const idxSvPct = findIdx(['savepct'], ['SV%']);
      const idxToi = findIdx(['timeonice'], ['TOI']);
      const idxPim = findIdx(['penaltyminutes'], ['PIM']);

      const players: NflBoxScorePlayer[] = sg.athletes
        .map((a: any) => {
          const name = String(a?.athlete?.displayName || a?.athlete?.shortName || 'Unknown');
          const shortName = a?.athlete?.shortName ? String(a.athlete.shortName) : toCompactName(name);
          const statsArr: any[] | undefined = Array.isArray(a?.stats) ? a.stats : undefined;
          const sv = readAt(statsArr, idxSv, '0');
          const svNum = parseLeadingNumber(sv) ?? 0;

          return {
            id: `${def.key}_${String(a?.athlete?.id || name)}`,
            name,
            shortName,
            jersey: a?.athlete?.jersey ? String(a.athlete.jersey).trim() : undefined,
            position: a?.athlete?.position?.abbreviation ? String(a.athlete.position.abbreviation).trim() : 'G',
            stats: [
              sv,
              readAt(statsArr, idxSa, '-'),
              readAt(statsArr, idxGa, '-'),
              readAt(statsArr, idxSvPct, '-'),
              readAt(statsArr, idxToi, '-'),
              readAt(statsArr, idxPim, '0'),
            ],
            sortValue: svNum,
          };
        })
        .sort((a: NflBoxScorePlayer, b: NflBoxScorePlayer) => {
          if (b.sortValue !== a.sortValue) return b.sortValue - a.sortValue;
          return a.name.localeCompare(b.name);
        });

      if (players.length > 0) {
        groups.push({
          key: def.key,
          label: def.label,
          labels: ['SV', 'SA', 'GA', 'SV%', 'TOI', 'PIM'],
          highlightIdx: 0,
          players,
        });
      }
      continue;
    }

    const idxG = findIdx(['goals'], ['G']);
    const idxA = findIdx(['assists'], ['A']);
    const idxPm = findIdx(['plusminus'], ['+/-']);
    const idxShots = findIdx(['shotstotal'], ['S']);
    const idxToi = findIdx(['timeonice'], ['TOI']);
    const idxHt = findIdx(['hits'], ['HT']);
    const idxBs = findIdx(['blockedshots'], ['BS']);
    const idxPim = findIdx(['penaltyminutes'], ['PIM']);

    const players: NflBoxScorePlayer[] = sg.athletes
      .map((a: any) => {
        const name = String(a?.athlete?.displayName || a?.athlete?.shortName || 'Unknown');
        const shortName = a?.athlete?.shortName ? String(a.athlete.shortName) : toCompactName(name);
        const statsArr: any[] | undefined = Array.isArray(a?.stats) ? a.stats : undefined;
        const gStr = readAt(statsArr, idxG, '0');
        const aStr = readAt(statsArr, idxA, '0');
        const gNum = parseLeadingNumber(gStr) ?? 0;
        const aNum = parseLeadingNumber(aStr) ?? 0;
        const ptsNum = gNum + aNum;

        return {
          id: `${def.key}_${String(a?.athlete?.id || name)}`,
          name,
          shortName,
          jersey: a?.athlete?.jersey ? String(a.athlete.jersey).trim() : undefined,
          position: a?.athlete?.position?.abbreviation ? String(a.athlete.position.abbreviation).trim() : undefined,
          stats: [
            gStr,
            aStr,
            String(ptsNum),
            idxPm === -1 ? '-' : readAt(statsArr, idxPm, '0'),
            readAt(statsArr, idxShots, '-'),
            readAt(statsArr, idxToi, '-'),
            readAt(statsArr, idxHt, '0'),
            readAt(statsArr, idxBs, '0'),
            readAt(statsArr, idxPim, '0'),
          ],
          sortValue: ptsNum * 100 + gNum,
        };
      })
      .sort((a: NflBoxScorePlayer, b: NflBoxScorePlayer) => {
        if (b.sortValue !== a.sortValue) return b.sortValue - a.sortValue;
        return a.name.localeCompare(b.name);
      });

    if (players.length > 0) {
      groups.push({
        key: def.key,
        label: def.label,
        labels: ['G', 'A', 'PTS', '+/-', 'SOG', 'TOI', 'HT', 'BS', 'PIM'],
        highlightIdx: 2,
        players,
      });
    }
  }

  if (groups.length === 0) return undefined;

  return {
    teamId: String(entry?.team?.id || ''),
    teamName: String(entry?.team?.displayName || ''),
    teamAbbr: String(entry?.team?.abbreviation || ''),
    teamLogo: entry?.team?.logo || fallbackLogo || undefined,
    groups,
  };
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

    let awayBoxScore: TeamPlayerBoxScore | undefined;
    let homeBoxScore: TeamPlayerBoxScore | undefined;
    let awayNflBoxScore: TeamNflBoxScore | undefined;
    let homeNflBoxScore: TeamNflBoxScore | undefined;
    let awayNhlBoxScore: TeamNflBoxScore | undefined;
    let homeNhlBoxScore: TeamNflBoxScore | undefined;
    if (sport === 'NBA' || sport === 'NCAAM' || sport === 'WNBA') {
      const playerBoxes: any[] = Array.isArray(data?.boxscore?.players) ? data.boxscore.players : [];
      const awayPlayerEntry = playerBoxes.find(p => String(p?.team?.id || '') === awayId) || playerBoxes[0];
      const homePlayerEntry = playerBoxes.find(p => String(p?.team?.id || '') === homeId) || playerBoxes[1];
      awayBoxScore = awayPlayerEntry ? extractNbaTeamBoxScore(awayPlayerEntry, awayComp?.team?.logo) : undefined;
      homeBoxScore = homePlayerEntry ? extractNbaTeamBoxScore(homePlayerEntry, homeComp?.team?.logo) : undefined;
    } else if (sport === 'NFL') {
      const playerBoxes: any[] = Array.isArray(data?.boxscore?.players) ? data.boxscore.players : [];
      const awayPlayerEntry = playerBoxes.find(p => String(p?.team?.id || '') === awayId) || playerBoxes[0];
      const homePlayerEntry = playerBoxes.find(p => String(p?.team?.id || '') === homeId) || playerBoxes[1];
      awayNflBoxScore = awayPlayerEntry ? extractNflTeamBoxScore(awayPlayerEntry, awayComp?.team?.logo) : undefined;
      homeNflBoxScore = homePlayerEntry ? extractNflTeamBoxScore(homePlayerEntry, homeComp?.team?.logo) : undefined;
    } else if (sport === 'NHL') {
      const playerBoxes: any[] = Array.isArray(data?.boxscore?.players) ? data.boxscore.players : [];
      const awayPlayerEntry = playerBoxes.find(p => String(p?.team?.id || '') === awayId) || playerBoxes[0];
      const homePlayerEntry = playerBoxes.find(p => String(p?.team?.id || '') === homeId) || playerBoxes[1];
      awayNhlBoxScore = awayPlayerEntry ? extractNhlTeamBoxScore(awayPlayerEntry, awayComp?.team?.logo) : undefined;
      homeNhlBoxScore = homePlayerEntry ? extractNhlTeamBoxScore(homePlayerEntry, homeComp?.team?.logo) : undefined;
    }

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
      ...(awayBoxScore ? { awayBoxScore } : {}),
      ...(homeBoxScore ? { homeBoxScore } : {}),
      ...(awayNflBoxScore ? { awayNflBoxScore } : {}),
      ...(homeNflBoxScore ? { homeNflBoxScore } : {}),
      ...(awayNhlBoxScore ? { awayNhlBoxScore } : {}),
      ...(homeNhlBoxScore ? { homeNhlBoxScore } : {}),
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
