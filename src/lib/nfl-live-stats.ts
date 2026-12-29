import * as cheerio from 'cheerio';
import {
  findTeamStats,
  normalizeNflTeamKey,
  NFL_POSITIONS,
  type NflDvpByPos,
  type NflDvpRow,
  type NflPosBucket,
  type NflTeamUnitStats,
} from '@/lib/nfl-matchup';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours in-memory cache (0 Firestore reads, 0 Odds API credits)

export interface CachedNflLeagueStats {
  season: number;
  updatedAt: string;
  expiresAt: number;
  hasDvp: boolean;
  teams: NflTeamUnitStats[];
  byAbbr: Record<string, NflTeamUnitStats>;
  dvp: NflDvpByPos;
}

const GLOBAL_KEY = '__statloqNflLeagueStats_v2__';

function getCurrentNflSeason(date = new Date()): number {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  return month >= 8 ? year : year - 1;
}

function assignRanks(
  teams: NflTeamUnitStats[],
  getter: (t: NflTeamUnitStats) => number,
  setter: (t: NflTeamUnitStats, rank: number) => void,
  higherIsBetter: boolean
) {
  const sorted = [...teams].sort((a, b) =>
    higherIsBetter ? getter(b) - getter(a) : getter(a) - getter(b)
  );
  sorted.forEach((team, idx) => setter(team, idx + 1));
}

function assignRanksGeneric<T>(
  list: T[],
  getter: (t: T) => number,
  setter: (t: T, rank: number) => void,
  higherIsBetter: boolean
) {
  const sorted = [...list].sort((a, b) =>
    higherIsBetter ? getter(b) - getter(a) : getter(a) - getter(b)
  );
  sorted.forEach((item, idx) => setter(item, idx + 1));
}

function parseCellNum(raw: string): number {
  const n = parseFloat(String(raw || '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function resolveTeamAbbrByNickname(nickname: string, teams: NflTeamUnitStats[]): string | null {
  const nick = normalizeNflTeamKey(nickname);
  if (!nick) return null;
  for (const t of teams) {
    const tn = normalizeNflTeamKey(t.name);
    if (tn.endsWith(nick)) return t.abbr;
  }
  return null;
}

/**
 * Fetch 32-team × 4-position (QB / RB / WR / TE) NFL Defense-vs-Position data
 * from CBS Sports public tables (raw per-game yards, receptions, and TDs allowed).
 * Rank convention: 1 = fewest allowed (toughest defense), 32 = most allowed (softest defense).
 */
async function fetchCbsNflDvp(
  teams: NflTeamUnitStats[]
): Promise<{ dvp: NflDvpByPos; hasDvp: boolean }> {
  const dvp: NflDvpByPos = { QB: {}, RB: {}, WR: {}, TE: {} };
  if (teams.length < 20) return { dvp, hasDvp: false };

  let totalRows = 0;

  await Promise.all(
    NFL_POSITIONS.map(async pos => {
      try {
        const url = `https://www.cbssports.com/fantasy/football/stats/posvsdef/${pos}/ALL/avg/standard`;
        const res = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          },
          cache: 'no-store',
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return;
        const html = await res.text();
        const $ = cheerio.load(html);
        const table = $('table').first();
        if (table.length === 0) return;

        const rows: NflDvpRow[] = [];
        table.find('tr').each((_, tr) => {
          const cells = $(tr)
            .find('td')
            .map((__, td) => $(td).text().trim().replace(/\s+/g, ' '))
            .get();
          if (cells.length < 13) return;

          // Team cell format: "QB vs Giants", "WR vs 49ers", etc.
          const match = cells[1].match(/\bvs\s+(.+)$/i);
          if (!match) return;
          const nickname = match[1].trim();
          const abbr = resolveTeamAbbrByNickname(nickname, teams);
          if (!abbr) return;

          if (pos === 'QB') {
            // ["Rank","Team","Att","Cmp","Yd","TD","Int","Rate","Att","Yd","Avg","TD","FL","FPTS"]
            rows.push({
              pos,
              nickname,
              abbr,
              passYds: parseCellNum(cells[4]),
              passYdsRank: 16,
              passTds: parseCellNum(cells[5]),
              passTdsRank: 16,
              rushYds: parseCellNum(cells[9]),
              rushYdsRank: 16,
              rushTds: parseCellNum(cells[11]),
              rushTdsRank: 16,
              targets: 0,
              receptions: 0,
              receptionsRank: 16,
              recYds: 0,
              recYdsRank: 16,
              recTds: 0,
              recTdsRank: 16,
            });
          } else {
            // RB / WR / TE: ["Rank","Team","Att","Yd","Avg","TD","Targt","Recpt","Yd","Avg","TD","FL","FPTS"]
            rows.push({
              pos,
              nickname,
              abbr,
              passYds: 0,
              passYdsRank: 16,
              passTds: 0,
              passTdsRank: 16,
              rushYds: parseCellNum(cells[3]),
              rushYdsRank: 16,
              rushTds: parseCellNum(cells[5]),
              rushTdsRank: 16,
              targets: parseCellNum(cells[6]),
              receptions: parseCellNum(cells[7]),
              receptionsRank: 16,
              recYds: parseCellNum(cells[8]),
              recYdsRank: 16,
              recTds: parseCellNum(cells[10]),
              recTdsRank: 16,
            });
          }
        });

        if (rows.length < 25) return;

        // Rank 1 = fewest allowed (toughest), 32 = most allowed (softest)
        if (pos === 'QB') {
          assignRanksGeneric(rows, r => r.passYds, (r, rk) => { r.passYdsRank = rk; }, false);
          assignRanksGeneric(rows, r => r.passTds, (r, rk) => { r.passTdsRank = rk; }, false);
          assignRanksGeneric(rows, r => r.rushYds, (r, rk) => { r.rushYdsRank = rk; }, false);
          assignRanksGeneric(rows, r => r.rushTds, (r, rk) => { r.rushTdsRank = rk; }, false);
        } else {
          assignRanksGeneric(rows, r => r.rushYds, (r, rk) => { r.rushYdsRank = rk; }, false);
          assignRanksGeneric(rows, r => r.rushTds, (r, rk) => { r.rushTdsRank = rk; }, false);
          assignRanksGeneric(rows, r => r.receptions, (r, rk) => { r.receptionsRank = rk; }, false);
          assignRanksGeneric(rows, r => r.recYds, (r, rk) => { r.recYdsRank = rk; }, false);
          assignRanksGeneric(rows, r => r.recTds, (r, rk) => { r.recTdsRank = rk; }, false);
        }

        for (const r of rows) {
          dvp[pos][r.abbr] = r;
        }
        totalRows += rows.length;
      } catch {
        // Gracefully leave this position empty if CBS request fails
      }
    })
  );

  return { dvp, hasDvp: totalRows >= 100 };
}

export async function fetchLiveNflLeagueStats(): Promise<CachedNflLeagueStats> {
  const now = Date.now();
  const cached: CachedNflLeagueStats | undefined = (globalThis as any)[GLOBAL_KEY];
  if (cached && cached.expiresAt > now) {
    return cached;
  }

  let season = getCurrentNflSeason();
  let json: any = null;

  for (const candidateSeason of [season, season - 1]) {
    const url = `https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/statistics/byteam?region=us&lang=en&contentorigin=espn&limit=40&season=${candidateSeason}&seasontype=2`;
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!res.ok) continue;
    const data = await res.json();
    if (Array.isArray(data?.teams) && data.teams.length >= 20) {
      season = candidateSeason;
      json = data;
      break;
    }
  }

  if (!json || !Array.isArray(json.teams)) {
    throw new Error('Could not fetch live NFL team statistics from ESPN.');
  }

  const topCategories: any[] = Array.isArray(json.categories) ? json.categories : [];
  const getStatIndex = (catName: string, statName: string): number => {
    const tc = topCategories.find(c => c.name === catName);
    if (!tc || !Array.isArray(tc.names)) return -1;
    return tc.names.indexOf(statName);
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

  const teams: NflTeamUnitStats[] = json.teams
    .map((t: any): NflTeamUnitStats | null => {
      const info = t?.team;
      if (!info?.abbreviation || !info?.displayName) return null;
      const gp = Math.max(1, getVal(t, 'general', 'Own General', 'gamesPlayed') || 1);

      const rushOffTds = getVal(t, 'rushing', 'Own Rushing', 'rushingTouchdowns');
      const rushDefTds = getVal(t, 'rushing', 'Opponent Rushing', 'rushingTouchdowns');
      const passOffTds = getVal(t, 'passing', 'Own Passing', 'passingTouchdowns');
      const passDefTds = getVal(t, 'passing', 'Opponent Passing', 'passingTouchdowns');
      const recOffTotal = getVal(t, 'receiving', 'Own Receiving', 'receptions');
      const recDefTotal = getVal(t, 'receiving', 'Opponent Receiving', 'receptions');
      const recOffYds = getVal(t, 'receiving', 'Own Receiving', 'receivingYards');
      const recDefYds = getVal(t, 'receiving', 'Opponent Receiving', 'receivingYards');
      const defSacks = getVal(t, 'passing', 'Opponent Passing', 'sacks');

      return {
        teamId: String(info.id || ''),
        abbr: String(info.abbreviation).toUpperCase(),
        name: String(info.displayName),
        gamesPlayed: gp,

        rushOffYpg: getVal(t, 'rushing', 'Own Rushing', 'rushingYardsPerGame'),
        rushOffYpgRank: 16,
        rushOffYpc: getVal(t, 'rushing', 'Own Rushing', 'yardsPerRushAttempt'),
        rushOffYpcRank: 16,
        rushOffTds,
        rushOffTdPerGame: rushOffTds / gp,
        rushOffTdRank: 16,
        rushDefYpg: getVal(t, 'rushing', 'Opponent Rushing', 'rushingYardsPerGame'),
        rushDefYpgRank: 16,
        rushDefYpc: getVal(t, 'rushing', 'Opponent Rushing', 'yardsPerRushAttempt'),
        rushDefYpcRank: 16,
        rushDefTds,
        rushDefTdPerGame: rushDefTds / gp,
        rushDefTdRank: 16,

        passOffYpg: getVal(t, 'passing', 'Own Passing', 'netPassingYardsPerGame'),
        passOffYpgRank: 16,
        passOffYpa: getVal(t, 'passing', 'Own Passing', 'yardsPerPassAttempt'),
        passOffCmpPct: getVal(t, 'passing', 'Own Passing', 'completionPct'),
        passOffTds,
        passOffTdPerGame: passOffTds / gp,
        passOffTdRank: 16,
        passDefYpg: getVal(t, 'passing', 'Opponent Passing', 'netPassingYardsPerGame'),
        passDefYpgRank: 16,
        passDefYpa: getVal(t, 'passing', 'Opponent Passing', 'yardsPerPassAttempt'),
        passDefCmpPct: getVal(t, 'passing', 'Opponent Passing', 'completionPct'),
        passDefTds,
        passDefTdPerGame: passDefTds / gp,
        passDefTdRank: 16,
        sacksPerGame: defSacks / gp,

        recOffYpg: recOffYds / gp,
        recOffPerGame: recOffTotal / gp,
        recOffYpr: getVal(t, 'receiving', 'Own Receiving', 'yardsPerReception'),
        recDefYpg: recDefYds / gp,
        recDefYpgRank: 16,
        recDefPerGame: recDefTotal / gp,
        recDefPerGameRank: 16,
        recDefYpr: getVal(t, 'receiving', 'Opponent Receiving', 'yardsPerReception'),

        scoringOffPpg: getVal(t, 'passing', 'Own Passing', 'totalPointsPerGame'),
        scoringOffPpgRank: 16,
        scoringDefPpg: getVal(t, 'passing', 'Opponent Passing', 'totalPointsPerGame'),
        scoringDefPpgRank: 16,
        totalOffYpg: getVal(t, 'passing', 'Own Passing', 'yardsPerGame'),
        totalDefYpg: getVal(t, 'passing', 'Opponent Passing', 'yardsPerGame'),
        thirdDownConvPct: getVal(t, 'miscellaneous', 'Own Miscellaneous', 'thirdDownConvPct'),
        oppThirdDownConvPct: getVal(t, 'miscellaneous', 'Opponent Miscellaneous', 'thirdDownConvPct'),
        turnoverDiff: getVal(t, 'miscellaneous', 'Own Miscellaneous', 'turnOverDifferential'),
      };
    })
    .filter((x: NflTeamUnitStats | null): x is NflTeamUnitStats => Boolean(x));

  // Rank 1..32 (1 = best unit, 32 = worst unit)
  assignRanks(teams, t => t.rushOffYpg, (t, r) => { t.rushOffYpgRank = r; }, true);
  assignRanks(teams, t => t.rushOffYpc, (t, r) => { t.rushOffYpcRank = r; }, true);
  assignRanks(teams, t => t.rushOffTdPerGame, (t, r) => { t.rushOffTdRank = r; }, true);
  assignRanks(teams, t => t.rushDefYpg, (t, r) => { t.rushDefYpgRank = r; }, false);
  assignRanks(teams, t => t.rushDefYpc, (t, r) => { t.rushDefYpcRank = r; }, false);
  assignRanks(teams, t => t.rushDefTdPerGame, (t, r) => { t.rushDefTdRank = r; }, false);
  assignRanks(teams, t => t.passOffYpg, (t, r) => { t.passOffYpgRank = r; }, true);
  assignRanks(teams, t => t.passOffTdPerGame, (t, r) => { t.passOffTdRank = r; }, true);
  assignRanks(teams, t => t.passDefYpg, (t, r) => { t.passDefYpgRank = r; }, false);
  assignRanks(teams, t => t.passDefTdPerGame, (t, r) => { t.passDefTdRank = r; }, false);
  assignRanks(teams, t => t.recDefYpg, (t, r) => { t.recDefYpgRank = r; }, false);
  assignRanks(teams, t => t.recDefPerGame, (t, r) => { t.recDefPerGameRank = r; }, false);
  assignRanks(teams, t => t.scoringOffPpg, (t, r) => { t.scoringOffPpgRank = r; }, true);
  assignRanks(teams, t => t.scoringDefPpg, (t, r) => { t.scoringDefPpgRank = r; }, false);

  const byAbbr: Record<string, NflTeamUnitStats> = {};
  for (const t of teams) {
    byAbbr[t.abbr] = t;
    byAbbr[normalizeNflTeamKey(t.name)] = t;
  }

  const dvpResult = await fetchCbsNflDvp(teams);

  const next: CachedNflLeagueStats = {
    season,
    updatedAt: new Date(now).toISOString(),
    expiresAt: now + CACHE_TTL_MS,
    hasDvp: dvpResult.hasDvp,
    teams,
    byAbbr,
    dvp: dvpResult.dvp,
  };
  (globalThis as any)[GLOBAL_KEY] = next;
  return next;
}

export async function getLiveNflTeamStatsPair(awayTeam: string, homeTeam: string) {
  const league = await fetchLiveNflLeagueStats();
  return {
    season: league.season,
    updatedAt: league.updatedAt,
    hasDvp: league.hasDvp,
    dvp: league.dvp,
    awayStats: findTeamStats(league.byAbbr, awayTeam),
    homeStats: findTeamStats(league.byAbbr, homeTeam),
  };
}
