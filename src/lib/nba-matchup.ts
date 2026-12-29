/**
 * NBA Matchup Edge & Defense-vs-Position (DvP) Engine
 * ---------------------------------------------------
 * Combines live ESPN team defense stats (points, 3-pointers made, rebounds, assists allowed)
 * with live FantasyPros Defense-vs-Position (PG / SG / SF / PF / C) allowed stats so NBA
 * props reflect what the opponent actually gives up to THAT position and stat type.
 *
 * Rank convention across all 30 NBA teams:
 * - #1 = fewest allowed (toughest defense)
 * - #30 = most allowed (softest defense)
 */

export type NbaPosBucket = 'PG' | 'SG' | 'SF' | 'PF' | 'C';
export type NbaStatUnit = 'points' | 'threes' | 'rebounds' | 'assists';
export type NbaMatchupTier = 'strong_edge' | 'favorable' | 'even' | 'tough' | 'tough_matchup';

export interface NbaDvpRow {
  abbr: string;
  name: string;
  points: number;
  pointsRank: number; // 1 = fewest allowed, 30 = most allowed
  rebounds: number;
  reboundsRank: number;
  assists: number;
  assistsRank: number;
  threes: number;
  threesRank: number;
}

export interface NbaTeamStats {
  teamId: string;
  abbr: string;
  name: string;

  ptsOff: number;
  ptsOffRank: number; // 1 = highest scoring, 30 = lowest
  ptsDef: number;
  ptsDefRank: number; // 1 = fewest allowed, 30 = most allowed

  threesOff: number;
  threesOffRank: number;
  threesDef: number;
  threesDefRank: number; // 1 = fewest allowed, 30 = most allowed
  threePctDef: number;

  rebOff: number;
  rebOffRank: number;
  rebDef: number;
  rebDefRank: number; // 1 = fewest allowed, 30 = most allowed

  astOff: number;
  astOffRank: number;
  astDef: number;
  astDefRank: number; // 1 = fewest allowed, 30 = most allowed
}

export interface NbaDvpByPos {
  PG: Record<string, NbaDvpRow>;
  SG: Record<string, NbaDvpRow>;
  SF: Record<string, NbaDvpRow>;
  PF: Record<string, NbaDvpRow>;
  C: Record<string, NbaDvpRow>;
}

export interface NbaLeagueBundle {
  season: number;
  updatedAt: string;
  hasDvp: boolean;
  teams: NbaTeamStats[];
  byKey: Record<string, NbaTeamStats>;
  dvp: NbaDvpByPos;
}

export interface NbaUnitRow {
  unit: NbaStatUnit;
  label: string;
  offenseAbbr: string;
  defenseAbbr: string;
  offRank: number;
  defRank: number; // 1 = fewest allowed, 30 = most allowed
  offValueLabel: string;
  defValueLabel: string;
  plainSummary: string; // e.g. "BOS allows the 2nd-fewest points per game"
  score: number; // -1..+1 (positive favors Over/offense)
  tier: NbaMatchupTier;
  tierLabel: string;
  dvpBreakdown: Array<{ pos: NbaPosBucket; value: number; rank: number; label: string }>;
}

export interface NbaSideReport {
  offenseAbbr: string;
  offenseName: string;
  defenseAbbr: string;
  defenseName: string;
  units: NbaUnitRow[];
  biggestEdge: NbaUnitRow;
}

export interface NbaGameMatchupReport {
  season: number;
  updatedAt: string;
  hasDvp: boolean;
  awayTeam: string;
  homeTeam: string;
  awayAbbr: string;
  homeAbbr: string;
  awayStats: NbaTeamStats;
  homeStats: NbaTeamStats;
  awayOffenseVsHomeDefense: NbaSideReport;
  homeOffenseVsAwayDefense: NbaSideReport;
  dvp: NbaDvpByPos;
}

export interface NbaPropMatchupEdge {
  unit: NbaStatUnit;
  unitLabel: string;
  position: NbaPosBucket | null;
  offenseAbbr: string;
  defenseAbbr: string;
  defRank: number; // 1 = fewest allowed, 30 = most allowed
  defValue: number;
  side: 'over' | 'under';
  score: number; // -1..+1 oriented for selected side
  probDelta: number; // conservative ±0.05 max
  tier: NbaMatchupTier;
  tierLabel: string;
  badgeText: string | null; // null unless true outlier (<=6 or >=25)
  badgeVariant: 'smash' | 'tough' | null;
  plainLine: string; // e.g. "BOS allows the 5th-fewest points per game to PGs"
  usedDvp: boolean;
  baseEvPercent?: number;
  adjustedEvPercent?: number;
}

export const NBA_MAX_PROB_DELTA = 0.05; // Cap NBA matchup shift at ±5.0 percentage points
export const NBA_POSITIONS: NbaPosBucket[] = ['PG', 'SG', 'SF', 'PF', 'C'];

const TEAM_COUNT = 30;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function formatOrdinalRank(rank: number): string {
  const n = Math.round(rank);
  if (!Number.isFinite(n) || n <= 0) return '—';
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

export function formatAllowedRankPhrase(rank: number): string {
  const r = Math.max(1, Math.min(TEAM_COUNT, Math.round(rank)));
  if (r >= 16) {
    const mostRank = TEAM_COUNT + 1 - r; // #30 = most allowed, #29 = 2nd-most allowed
    return mostRank === 1 ? 'the most' : `the ${formatOrdinalRank(mostRank)}-most`;
  }
  return r === 1 ? 'the fewest' : `the ${formatOrdinalRank(r)}-fewest`;
}

export function formatShortAllowedTag(rank: number, statShort: string, defAbbr: string): string {
  const r = Math.max(1, Math.min(TEAM_COUNT, Math.round(rank)));
  if (r >= 16) {
    const mostRank = TEAM_COUNT + 1 - r;
    const ord = mostRank === 1 ? 'most' : `${formatOrdinalRank(mostRank)}-most`;
    return `${defAbbr} allows ${ord} ${statShort}`;
  }
  const ord = r === 1 ? 'fewest' : `${formatOrdinalRank(r)}-fewest`;
  return `${defAbbr} allows ${ord} ${statShort}`;
}

export const NBA_OUTLIER_MAX_RANK = 8; // Top 8 stingiest (<=8) and Bottom 8 softest (>=23) out of 30 teams

export function isNbaDefRankOutlier(defRank: number): boolean {
  const r = Math.round(defRank);
  return r <= NBA_OUTLIER_MAX_RANK || r >= TEAM_COUNT + 1 - NBA_OUTLIER_MAX_RANK;
}

export function getNbaMatchupTierFromDefRank(defRank: number): { tier: NbaMatchupTier; label: string } {
  const r = Math.round(defRank);
  if (r >= TEAM_COUNT + 1 - NBA_OUTLIER_MAX_RANK) {
    return { tier: 'strong_edge', label: 'Strong Edge' };
  }
  if (r <= NBA_OUTLIER_MAX_RANK) {
    return { tier: 'tough_matchup', label: 'Tough Matchup' };
  }
  return { tier: 'even', label: 'Even' };
}

export function getNbaMatchupTier(score: number): { tier: NbaMatchupTier; label: string } {
  if (score >= 0.45) return { tier: 'strong_edge', label: 'Strong Edge' };
  if (score >= 0.18) return { tier: 'favorable', label: 'Favorable' };
  if (score > -0.18) return { tier: 'even', label: 'Even' };
  if (score > -0.45) return { tier: 'tough', label: 'Tough' };
  return { tier: 'tough_matchup', label: 'Tough Matchup' };
}

export function mapNbaPositionBucket(pos?: string): NbaPosBucket | null {
  const p = (pos || '').toUpperCase().trim();
  if (!p) return null;
  if (p === 'PG') return 'PG';
  if (p === 'SG') return 'SG';
  if (p === 'SF') return 'SF';
  if (p === 'PF') return 'PF';
  if (p === 'C') return 'C';
  if (p === 'G' || p.includes('POINT')) return 'PG';
  if (p.includes('SHOOT')) return 'SG';
  if (p === 'G-F' || p === 'F-G') return 'SF';
  if (p === 'F') return 'SF';
  if (p === 'F-C' || p === 'C-F') return 'C';
  if (p.includes('CENTER')) return 'C';
  if (p.includes('FORWARD')) return 'PF';
  return null;
}

export function mapNbaPositionPlural(pos: NbaPosBucket): string {
  switch (pos) {
    case 'PG': return 'PGs';
    case 'SG': return 'SGs';
    case 'SF': return 'SFs';
    case 'PF': return 'PFs';
    case 'C': return 'centers';
  }
}

export function mapNbaMarketToUnit(marketKey?: string): NbaStatUnit | null {
  const mk = (marketKey || '')
    .toLowerCase()
    .replace(/^player_/, '')
    .replace(/_alternate$/, '')
    .replace(/_alt$/, '');
  if (mk === 'points' || mk === 'pts') return 'points';
  if (mk === 'threes' || mk === '3pt' || mk === 'three_pointers') return 'threes';
  if (mk === 'rebounds' || mk === 'reb') return 'rebounds';
  if (mk === 'assists' || mk === 'ast') return 'assists';
  return null;
}

export function normalizeNbaTeamKey(name?: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/[^a-z0-9]/g, '');
}

// Normalize team abbreviation differences between ESPN & FantasyPros
const NBA_ABBR_ALIASES: Record<string, string> = {
  GS: 'GSW',
  NO: 'NOP',
  NY: 'NYK',
  SA: 'SAS',
  UTAH: 'UTA',
  WSH: 'WAS',
  PHO: 'PHX',
  BRK: 'BKN',
  CHO: 'CHA',
  UTH: 'UTA',
};

export function canonicalNbaAbbr(abbr?: string): string {
  const u = (abbr || '').trim().toUpperCase();
  return NBA_ABBR_ALIASES[u] || u;
}

export function findNbaTeamStats(
  byKey: Record<string, NbaTeamStats> | undefined,
  teamNameOrAbbr?: string
): NbaTeamStats | null {
  if (!byKey || !teamNameOrAbbr) return null;
  const upper = canonicalNbaAbbr(teamNameOrAbbr);
  const norm = normalizeNbaTeamKey(teamNameOrAbbr);
  if (byKey[upper]) return byKey[upper];
  if (byKey[norm]) return byKey[norm];
  for (const stat of Object.values(byKey)) {
    if (canonicalNbaAbbr(stat.abbr) === upper) return stat;
    const sn = normalizeNbaTeamKey(stat.name);
    if (sn === norm || (norm.length >= 4 && (sn.includes(norm) || norm.includes(sn)))) {
      return stat;
    }
  }
  return null;
}

function getDvpForTeamPos(dvp: NbaDvpByPos | undefined, abbr: string, pos: NbaPosBucket): NbaDvpRow | null {
  if (!dvp || !dvp[pos]) return null;
  const cAbbr = canonicalNbaAbbr(abbr);
  return dvp[pos][cAbbr] || dvp[pos][abbr.toUpperCase()] || null;
}

function getStatPhrase(unit: NbaStatUnit): { full: string; short: string; valueUnit: string } {
  switch (unit) {
    case 'points': return { full: 'points per game', short: 'pts', valueUnit: 'pts/g' };
    case 'threes': return { full: '3-pointers per game', short: '3PT', valueUnit: '3PM/g' };
    case 'rebounds': return { full: 'rebounds per game', short: 'reb', valueUnit: 'reb/g' };
    case 'assists': return { full: 'assists per game', short: 'ast', valueUnit: 'ast/g' };
  }
}

export function buildNbaUnitRow(
  unit: NbaStatUnit,
  off: NbaTeamStats,
  def: NbaTeamStats,
  dvp: NbaDvpByPos
): NbaUnitRow {
  const phrase = getStatPhrase(unit);
  let offVal = 0;
  let offRank = 15;
  let defVal = 0;
  let defRank = 15;
  let label = 'Points';

  if (unit === 'points') {
    label = 'Points';
    offVal = off.ptsOff; offRank = off.ptsOffRank;
    defVal = def.ptsDef; defRank = def.ptsDefRank;
  } else if (unit === 'threes') {
    label = '3-Pointers';
    offVal = off.threesOff; offRank = off.threesOffRank;
    defVal = def.threesDef; defRank = def.threesDefRank;
  } else if (unit === 'rebounds') {
    label = 'Rebounds';
    offVal = off.rebOff; offRank = off.rebOffRank;
    defVal = def.rebDef; defRank = def.rebDefRank;
  } else {
    label = 'Assists';
    offVal = off.astOff; offRank = off.astOffRank;
    defVal = def.astDef; defRank = def.astDefRank;
  }

  const defWeakness = (defRank - 15.5) / 14.5;
  const offStrength = (15.5 - offRank) / 14.5;
  const score = clamp(0.65 * defWeakness + 0.35 * offStrength, -1, 1);
  // Verdict pill reflects the defense rank directly (top 8 = Tough Matchup, bottom 8 = Strong Edge, middle 14 = Even)
  const { tier, label: tierLabel } = getNbaMatchupTierFromDefRank(defRank);

  const dvpBreakdown = NBA_POSITIONS.map(pos => {
    const row = getDvpForTeamPos(dvp, def.abbr, pos);
    if (!row) return null;
    const val = unit === 'points' ? row.points : unit === 'threes' ? row.threes : unit === 'rebounds' ? row.rebounds : row.assists;
    const rank = unit === 'points' ? row.pointsRank : unit === 'threes' ? row.threesRank : unit === 'rebounds' ? row.reboundsRank : row.assistsRank;
    return {
      pos,
      value: val,
      rank,
      label: `${val.toFixed(1)} (${formatAllowedRankPhrase(rank).replace('the ', '')})`,
    };
  }).filter((x): x is NonNullable<typeof x> => Boolean(x));

  return {
    unit,
    label,
    offenseAbbr: off.abbr,
    defenseAbbr: def.abbr,
    offRank,
    defRank,
    offValueLabel: `${offVal.toFixed(1)} ${phrase.valueUnit}`,
    defValueLabel: `${defVal.toFixed(1)} allowed`,
    plainSummary: `${def.abbr} allows ${formatAllowedRankPhrase(defRank)} ${phrase.full}`,
    score,
    tier,
    tierLabel,
    dvpBreakdown,
  };
}

export function buildNbaSideReport(
  off: NbaTeamStats,
  def: NbaTeamStats,
  dvp: NbaDvpByPos
): NbaSideReport {
  const units: NbaUnitRow[] = [
    buildNbaUnitRow('points', off, def, dvp),
    buildNbaUnitRow('threes', off, def, dvp),
    buildNbaUnitRow('rebounds', off, def, dvp),
    buildNbaUnitRow('assists', off, def, dvp),
  ];
  const biggestEdge = [...units].sort((a, b) => b.defRank - a.defRank)[0];
  return {
    offenseAbbr: off.abbr,
    offenseName: off.name,
    defenseAbbr: def.abbr,
    defenseName: def.name,
    units,
    biggestEdge,
  };
}

export function buildNbaGameMatchupReport(
  awayStats: NbaTeamStats,
  homeStats: NbaTeamStats,
  bundle: NbaLeagueBundle
): NbaGameMatchupReport {
  return {
    season: bundle.season,
    updatedAt: bundle.updatedAt,
    hasDvp: bundle.hasDvp,
    awayTeam: awayStats.name,
    homeTeam: homeStats.name,
    awayAbbr: awayStats.abbr,
    homeAbbr: homeStats.abbr,
    awayStats,
    homeStats,
    awayOffenseVsHomeDefense: buildNbaSideReport(awayStats, homeStats, bundle.dvp),
    homeOffenseVsAwayDefense: buildNbaSideReport(homeStats, awayStats, bundle.dvp),
    dvp: bundle.dvp,
  };
}

/**
 * Evaluate the NBA matchup edge for a single player prop.
 * Uses exact position-level Defense-vs-Position (DvP) when available,
 * falling back cleanly to team-level defense allowed for the exact stat type.
 */
export function evaluateNbaPropMatchup({
  offStats,
  defStats,
  dvp,
  marketKey,
  side = 'over',
  playerPosition,
}: {
  offStats?: NbaTeamStats | null;
  defStats?: NbaTeamStats | null;
  dvp?: NbaDvpByPos | null;
  marketKey?: string;
  side?: 'over' | 'under';
  playerPosition?: string;
}): NbaPropMatchupEdge | null {
  if (!offStats || !defStats) return null;
  const unit = mapNbaMarketToUnit(marketKey);
  if (!unit) return null;

  const phrase = getStatPhrase(unit);
  const pos = mapNbaPositionBucket(playerPosition);
  const dvpRow = pos && dvp ? getDvpForTeamPos(dvp, defStats.abbr, pos) : null;

  let defRank = 15;
  let defValue = 0;
  let usedDvp = false;

  if (dvpRow) {
    usedDvp = true;
    defRank = unit === 'points' ? dvpRow.pointsRank : unit === 'threes' ? dvpRow.threesRank : unit === 'rebounds' ? dvpRow.reboundsRank : dvpRow.assistsRank;
    defValue = unit === 'points' ? dvpRow.points : unit === 'threes' ? dvpRow.threes : unit === 'rebounds' ? dvpRow.rebounds : dvpRow.assists;
  } else {
    defRank = unit === 'points' ? defStats.ptsDefRank : unit === 'threes' ? defStats.threesDefRank : unit === 'rebounds' ? defStats.rebDefRank : defStats.astDefRank;
    defValue = unit === 'points' ? defStats.ptsDef : unit === 'threes' ? defStats.threesDef : unit === 'rebounds' ? defStats.rebDef : defStats.astDef;
  }

  // Team offense rank adds light context (25%) alongside specific defense allowed (75%)
  const offRank = unit === 'points' ? offStats.ptsOffRank : unit === 'threes' ? offStats.threesOffRank : unit === 'rebounds' ? offStats.rebOffRank : offStats.astOffRank;
  const defWeakness = (defRank - 15.5) / 14.5;
  const offStrength = (15.5 - offRank) / 14.5;
  const rawScore = clamp(0.75 * defWeakness + 0.25 * offStrength, -1, 1);

  const sideScore = side === 'under' ? -rawScore : rawScore;
  const probDelta = clamp(sideScore * NBA_MAX_PROB_DELTA, -NBA_MAX_PROB_DELTA, NBA_MAX_PROB_DELTA);
  const { tier, label: tierLabel } = getNbaMatchupTier(sideScore);

  const posSuffix = usedDvp && pos ? ` to ${mapNbaPositionPlural(pos)}` : '';
  const plainLine = `${defStats.abbr} allows ${formatAllowedRankPhrase(defRank)} ${phrase.full}${posSuffix}`;

  // Strict top-8 / bottom-8 gate: ignore middle-of-the-pack defenses (e.g. 13th-fewest)
  let badgeText: string | null = null;
  let badgeVariant: 'smash' | 'tough' | null = null;
  const shortTarget = usedDvp && pos ? `${pos} ${phrase.short}` : phrase.short;
  const softCutoff = TEAM_COUNT + 1 - NBA_OUTLIER_MAX_RANK; // 23 (8th-most allowed)
  const toughCutoff = NBA_OUTLIER_MAX_RANK; // 8 (8th-fewest allowed)

  if (side === 'over') {
    if (defRank >= softCutoff) {
      badgeText = formatShortAllowedTag(defRank, shortTarget, defStats.abbr);
      badgeVariant = 'smash';
    } else if (defRank <= toughCutoff) {
      badgeText = formatShortAllowedTag(defRank, shortTarget, defStats.abbr);
      badgeVariant = 'tough';
    }
  } else {
    if (defRank <= toughCutoff) {
      badgeText = formatShortAllowedTag(defRank, shortTarget, defStats.abbr);
      badgeVariant = 'smash';
    } else if (defRank >= softCutoff) {
      badgeText = formatShortAllowedTag(defRank, shortTarget, defStats.abbr);
      badgeVariant = 'tough';
    }
  }

  return {
    unit,
    unitLabel: unit === 'threes' ? '3-Pointers' : unit.charAt(0).toUpperCase() + unit.slice(1),
    position: pos,
    offenseAbbr: offStats.abbr,
    defenseAbbr: defStats.abbr,
    defRank,
    defValue,
    side,
    score: sideScore,
    probDelta,
    tier,
    tierLabel,
    badgeText,
    badgeVariant,
    plainLine,
    usedDvp,
  };
}
