/**
 * NFL Matchup Edge Engine
 * -----------------------
 * Compares live season team offense vs. opposing team defense rankings & efficiency
 * (e.g. DET #4 Rush Off 135.3 YPG vs. NYG #24 Rush Def 123.7 YPG allowed) and translates
 * real unit mismatches — amplified modestly for elite players — into a calibrated
 * probability / Expected Value adjustment for Pro users.
 */

export type MatchupTier = 'elite_smash' | 'favorable' | 'neutral' | 'tough' | 'lockdown';
export type NflMatchupUnit = 'rush' | 'pass' | 'receiving' | 'scoring';
export type NflPosBucket = 'QB' | 'RB' | 'WR' | 'TE';

export const NFL_POSITIONS: NflPosBucket[] = ['QB', 'RB', 'WR', 'TE'];

export interface NflDvpRow {
  pos: NflPosBucket;
  nickname: string; // e.g. "Giants"
  abbr: string; // resolved ESPN team abbr e.g. "NYG"
  passYds: number;
  passYdsRank: number; // 1 = fewest allowed, 32 = most allowed
  passTds: number;
  passTdsRank: number;
  rushYds: number;
  rushYdsRank: number;
  rushTds: number;
  rushTdsRank: number;
  targets: number;
  receptions: number;
  receptionsRank: number;
  recYds: number;
  recYdsRank: number;
  recTds: number;
  recTdsRank: number;
}

export interface NflDvpByPos {
  QB: Record<string, NflDvpRow>;
  RB: Record<string, NflDvpRow>;
  WR: Record<string, NflDvpRow>;
  TE: Record<string, NflDvpRow>;
}

export interface NflDvpBreakdownItem {
  pos: NflPosBucket;
  metric: string; // e.g. "pass yds", "rec yds", "rush yds", "rec TDs"
  value: number;
  rank: number; // 1 = fewest allowed, 32 = most allowed
  label: string; // e.g. "51.3 yds/g (15th-most)"
}

export interface NflTeamUnitStats {
  teamId: string;
  abbr: string;
  name: string;
  gamesPlayed: number;

  // Rushing Offense & Defense Allowed
  rushOffYpg: number;
  rushOffYpgRank: number; // 1 = best, 32 = worst
  rushOffYpc: number;
  rushOffYpcRank: number;
  rushOffTds?: number;
  rushOffTdPerGame: number;
  rushOffTdRank?: number;
  rushDefYpg: number;
  rushDefYpgRank: number; // 1 = best (fewest allowed), 32 = worst (most allowed)
  rushDefYpc: number;
  rushDefYpcRank: number;
  rushDefTds?: number;
  rushDefTdPerGame: number;
  rushDefTdRank?: number;

  // Passing Offense & Defense Allowed
  passOffYpg: number; // net passing yards/game
  passOffYpgRank: number;
  passOffYpa: number;
  passOffCmpPct: number;
  passOffTds?: number;
  passOffTdPerGame: number;
  passOffTdRank?: number;
  passDefYpg: number; // net passing yards allowed/game
  passDefYpgRank: number;
  passDefYpa: number;
  passDefCmpPct: number;
  passDefTds?: number;
  passDefTdPerGame: number;
  passDefTdRank?: number;
  sacksPerGame: number;

  // Receiving Offense & Defense Allowed
  recOffYpg: number;
  recOffPerGame: number;
  recOffYpr: number;
  recDefYpg: number;
  recDefYpgRank: number;
  recDefPerGame: number;
  recDefPerGameRank?: number;
  recDefYpr: number;

  // Scoring & Total Context
  scoringOffPpg: number;
  scoringOffPpgRank: number;
  scoringDefPpg: number;
  scoringDefPpgRank: number;
  totalOffYpg: number;
  totalDefYpg: number;
  thirdDownConvPct: number;
  oppThirdDownConvPct: number;
  turnoverDiff: number;
}

export interface NflDetailStat {
  label: string;
  value: string;
}

export interface NflUnitComparison {
  unit: NflMatchupUnit;
  label: string;
  offenseTeamAbbr: string;
  defenseTeamAbbr: string;
  offRank: number;
  defRank: number;
  rankGap: number; // defRank - offRank (positive favors offense, e.g. 24 - 4 = +20)
  offValueLabel: string; // e.g. "135.3 yds/g"
  defValueLabel: string; // e.g. "123.7 allowed"
  offSubLabel: string; // compact secondary string for mini card
  defSubLabel: string; // compact secondary string for mini card
  offExtraStats: NflDetailStat[]; // additional stats ONLY (shown in popover, never repeating primary stat)
  defExtraStats: NflDetailStat[]; // additional stats ONLY (shown in popover, never repeating primary stat)
  dvpBreakdown?: NflDvpBreakdownItem[]; // position-level breakdown (QB / RB / WR / TE)
  score: number; // -1..+1 (positive favors offense)
  tier: MatchupTier;
  tierLabel: string;
  summary: string;
}

export interface NflMatchupSideReport {
  offenseAbbr: string;
  offenseName: string;
  defenseAbbr: string;
  defenseName: string;
  units: NflUnitComparison[];
  biggestEdge: NflUnitComparison;
}

export interface NflGameMatchupReport {
  season: number;
  awayTeam: string;
  homeTeam: string;
  awayAbbr: string;
  homeAbbr: string;
  awayStats: NflTeamUnitStats;
  homeStats: NflTeamUnitStats;
  awayOffenseVsHomeDefense: NflMatchupSideReport;
  homeOffenseVsAwayDefense: NflMatchupSideReport;
  dvp?: NflDvpByPos;
  hasDvp?: boolean;
  updatedAt: string;
}

export interface NflPlayerSeasonSummary {
  gamesPlayed: number;
  rushYds: number;
  rushTds: number;
  recYds: number;
  recTds: number;
  receptions: number;
  passYds: number;
  passTds: number;
  tdGames: number;
  totalTds: number;
}

export interface NflPropMatchupEdge {
  unit: NflMatchupUnit;
  unitLabel: string;
  offenseAbbr: string;
  defenseAbbr: string;
  offRank: number;
  defRank: number;
  offValueLabel: string;
  defValueLabel: string;
  offSubLabel: string;
  defSubLabel: string;
  side: 'over' | 'under';
  rawScore: number; // -1..+1 before side inversion
  score: number; // -1..+1 oriented for the selected side (+ helps this pick)
  playerCaliberMultiplier: number; // 1.00 .. 1.25
  playerCaliberLabel: string | null;
  probDelta: number; // signed probability adjustment (-0.06..+0.06)
  tier: MatchupTier;
  tierLabel: string;
  headline: string;
  detail: string;
  badgeText?: string | null; // personable inline badge e.g. "21 TDs · 12/13 games" or "113 yds/g · NYG #24 rush D"
  badgeVariant?: 'smash' | 'tough' | 'player' | null;
  defenseStatLabel?: string; // e.g. "NYG #11 vs rush TDs" or "NYG #21 vs TE rec yds"
  playerShareLabel?: string | null; // e.g. "19 of DET's 22 rush TDs (86%)"
  position?: NflPosBucket | null;
  usedDvp?: boolean;
  defValue?: number;
  plainLine?: string; // e.g. "NYG allows the 12th-most receiving yards per game to TEs"
  baseEvPercent?: number;
  adjustedEvPercent?: number;
}

export const NFL_MAX_PROB_DELTA = 0.06; // Cap matchup boost/penalty at ±6.0 percentage points

// Approximate NFL team-average baselines for efficiency comparisons
const LEAGUE_AVG_YPC = 4.3;
const LEAGUE_AVG_YPA = 7.0;
const LEAGUE_AVG_YPR = 10.6;
const LEAGUE_AVG_PPG = 22.5;
const LEAGUE_AVG_TD_PG = 1.0;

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

export function formatNflAllowedRankPhrase(rank: number): string {
  const r = Math.max(1, Math.min(32, Math.round(rank)));
  if (r >= 17) {
    const mostRank = 33 - r; // #32 = most allowed, #31 = 2nd-most allowed
    return mostRank === 1 ? 'the most' : `the ${formatOrdinalRank(mostRank)}-most`;
  }
  return r === 1 ? 'the fewest' : `the ${formatOrdinalRank(r)}-fewest`;
}

export function mapNflPositionBucket(pos?: string): NflPosBucket | null {
  const p = (pos || '').toUpperCase().trim();
  if (!p) return null;
  if (p === 'QB' || p.includes('QUARTERBACK')) return 'QB';
  if (p === 'RB' || p === 'FB' || p === 'HB' || p.includes('RUNNING')) return 'RB';
  if (p === 'WR' || p.includes('WIDE')) return 'WR';
  if (p === 'TE' || p.includes('TIGHT')) return 'TE';
  return null;
}

export function mapNflPositionPlural(pos: NflPosBucket): string {
  switch (pos) {
    case 'QB': return 'QBs';
    case 'RB': return 'RBs';
    case 'WR': return 'WRs';
    case 'TE': return 'TEs';
  }
}

function getNflDvpRow(dvp: NflDvpByPos | null | undefined, abbr: string, pos: NflPosBucket): NflDvpRow | null {
  if (!dvp || !dvp[pos]) return null;
  return dvp[pos][abbr.toUpperCase()] || null;
}

function buildDvpBreakdownForUnit(
  unit: NflMatchupUnit,
  defAbbr: string,
  dvp?: NflDvpByPos | null
): NflDvpBreakdownItem[] {
  if (!dvp) return [];
  const items: NflDvpBreakdownItem[] = [];

  const push = (pos: NflPosBucket, metric: string, value: number, rank: number, suffix: string) => {
    const shortRank = formatNflAllowedRankPhrase(rank).replace('the ', '');
    items.push({
      pos,
      metric,
      value,
      rank,
      label: `${value.toFixed(1)} ${suffix} (${shortRank})`,
    });
  };

  if (unit === 'rush') {
    const rb = getNflDvpRow(dvp, defAbbr, 'RB');
    const qb = getNflDvpRow(dvp, defAbbr, 'QB');
    if (rb) push('RB', 'rush yds', rb.rushYds, rb.rushYdsRank, 'yds/g');
    if (qb) push('QB', 'rush yds', qb.rushYds, qb.rushYdsRank, 'yds/g');
  } else if (unit === 'pass' || unit === 'receiving') {
    const qb = getNflDvpRow(dvp, defAbbr, 'QB');
    const wr = getNflDvpRow(dvp, defAbbr, 'WR');
    const te = getNflDvpRow(dvp, defAbbr, 'TE');
    const rb = getNflDvpRow(dvp, defAbbr, 'RB');
    if (qb) push('QB', 'pass yds', qb.passYds, qb.passYdsRank, 'yds/g');
    if (wr) push('WR', 'rec yds', wr.recYds, wr.recYdsRank, 'yds/g');
    if (te) push('TE', 'rec yds', te.recYds, te.recYdsRank, 'yds/g');
    if (rb) push('RB', 'rec yds', rb.recYds, rb.recYdsRank, 'yds/g');
  } else if (unit === 'scoring') {
    const rb = getNflDvpRow(dvp, defAbbr, 'RB');
    const wr = getNflDvpRow(dvp, defAbbr, 'WR');
    const te = getNflDvpRow(dvp, defAbbr, 'TE');
    const qb = getNflDvpRow(dvp, defAbbr, 'QB');
    if (rb) push('RB', 'rush TDs', rb.rushTds, rb.rushTdsRank, 'TD/g');
    if (wr) push('WR', 'rec TDs', wr.recTds, wr.recTdsRank, 'TD/g');
    if (te) push('TE', 'rec TDs', te.recTds, te.recTdsRank, 'TD/g');
    if (qb) push('QB', 'pass TDs', qb.passTds, qb.passTdsRank, 'TD/g');
  }

  return items;
}

export function getMatchupTier(score: number): { tier: MatchupTier; label: string } {
  if (score >= 0.45) return { tier: 'elite_smash', label: 'Strong Edge' };
  if (score >= 0.18) return { tier: 'favorable', label: 'Favorable' };
  if (score > -0.18) return { tier: 'neutral', label: 'Even' };
  if (score > -0.45) return { tier: 'tough', label: 'Tough' };
  return { tier: 'lockdown', label: 'Tough Matchup' };
}

export function mapNflMarketToUnit(marketKey?: string): NflMatchupUnit | null {
  const mk = (marketKey || '')
    .toLowerCase()
    .replace(/^player_/, '')
    .replace(/_alternate$/, '')
    .replace(/_alt$/, '');
  if (mk === 'rush_yds' || mk === 'rushing_yards' || mk === 'rushing_attempts') return 'rush';
  if (mk === 'pass_yds' || mk === 'passing_yards' || mk === 'pass_tds' || mk === 'passing_tds') return 'pass';
  if (mk === 'reception_yds' || mk === 'receiving_yards' || mk === 'receptions') return 'receiving';
  if (mk === 'anytime_td' || mk === 'tds_over' || mk === 'first_td') return 'scoring';
  return null;
}

/**
 * Strict outlier gate for inline Player Props & Parlay Builder matchup tags.
 * Only surfaces true mismatches so rows stay clean and scannable:
 * - Strong Edge: edge >= +2.5% OR top-5 offense vs bottom-8 defense (Over)
 * - Tough Matchup: edge <= -2.5% OR bottom-10 offense vs top-6 defense (Over)
 * - Returns null for everything in between (render no badge at all).
 */
export function getOutlierMatchupBadge(
  edge?: NflPropMatchupEdge | null
): { variant: 'smash' | 'tough' | 'player'; label: string } | null {
  if (!edge) return null;
  if (edge.badgeText && edge.badgeVariant) {
    return { variant: edge.badgeVariant, label: edge.badgeText };
  }
  const isSmash =
    edge.probDelta >= 0.025 ||
    (edge.side === 'over' && edge.offRank <= 5 && edge.defRank >= 25);
  if (isSmash) {
    return { variant: 'smash', label: `Strong Edge · #${edge.offRank} vs #${edge.defRank}` };
  }
  const isTough =
    edge.probDelta <= -0.025 ||
    (edge.side === 'over' && edge.offRank >= 23 && edge.defRank <= 6);
  if (isTough) {
    return { variant: 'tough', label: `Tough Matchup · #${edge.offRank} vs #${edge.defRank}` };
  }
  return null;
}

export function buildUnitComparison(
  unit: NflMatchupUnit,
  off: NflTeamUnitStats,
  def: NflTeamUnitStats,
  dvp?: NflDvpByPos | null
): NflUnitComparison {
  const dvpBreakdown = buildDvpBreakdownForUnit(unit, def.abbr, dvp);
  if (unit === 'rush') {
    const offStrength = (16.5 - off.rushOffYpgRank) / 15.5;
    const defWeakness = (def.rushDefYpgRank - 16.5) / 15.5;
    const offEff = clamp((off.rushOffYpc - LEAGUE_AVG_YPC) / 0.8, -1, 1);
    const defEff = clamp((def.rushDefYpc - LEAGUE_AVG_YPC) / 0.8, -1, 1);
    const score = clamp(0.5 * defWeakness + 0.3 * offStrength + 0.2 * (offEff * 0.5 + defEff * 0.5), -1, 1);
    const { tier, label } = getMatchupTier(score);
    const gap = def.rushDefYpgRank - off.rushOffYpgRank;
    return {
      unit,
      label: 'Rushing',
      offenseTeamAbbr: off.abbr,
      defenseTeamAbbr: def.abbr,
      offRank: off.rushOffYpgRank,
      defRank: def.rushDefYpgRank,
      rankGap: gap,
      offValueLabel: `${off.rushOffYpg.toFixed(1)} yds/g`,
      defValueLabel: `${def.rushDefYpg.toFixed(1)} allowed`,
      offSubLabel: `${off.rushOffYpc.toFixed(1)} yds/carry · ${off.rushOffTdPerGame.toFixed(1)} TD/g`,
      defSubLabel: `${def.rushDefYpc.toFixed(1)} yds/carry · ${def.rushDefTdPerGame.toFixed(1)} TD/g`,
      offExtraStats: [
        { label: 'Yards per carry', value: off.rushOffYpc.toFixed(1) },
        { label: 'Rush TDs per game', value: `${off.rushOffTdPerGame.toFixed(1)}${off.rushOffTdRank ? ` (#${off.rushOffTdRank})` : ''}` },
      ],
      defExtraStats: [
        { label: 'Yards per carry allowed', value: def.rushDefYpc.toFixed(1) },
        { label: 'Rush TDs allowed/g', value: `${def.rushDefTdPerGame.toFixed(1)}${def.rushDefTdRank ? ` (#${def.rushDefTdRank})` : ''}` },
      ],
      dvpBreakdown,
      score,
      tier,
      tierLabel: label,
      summary: `${off.abbr} rush offense (${formatOrdinalRank(off.rushOffYpgRank)}) vs. ${def.abbr} rush defense (${formatOrdinalRank(def.rushDefYpgRank)})`,
    };
  }

  if (unit === 'pass') {
    const offStrength = (16.5 - off.passOffYpgRank) / 15.5;
    const defWeakness = (def.passDefYpgRank - 16.5) / 15.5;
    const offEff = clamp((off.passOffYpa - LEAGUE_AVG_YPA) / 1.4, -1, 1);
    const defEff = clamp((def.passDefYpa - LEAGUE_AVG_YPA) / 1.4, -1, 1);
    const score = clamp(0.5 * defWeakness + 0.3 * offStrength + 0.2 * (offEff * 0.5 + defEff * 0.5), -1, 1);
    const { tier, label } = getMatchupTier(score);
    const gap = def.passDefYpgRank - off.passOffYpgRank;
    return {
      unit,
      label: 'Passing',
      offenseTeamAbbr: off.abbr,
      defenseTeamAbbr: def.abbr,
      offRank: off.passOffYpgRank,
      defRank: def.passDefYpgRank,
      rankGap: gap,
      offValueLabel: `${off.passOffYpg.toFixed(1)} yds/g`,
      defValueLabel: `${def.passDefYpg.toFixed(1)} allowed`,
      offSubLabel: `${off.passOffYpa.toFixed(1)} yds/att · ${off.recOffPerGame.toFixed(1)} rec/g`,
      defSubLabel: `${def.passDefYpa.toFixed(1)} yds/att · ${def.sacksPerGame.toFixed(1)} sacks/g`,
      offExtraStats: [
        { label: 'Yards per pass', value: off.passOffYpa.toFixed(1) },
        { label: 'Catches per game', value: off.recOffPerGame.toFixed(1) },
        { label: 'Pass TDs per game', value: `${off.passOffTdPerGame.toFixed(1)}${off.passOffTdRank ? ` (#${off.passOffTdRank})` : ''}` },
      ],
      defExtraStats: [
        { label: 'Yards per pass allowed', value: def.passDefYpa.toFixed(1) },
        { label: 'Catches allowed/g', value: `${def.recDefPerGame.toFixed(1)}${def.recDefPerGameRank ? ` (#${def.recDefPerGameRank})` : ''}` },
        { label: 'Pass TDs allowed/g', value: `${def.passDefTdPerGame.toFixed(1)}${def.passDefTdRank ? ` (#${def.passDefTdRank})` : ''}` },
        { label: 'Sacks per game', value: def.sacksPerGame.toFixed(1) },
      ],
      dvpBreakdown,
      score,
      tier,
      tierLabel: label,
      summary: `${off.abbr} pass offense (${formatOrdinalRank(off.passOffYpgRank)}) vs. ${def.abbr} pass defense (${formatOrdinalRank(def.passDefYpgRank)})`,
    };
  }

  if (unit === 'receiving') {
    const offStrength = (16.5 - off.passOffYpgRank) / 15.5;
    const defWeakness = (def.recDefYpgRank - 16.5) / 15.5;
    const offEff = clamp((off.recOffYpr - LEAGUE_AVG_YPR) / 2.0, -1, 1);
    const defEff = clamp((def.recDefYpr - LEAGUE_AVG_YPR) / 2.0, -1, 1);
    const score = clamp(0.5 * defWeakness + 0.3 * offStrength + 0.2 * (offEff * 0.5 + defEff * 0.5), -1, 1);
    const { tier, label } = getMatchupTier(score);
    const gap = def.recDefYpgRank - off.passOffYpgRank;
    return {
      unit,
      label: 'Passing',
      offenseTeamAbbr: off.abbr,
      defenseTeamAbbr: def.abbr,
      offRank: off.passOffYpgRank,
      defRank: def.recDefYpgRank,
      rankGap: gap,
      offValueLabel: `${off.recOffYpg.toFixed(1)} yds/g`,
      defValueLabel: `${def.recDefYpg.toFixed(1)} allowed`,
      offSubLabel: `${off.recOffPerGame.toFixed(1)} rec/g · ${off.recOffYpr.toFixed(1)} yds/rec`,
      defSubLabel: `${def.recDefPerGame.toFixed(1)} rec/g · ${def.recDefYpr.toFixed(1)} yds/rec`,
      offExtraStats: [
        { label: 'Catches per game', value: off.recOffPerGame.toFixed(1) },
        { label: 'Yards per catch', value: off.recOffYpr.toFixed(1) },
      ],
      defExtraStats: [
        { label: 'Catches allowed/g', value: def.recDefPerGame.toFixed(1) },
        { label: 'Yards per catch allowed', value: def.recDefYpr.toFixed(1) },
      ],
      dvpBreakdown,
      score,
      tier,
      tierLabel: label,
      summary: `${off.abbr} pass offense (${formatOrdinalRank(off.passOffYpgRank)}) vs. ${def.abbr} receiving defense (${formatOrdinalRank(def.recDefYpgRank)})`,
    };
  }

  // scoring / anytime TD
  const offStrength = (16.5 - off.scoringOffPpgRank) / 15.5;
  const defWeakness = (def.scoringDefPpgRank - 16.5) / 15.5;
  const offEff = clamp((off.scoringOffPpg - LEAGUE_AVG_PPG) / 7.5, -1, 1);
  const defEff = clamp((def.scoringDefPpg - LEAGUE_AVG_PPG) / 7.5, -1, 1);
  const score = clamp(0.5 * defWeakness + 0.3 * offStrength + 0.2 * (offEff * 0.5 + defEff * 0.5), -1, 1);
  const { tier, label } = getMatchupTier(score);
  const gap = def.scoringDefPpgRank - off.scoringOffPpgRank;
  return {
    unit: 'scoring',
    label: 'Scoring',
    offenseTeamAbbr: off.abbr,
    defenseTeamAbbr: def.abbr,
    offRank: off.scoringOffPpgRank,
    defRank: def.scoringDefPpgRank,
    rankGap: gap,
    offValueLabel: `${off.scoringOffPpg.toFixed(1)} pts/g`,
    defValueLabel: `${def.scoringDefPpg.toFixed(1)} allowed`,
    offSubLabel: `${(off.rushOffTdPerGame + off.passOffTdPerGame).toFixed(1)} TD/g`,
    defSubLabel: `${(def.rushDefTdPerGame + def.passDefTdPerGame).toFixed(1)} TD allowed/g`,
    offExtraStats: [
      { label: 'Total TDs per game', value: (off.rushOffTdPerGame + off.passOffTdPerGame).toFixed(1) },
      { label: '3rd-down conversion', value: `${off.thirdDownConvPct.toFixed(0)}%` },
    ],
    defExtraStats: [
      { label: 'Total TDs allowed/g', value: (def.rushDefTdPerGame + def.passDefTdPerGame).toFixed(1) },
      { label: '3rd-down allowed', value: `${def.oppThirdDownConvPct.toFixed(0)}%` },
    ],
    dvpBreakdown,
    score,
    tier,
    tierLabel: label,
    summary: `${off.abbr} scoring offense (${formatOrdinalRank(off.scoringOffPpgRank)}) vs. ${def.abbr} scoring defense (${formatOrdinalRank(def.scoringDefPpgRank)})`,
  };
}

export function buildSideMatchupReport(
  off: NflTeamUnitStats,
  def: NflTeamUnitStats,
  dvp?: NflDvpByPos | null
): NflMatchupSideReport {
  const units: NflUnitComparison[] = [
    buildUnitComparison('rush', off, def, dvp),
    buildUnitComparison('pass', off, def, dvp),
    buildUnitComparison('scoring', off, def, dvp),
  ];
  const biggestEdge = [...units].sort((a, b) => b.score - a.score)[0];
  return {
    offenseAbbr: off.abbr,
    offenseName: off.name,
    defenseAbbr: def.abbr,
    defenseName: def.name,
    units,
    biggestEdge,
  };
}

export function buildGameMatchupReport(
  awayStats: NflTeamUnitStats,
  homeStats: NflTeamUnitStats,
  season: number,
  updatedAt = new Date().toISOString(),
  dvp?: NflDvpByPos,
  hasDvp = false
): NflGameMatchupReport {
  return {
    season,
    awayTeam: awayStats.name,
    homeTeam: homeStats.name,
    awayAbbr: awayStats.abbr,
    homeAbbr: homeStats.abbr,
    awayStats,
    homeStats,
    awayOffenseVsHomeDefense: buildSideMatchupReport(awayStats, homeStats, dvp),
    homeOffenseVsAwayDefense: buildSideMatchupReport(homeStats, awayStats, dvp),
    dvp,
    hasDvp,
    updatedAt,
  };
}

/**
 * Determine a modest player-caliber amplifier (1.00 .. 1.25) when an elite player
 * plays inside a favorable or tough matchup, based on recent/season stat averages.
 */
function computePlayerCaliber(
  unit: NflMatchupUnit,
  marketKey: string,
  playerAvg?: number | null
): { multiplier: number; label: string | null } {
  if (playerAvg === null || playerAvg === undefined || !Number.isFinite(playerAvg) || playerAvg <= 0) {
    return { multiplier: 1.0, label: null };
  }
  const mk = (marketKey || '').toLowerCase().replace(/^player_/, '').replace(/_alternate$/, '');

  let eliteThreshold = 0;
  let strongThreshold = 0;
  let unitText = '';

  if (unit === 'rush' || mk === 'rush_yds') {
    eliteThreshold = 85;
    strongThreshold = 62;
    unitText = `${playerAvg.toFixed(0)} rush YPG`;
  } else if (mk === 'pass_yds') {
    eliteThreshold = 265;
    strongThreshold = 230;
    unitText = `${playerAvg.toFixed(0)} pass YPG`;
  } else if (mk === 'pass_tds') {
    eliteThreshold = 2.0;
    strongThreshold = 1.5;
    unitText = `${playerAvg.toFixed(1)} pass TD/G`;
  } else if (mk === 'reception_yds') {
    eliteThreshold = 78;
    strongThreshold = 58;
    unitText = `${playerAvg.toFixed(0)} rec YPG`;
  } else if (mk === 'receptions') {
    eliteThreshold = 6.5;
    strongThreshold = 5.0;
    unitText = `${playerAvg.toFixed(1)} REC/G`;
  } else if (unit === 'scoring' || mk === 'anytime_td') {
    eliteThreshold = 0.85;
    strongThreshold = 0.55;
    unitText = `${playerAvg.toFixed(2)} TD/G`;
  } else {
    return { multiplier: 1.0, label: null };
  }

  if (playerAvg >= eliteThreshold) {
    return { multiplier: 1.22, label: `Elite usage (${unitText})` };
  }
  if (playerAvg >= strongThreshold) {
    return { multiplier: 1.12, label: `Featured role (${unitText})` };
  }
  return { multiplier: 1.0, label: null };
}

/**
 * Evaluate the NFL Offense-vs-Defense matchup edge for one specific prop leg.
 *
 * - Positive `probDelta` boosts EV% on `over` in smash spots (e.g. DET #4 Rush Off vs NYG #24 Rush Def).
 * - Automatically inverts for `under` (tough offense vs lockdown defense boosts Under EV%).
 * - For `anytime_td`, blends scoring unit + rush/pass unit if position hint is RB/QB/WR/TE.
 */
export function summarizeNflPlayerSeason(games: any[]): NflPlayerSeasonSummary | null {
  if (!Array.isArray(games) || games.length === 0) return null;
  let rushYds = 0;
  let rushTds = 0;
  let recYds = 0;
  let recTds = 0;
  let receptions = 0;
  let passYds = 0;
  let passTds = 0;
  let tdGames = 0;

  for (const g of games) {
    const ry = Number(g?.rush_yds || 0) || 0;
    const rt = Number(g?.rush_tds || 0) || 0;
    const cy = Number(g?.reception_yds || 0) || 0;
    const ct = Number(g?.receiving_tds || 0) || 0;
    const rc = Number(g?.receptions || 0) || 0;
    const py = Number(g?.pass_yds || 0) || 0;
    const pt = Number(g?.pass_tds || 0) || 0;
    rushYds += ry;
    rushTds += rt;
    recYds += cy;
    recTds += ct;
    receptions += rc;
    passYds += py;
    passTds += pt;
    if (rt + ct >= 1) tdGames += 1;
  }

  return {
    gamesPlayed: games.length,
    rushYds,
    rushTds,
    recYds,
    recTds,
    receptions,
    passYds,
    passTds,
    tdGames,
    totalTds: rushTds + recTds,
  };
}

export function evaluateNflPropMatchup({
  offStats,
  defStats,
  dvp,
  marketKey,
  side = 'over',
  playerPosition,
  playerAvg,
  playerSeason,
}: {
  offStats?: NflTeamUnitStats | null;
  defStats?: NflTeamUnitStats | null;
  dvp?: NflDvpByPos | null;
  marketKey?: string;
  side?: 'over' | 'under';
  playerPosition?: string;
  playerAvg?: number | null;
  playerSeason?: NflPlayerSeasonSummary | null;
}): NflPropMatchupEdge | null {
  if (!offStats || !defStats) return null;
  const unit = mapNflMarketToUnit(marketKey);
  if (!unit) return null;

  const mk = (marketKey || '').toLowerCase().replace(/^player_/, '').replace(/_alternate$/, '').replace(/_alt$/, '');
  const posBucket = mapNflPositionBucket(playerPosition);
  const dvpRow = posBucket ? getNflDvpRow(dvp, defStats.abbr, posBucket) : null;
  const pos = (playerPosition || '').toUpperCase().trim();
  const isRusher = posBucket === 'RB' || pos === 'FB';
  const isPassCatcher = posBucket === 'WR' || posBucket === 'TE';
  const isAnytimeTd = mk === 'anytime_td' || mk === 'tds_over' || mk === 'first_td';
  const isPassTd = mk === 'pass_tds' || mk === 'passing_tds';
  const isReceptions = mk === 'receptions';
  const isRushYds = mk === 'rush_yds' || mk === 'rushing_yards';
  const isRecYds = mk === 'reception_yds' || mk === 'receiving_yards';
  const isPassYds = mk === 'pass_yds' || mk === 'passing_yards';

  let cmp = buildUnitComparison(unit, offStats, defStats, dvp);
  let defenseStatLabel = `${defStats.abbr} #${cmp.defRank} ${cmp.label.toLowerCase()} D`;
  let playerShareLabel: string | null = null;
  let badgeText: string | null = null;
  let badgeVariant: 'smash' | 'tough' | 'player' | null = null;
  let usedDvp = false;
  let defValue: number | undefined;
  let plainLine: string | undefined;

  const applyDvpMetric = (
    rank: number,
    value: number,
    offRank: number,
    label: string,
    statPhrase: string,
    shortTag: string,
    unitLabelOverride: string
  ) => {
    usedDvp = true;
    defValue = value;
    const score = clamp(0.75 * ((rank - 16.5) / 15.5) + 0.25 * ((16.5 - offRank) / 15.5), -1, 1);
    const { tier, label: tLabel } = getMatchupTier(score);
    const posPlural = posBucket ? mapNflPositionPlural(posBucket) : '';
    cmp = {
      ...cmp,
      label: unitLabelOverride,
      offRank,
      defRank: rank,
      defValueLabel: label,
      score,
      tier,
      tierLabel: tLabel,
      summary: `${offStats.abbr} ${unitLabelOverride.toLowerCase()} (${formatOrdinalRank(offRank)}) vs. ${defStats.abbr} ${posBucket} ${shortTag} defense (${formatOrdinalRank(rank)})`,
    };
    defenseStatLabel = `${defStats.abbr} #${rank} vs ${posBucket} ${shortTag}`;
    plainLine = `${defStats.abbr} allows ${formatNflAllowedRankPhrase(rank)} ${statPhrase} to ${posPlural}`;
  };

  // Match the EXACT defense stat (+ position DvP when available) to the prop type
  if (isAnytimeTd) {
    if (isRusher) {
      const defTdRank = dvpRow ? dvpRow.rushTdsRank : (defStats.rushDefTdRank ?? defStats.scoringDefPpgRank);
      const offTdRank = offStats.rushOffTdRank ?? offStats.scoringOffPpgRank;
      if (dvpRow) {
        applyDvpMetric(
          defTdRank,
          dvpRow.rushTds,
          offTdRank,
          `${dvpRow.rushTds.toFixed(2)} TD/g`,
          'rushing TDs per game',
          'rush TDs',
          'Rush TDs'
        );
      } else {
        const tdScore = clamp(
          0.55 * ((defTdRank - 16.5) / 15.5) + 0.30 * ((16.5 - offTdRank) / 15.5) + 0.15 * ((defStats.rushDefTdPerGame - 0.85) / 0.5),
          -1,
          1
        );
        const { tier, label } = getMatchupTier(tdScore);
        cmp = {
          ...cmp,
          unit: 'scoring',
          label: 'Rush TDs',
          offRank: offTdRank,
          defRank: defTdRank,
          offValueLabel: `${offStats.rushOffTdPerGame.toFixed(1)} TD/g`,
          defValueLabel: `${defStats.rushDefTdPerGame.toFixed(1)} allowed`,
          score: tdScore,
          tier,
          tierLabel: label,
          summary: `${offStats.abbr} rush TDs (${formatOrdinalRank(offTdRank)}) vs. ${defStats.abbr} rush TD defense (${formatOrdinalRank(defTdRank)})`,
        };
        defenseStatLabel = `${defStats.abbr} #${defTdRank} vs rush TDs`;
      }
      if (playerSeason && playerSeason.rushTds > 0 && (offStats.rushOffTds || 0) > 0) {
        const share = Math.round((playerSeason.rushTds / offStats.rushOffTds!) * 100);
        playerShareLabel = `${playerSeason.rushTds} of ${offStats.abbr}'s ${offStats.rushOffTds} rush TDs (${share}%)`;
      }
    } else if (isPassCatcher || posBucket === 'QB') {
      const offTdRank = offStats.passOffTdRank ?? offStats.scoringOffPpgRank;
      if (dvpRow && isPassCatcher) {
        applyDvpMetric(
          dvpRow.recTdsRank,
          dvpRow.recTds,
          offTdRank,
          `${dvpRow.recTds.toFixed(2)} TD/g`,
          'receiving TDs per game',
          'rec TDs',
          'Rec TDs'
        );
      } else if (dvpRow && posBucket === 'QB') {
        applyDvpMetric(
          dvpRow.passTdsRank,
          dvpRow.passTds,
          offTdRank,
          `${dvpRow.passTds.toFixed(2)} TD/g`,
          'passing TDs per game',
          'pass TDs',
          'Pass TDs'
        );
      } else {
        const defTdRank = defStats.passDefTdRank ?? defStats.scoringDefPpgRank;
        const tdScore = clamp(
          0.55 * ((defTdRank - 16.5) / 15.5) + 0.30 * ((16.5 - offTdRank) / 15.5) + 0.15 * ((defStats.passDefTdPerGame - 1.45) / 0.65),
          -1,
          1
        );
        const { tier, label } = getMatchupTier(tdScore);
        cmp = {
          ...cmp,
          unit: 'scoring',
          label: 'Pass TDs',
          offRank: offTdRank,
          defRank: defTdRank,
          offValueLabel: `${offStats.passOffTdPerGame.toFixed(1)} TD/g`,
          defValueLabel: `${defStats.passDefTdPerGame.toFixed(1)} allowed`,
          score: tdScore,
          tier,
          tierLabel: label,
          summary: `${offStats.abbr} pass TDs (${formatOrdinalRank(offTdRank)}) vs. ${defStats.abbr} pass TD defense (${formatOrdinalRank(defTdRank)})`,
        };
        defenseStatLabel = `${defStats.abbr} #${defTdRank} vs pass TDs`;
      }
      if (playerSeason && playerSeason.recTds > 0 && (offStats.passOffTds || 0) > 0 && isPassCatcher) {
        const share = Math.round((playerSeason.recTds / offStats.passOffTds!) * 100);
        playerShareLabel = `${playerSeason.recTds} of ${offStats.abbr}'s ${offStats.passOffTds} rec TDs (${share}%)`;
      }
    } else {
      defenseStatLabel = `${defStats.abbr} #${defStats.scoringDefPpgRank} scoring D`;
    }

    // Personable TD badge: lead with the player's actual TD season when standout; otherwise flag true TD defense outlier
    if (side === 'over' && playerSeason && playerSeason.gamesPlayed >= 5) {
      const rate = playerSeason.tdGames / playerSeason.gamesPlayed;
      if (playerSeason.totalTds >= 8 || (playerSeason.totalTds >= 6 && rate >= 0.6)) {
        badgeText = `${playerSeason.totalTds} TDs · ${playerSeason.tdGames}/${playerSeason.gamesPlayed} games`;
        badgeVariant = 'player';
      }
    }
    if (!badgeText && side === 'over') {
      if (cmp.defRank >= 24) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (cmp.defRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    }
  } else if (isPassTd) {
    const offTdRank = offStats.passOffTdRank ?? offStats.passOffYpgRank;
    if (dvpRow && posBucket === 'QB') {
      applyDvpMetric(
        dvpRow.passTdsRank,
        dvpRow.passTds,
        offTdRank,
        `${dvpRow.passTds.toFixed(2)} TD/g`,
        'passing TDs per game',
        'pass TDs',
        'Pass TDs'
      );
    } else {
      const defTdRank = defStats.passDefTdRank ?? defStats.passDefYpgRank;
      const tdScore = clamp(
        0.55 * ((defTdRank - 16.5) / 15.5) + 0.30 * ((16.5 - offTdRank) / 15.5) + 0.15 * ((defStats.passDefTdPerGame - 1.45) / 0.65),
        -1,
        1
      );
      const { tier, label } = getMatchupTier(tdScore);
      cmp = {
        ...cmp,
        unit: 'pass',
        label: 'Pass TDs',
        offRank: offTdRank,
        defRank: defTdRank,
        offValueLabel: `${offStats.passOffTdPerGame.toFixed(1)} TD/g`,
        defValueLabel: `${defStats.passDefTdPerGame.toFixed(1)} allowed`,
        score: tdScore,
        tier,
        tierLabel: label,
        summary: `${offStats.abbr} pass TDs (${formatOrdinalRank(offTdRank)}) vs. ${defStats.abbr} pass TD defense (${formatOrdinalRank(defTdRank)})`,
      };
      defenseStatLabel = `${defStats.abbr} #${defTdRank} vs pass TDs`;
    }
    if (side === 'over') {
      if (cmp.defRank >= 24) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (cmp.defRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    }
  } else if (isRushYds) {
    if (dvpRow && (posBucket === 'RB' || posBucket === 'QB')) {
      applyDvpMetric(
        dvpRow.rushYdsRank,
        dvpRow.rushYds,
        offStats.rushOffYpgRank,
        `${dvpRow.rushYds.toFixed(1)} allowed`,
        'rushing yards per game',
        'rush yds',
        'Rushing'
      );
    } else {
      defenseStatLabel = `${defStats.abbr} #${defStats.rushDefYpgRank} rush D`;
    }
    const rushAvg =
      playerSeason && playerSeason.gamesPlayed > 0
        ? playerSeason.rushYds / playerSeason.gamesPlayed
        : playerAvg ?? null;
    if (side === 'over') {
      if (cmp.defRank >= 24) {
        badgeText =
          rushAvg !== null && rushAvg >= 60
            ? `${Math.round(rushAvg)} yds/g · ${defenseStatLabel}`
            : defenseStatLabel;
        badgeVariant = 'smash';
      } else if (cmp.defRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    } else if (side === 'under') {
      if (cmp.defRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (cmp.defRank >= 26) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    }
  } else if (isReceptions) {
    if (dvpRow && (posBucket === 'WR' || posBucket === 'TE' || posBucket === 'RB')) {
      applyDvpMetric(
        dvpRow.receptionsRank,
        dvpRow.receptions,
        offStats.passOffYpgRank,
        `${dvpRow.receptions.toFixed(1)} rec/g`,
        'catches per game',
        'rec',
        'Receiving'
      );
    } else {
      const recRank = defStats.recDefPerGameRank ?? defStats.recDefYpgRank;
      defenseStatLabel = `${defStats.abbr} #${recRank} vs catches`;
    }
    if (side === 'over') {
      if (cmp.defRank >= 24) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (cmp.defRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    } else if (side === 'under') {
      if (cmp.defRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (cmp.defRank >= 26) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    }
  } else if (isRecYds) {
    if (dvpRow && (posBucket === 'WR' || posBucket === 'TE' || posBucket === 'RB')) {
      applyDvpMetric(
        dvpRow.recYdsRank,
        dvpRow.recYds,
        offStats.passOffYpgRank,
        `${dvpRow.recYds.toFixed(1)} allowed`,
        'receiving yards per game',
        'rec yds',
        'Receiving'
      );
    } else {
      const passDefRank = defStats.passDefYpgRank;
      cmp = {
        ...cmp,
        defRank: passDefRank,
        defValueLabel: `${defStats.passDefYpg.toFixed(1)} allowed`,
      };
      defenseStatLabel = `${defStats.abbr} #${passDefRank} pass D`;
    }
    if (side === 'over') {
      if (cmp.defRank >= 24) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (cmp.defRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    } else if (side === 'under') {
      if (cmp.defRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (cmp.defRank >= 26) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    }
  } else if (isPassYds) {
    if (dvpRow && posBucket === 'QB') {
      applyDvpMetric(
        dvpRow.passYdsRank,
        dvpRow.passYds,
        offStats.passOffYpgRank,
        `${dvpRow.passYds.toFixed(1)} allowed`,
        'passing yards per game',
        'pass yds',
        'Passing'
      );
    } else {
      const passDefRank = defStats.passDefYpgRank;
      cmp = {
        ...cmp,
        defRank: passDefRank,
        defValueLabel: `${defStats.passDefYpg.toFixed(1)} allowed`,
      };
      defenseStatLabel = `${defStats.abbr} #${passDefRank} pass D`;
    }
    if (side === 'over') {
      if (cmp.defRank >= 24) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (cmp.defRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    } else if (side === 'under') {
      if (cmp.defRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (cmp.defRank >= 26) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    }
  } else {
    // fallback: align defRank with passDefYpgRank
    const passDefRank = defStats.passDefYpgRank;
    cmp = {
      ...cmp,
      defRank: passDefRank,
      defValueLabel: `${defStats.passDefYpg.toFixed(1)} allowed`,
    };
    defenseStatLabel = `${defStats.abbr} #${passDefRank} pass D`;
    if (side === 'over') {
      if (passDefRank >= 24) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (passDefRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    } else if (side === 'under') {
      if (passDefRank <= 6) {
        badgeText = defenseStatLabel;
        badgeVariant = 'smash';
      } else if (passDefRank >= 26) {
        badgeText = defenseStatLabel;
        badgeVariant = 'tough';
      }
    }
  }

  const caliber = computePlayerCaliber(unit, marketKey || '', playerAvg);
  // Only amplify favorable/tough matchups with elite player caliber (never flip sign)
  const amplifiedRaw = clamp(
    cmp.score > 0 ? cmp.score * caliber.multiplier : cmp.score * (caliber.multiplier > 1 ? 0.92 : 1),
    -1,
    1
  );

  // Orient score & probability delta to the selected side ('over' vs 'under')
  const sideScore = side === 'under' ? -amplifiedRaw : amplifiedRaw;
  const probDelta = clamp(sideScore * NFL_MAX_PROB_DELTA, -NFL_MAX_PROB_DELTA, NFL_MAX_PROB_DELTA);
  const { tier, label } = getMatchupTier(sideScore);

  const deltaPct = (probDelta * 100).toFixed(1);
  const sign = probDelta >= 0 ? '+' : '';
  const headline = `${offStats.abbr} ${formatOrdinalRank(cmp.offRank)} vs ${defStats.abbr} ${formatOrdinalRank(cmp.defRank)} ${cmp.label}`;
  const caliberNote = caliber.label && side === 'over' && cmp.score > 0 ? ` · ${caliber.label}` : '';
  const detail = `${cmp.summary}${caliberNote}. ${sign}${deltaPct}% matchup probability shift.`;

  return {
    unit: cmp.unit,
    unitLabel: cmp.label,
    offenseAbbr: offStats.abbr,
    defenseAbbr: defStats.abbr,
    offRank: cmp.offRank,
    defRank: cmp.defRank,
    offValueLabel: cmp.offValueLabel,
    defValueLabel: cmp.defValueLabel,
    offSubLabel: cmp.offSubLabel,
    defSubLabel: cmp.defSubLabel,
    side,
    rawScore: cmp.score,
    score: sideScore,
    playerCaliberMultiplier: caliber.multiplier,
    playerCaliberLabel: caliber.label,
    probDelta,
    tier,
    tierLabel: label,
    headline,
    detail,
    badgeText,
    badgeVariant,
    defenseStatLabel,
    playerShareLabel,
    position: posBucket,
    usedDvp,
    defValue,
    plainLine,
  };
}

export function normalizeNflTeamKey(name?: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function findTeamStats(
  statsMap: Record<string, NflTeamUnitStats> | Map<string, NflTeamUnitStats> | undefined,
  teamNameOrAbbr?: string
): NflTeamUnitStats | null {
  if (!statsMap || !teamNameOrAbbr) return null;
  const entries: Array<[string, NflTeamUnitStats]> =
    statsMap instanceof Map ? Array.from(statsMap.entries()) : Object.entries(statsMap);
  if (entries.length === 0) return null;

  const upper = teamNameOrAbbr.trim().toUpperCase();
  const norm = normalizeNflTeamKey(teamNameOrAbbr);

  // Direct key lookup (ABBR or normalized name)
  if (statsMap instanceof Map) {
    if (statsMap.has(upper)) return statsMap.get(upper)!;
    if (statsMap.has(norm)) return statsMap.get(norm)!;
  } else {
    if (statsMap[upper]) return statsMap[upper];
    if (statsMap[norm]) return statsMap[norm];
  }

  for (const [, stat] of entries) {
    if (stat.abbr.toUpperCase() === upper) return stat;
    const sNorm = normalizeNflTeamKey(stat.name);
    if (sNorm === norm || (norm.length >= 4 && (sNorm.includes(norm) || norm.includes(sNorm)))) {
      return stat;
    }
  }
  return null;
}

export { LEAGUE_AVG_PPG, LEAGUE_AVG_TD_PG };
