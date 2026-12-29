import * as cheerio from 'cheerio';
import {
  canonicalNbaAbbr,
  normalizeNbaTeamKey,
  NBA_POSITIONS,
  type NbaDvpByPos,
  type NbaDvpRow,
  type NbaLeagueBundle,
  type NbaPosBucket,
  type NbaTeamStats,
} from '@/lib/nba-matchup';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours in-memory cache (0 Firestore reads, 0 Odds API credits)
const GLOBAL_KEY = '__statloqNbaLeagueBundle_v3__';

function getCurrentNbaSeason(date = new Date()): number {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  // ESPN labels the 2026-27 season as `season=2027`
  return month >= 9 ? year + 1 : year;
}

function assignRanks<T>(
  list: T[],
  getter: (item: T) => number,
  setter: (item: T, rank: number) => void,
  higherIsBetter: boolean
) {
  const sorted = [...list].sort((a, b) =>
    higherIsBetter ? getter(b) - getter(a) : getter(a) - getter(b)
  );
  sorted.forEach((item, idx) => setter(item, idx + 1));
}

function parseLeadingFloat(cellText: string): number {
  const m = String(cellText || '').trim().match(/^(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : 0;
}

/**
 * Fetch complete 30-team × 5-position (150 rows) NBA Defense-vs-Position data
 * from Hashtag Basketball in a single HTTP request.
 * Ranks 1 = fewest allowed (toughest defense), 30 = most allowed (softest defense).
 */
async function fetchHashtagDvp(): Promise<{ dvp: NbaDvpByPos; hasDvp: boolean }> {
  const dvp: NbaDvpByPos = { PG: {}, SG: {}, SF: {}, PF: {}, C: {} };
  try {
    const res = await fetch('https://hashtagbasketball.com/nba-defense-vs-position', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return { dvp, hasDvp: false };
    const html = await res.text();
    const $ = cheerio.load(html);
    const table = $('#ContentPlaceHolder1_GridView1');
    if (table.length === 0) return { dvp, hasDvp: false };

    const lists: Record<NbaPosBucket, NbaDvpRow[]> = {
      PG: [],
      SG: [],
      SF: [],
      PF: [],
      C: [],
    };

    table.find('tr').slice(1).each((_, tr) => {
      const cells = $(tr)
        .find('td')
        .map((__, td) => $(td).text().trim().replace(/\s+/g, ' '))
        .get();
      if (cells.length < 8) return;

      const rawPos = cells[0].toUpperCase().trim() as NbaPosBucket;
      if (!NBA_POSITIONS.includes(rawPos)) return;

      const rawTeamToken = cells[1].split(' ')[0].replace(/[^A-Za-z]/g, '');
      const abbr = canonicalNbaAbbr(rawTeamToken);
      if (!abbr) return;

      lists[rawPos].push({
        abbr,
        name: abbr,
        points: parseLeadingFloat(cells[2]),
        pointsRank: 15,
        threes: parseLeadingFloat(cells[5]),
        threesRank: 15,
        rebounds: parseLeadingFloat(cells[6]),
        reboundsRank: 15,
        assists: parseLeadingFloat(cells[7]),
        assistsRank: 15,
      });
    });

    let totalValid = 0;
    for (const pos of NBA_POSITIONS) {
      const arr = lists[pos];
      if (arr.length < 25) continue;
      // Rank 1 = fewest allowed (toughest D), 30 = most allowed (softest D)
      assignRanks(arr, r => r.points, (r, rank) => { r.pointsRank = rank; }, false);
      assignRanks(arr, r => r.threes, (r, rank) => { r.threesRank = rank; }, false);
      assignRanks(arr, r => r.rebounds, (r, rank) => { r.reboundsRank = rank; }, false);
      assignRanks(arr, r => r.assists, (r, rank) => { r.assistsRank = rank; }, false);
      for (const row of arr) {
        dvp[pos][row.abbr] = row;
      }
      totalValid += arr.length;
    }

    return { dvp, hasDvp: totalValid >= 125 };
  } catch {
    return { dvp, hasDvp: false };
  }
}

export async function fetchLiveNbaLeagueBundle(): Promise<NbaLeagueBundle> {
  const now = Date.now();
  const cached: (NbaLeagueBundle & { expiresAt: number }) | undefined = (globalThis as any)[GLOBAL_KEY];
  if (cached && cached.expiresAt > now) {
    return cached;
  }

  let season = getCurrentNbaSeason();
  let json: any = null;

  const espnPromise = (async () => {
    for (const candidateSeason of [season, season - 1]) {
      const url = `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byteam?region=us&lang=en&contentorigin=espn&limit=40&season=${candidateSeason}&seasontype=2`;
      const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data?.teams) && data.teams.length >= 20) {
        season = candidateSeason;
        json = data;
        break;
      }
    }
  })();

  const dvpPromise = fetchHashtagDvp();
  const [, dvpResult] = await Promise.all([espnPromise, dvpPromise]);

  if (!json || !Array.isArray(json.teams)) {
    throw new Error('Could not fetch live NBA team statistics from ESPN.');
  }

  const topCategories: any[] = Array.isArray(json.categories) ? json.categories : [];
  const getStatIndex = (catName: string, statName: string): number => {
    const tc = topCategories.find(c => c.name === catName && Array.isArray(c.names));
    return tc ? tc.names.indexOf(statName) : -1;
  };
  const getVal = (teamObj: any, catName: string, displayName: string, statName: string): number => {
    const idx = getStatIndex(catName, statName);
    if (idx === -1) return 0;
    const cat = (teamObj.categories || []).find(
      (c: any) => c.name === catName && c.displayName === displayName
    );
    const num = Number(cat?.values?.[idx]);
    return Number.isFinite(num) ? num : 0;
  };

  const teams: NbaTeamStats[] = json.teams
    .map((t: any): NbaTeamStats | null => {
      const info = t?.team;
      if (!info?.abbreviation || !info?.displayName) return null;
      return {
        teamId: String(info.id || ''),
        abbr: canonicalNbaAbbr(info.abbreviation),
        name: String(info.displayName),

        ptsOff: getVal(t, 'offensive', 'Own Offensive', 'avgPoints'),
        ptsOffRank: 15,
        ptsDef: getVal(t, 'offensive', 'Opponent Offensive', 'avgPoints'),
        ptsDefRank: 15,

        threesOff: getVal(t, 'offensive', 'Own Offensive', 'avgThreePointFieldGoalsMade'),
        threesOffRank: 15,
        threesDef: getVal(t, 'offensive', 'Opponent Offensive', 'avgThreePointFieldGoalsMade'),
        threesDefRank: 15,
        threePctDef: getVal(t, 'offensive', 'Opponent Offensive', 'threePointFieldGoalPct'),

        rebOff: getVal(t, 'general', 'Own General', 'avgRebounds'),
        rebOffRank: 15,
        rebDef: getVal(t, 'general', 'Opponent General', 'avgRebounds'),
        rebDefRank: 15,

        astOff: getVal(t, 'offensive', 'Own Offensive', 'avgAssists'),
        astOffRank: 15,
        astDef: getVal(t, 'offensive', 'Opponent Offensive', 'avgAssists'),
        astDefRank: 15,
      };
    })
    .filter((x: NbaTeamStats | null): x is NbaTeamStats => Boolean(x));

  assignRanks(teams, t => t.ptsOff, (t, r) => { t.ptsOffRank = r; }, true);
  assignRanks(teams, t => t.ptsDef, (t, r) => { t.ptsDefRank = r; }, false);
  assignRanks(teams, t => t.threesOff, (t, r) => { t.threesOffRank = r; }, true);
  assignRanks(teams, t => t.threesDef, (t, r) => { t.threesDefRank = r; }, false);
  assignRanks(teams, t => t.rebOff, (t, r) => { t.rebOffRank = r; }, true);
  assignRanks(teams, t => t.rebDef, (t, r) => { t.rebDefRank = r; }, false);
  assignRanks(teams, t => t.astOff, (t, r) => { t.astOffRank = r; }, true);
  assignRanks(teams, t => t.astDef, (t, r) => { t.astDefRank = r; }, false);

  const byKey: Record<string, NbaTeamStats> = {};
  for (const t of teams) {
    byKey[t.abbr] = t;
    byKey[normalizeNbaTeamKey(t.name)] = t;
  }

  const bundle: NbaLeagueBundle & { expiresAt: number } = {
    season,
    updatedAt: new Date(now).toISOString(),
    hasDvp: dvpResult.hasDvp,
    teams,
    byKey,
    dvp: dvpResult.dvp,
    expiresAt: now + CACHE_TTL_MS,
  };
  (globalThis as any)[GLOBAL_KEY] = bundle;
  return bundle;
}
