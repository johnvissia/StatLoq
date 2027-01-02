import { americanToDecimal } from '@/context/OddsFormatContext';
import {
  isOneSidedMarket,
  normalizeMarketKey,
  normalizePlayerName,
  getMarketMeta,
  selectCleanAltMilestones,
  type ActivePropSport,
} from '@/lib/prop-utils';
import { didStatHit, getTrendStatValue, type GameTile, type LoadedProp, type PlayerMeta } from '@/lib/prop-shared';
import {
  EV_THRESHOLD_FAIR_FLOOR,
  EV_THRESHOLD_GOOD,
  evaluatePropValue,
  type ValueTier,
  type ValueTierLabel,
} from '@/lib/propValue';
import {
  evaluateNflPropMatchup,
  findTeamStats,
  normalizeNflTeamKey,
  summarizeNflPlayerSeason,
  type NflDvpByPos,
  type NflPropMatchupEdge,
  type NflTeamUnitStats,
} from '@/lib/nfl-matchup';
import {
  canonicalNbaAbbr,
  evaluateNbaPropMatchup,
  findNbaTeamStats,
  normalizeNbaTeamKey,
  type NbaDvpByPos,
  type NbaPropMatchupEdge,
  type NbaTeamStats,
} from '@/lib/nba-matchup';

export type HitRateFilter = '5/5' | '4/5+' | '8/10+' | '9/10+' | 'custom';
export interface CustomHitRate {
  minHits: number;
  windowGames: number;
}
export type MarketFilter = 'all' | 'alt_yards' | 'anytime_td' | 'receptions' | 'shots_goals';
export type PropTypeFilter = 'all' | 'main' | 'alt';
export type CandidateSortMode = 'ev' | 'hit_rate' | 'odds_desc' | 'odds_asc';

export const CANDIDATE_SORT_OPTIONS: Array<{ value: CandidateSortMode; label: string }> = [
  { value: 'ev', label: 'EV%' },
  { value: 'hit_rate', label: 'Hit Rate' },
  { value: 'odds_desc', label: 'Odds+' },
  { value: 'odds_asc', label: 'Safest' },
];

export const PROP_TYPE_OPTIONS: Array<{ value: PropTypeFilter; label: string }> = [
  { value: 'all', label: 'Both' },
  { value: 'main', label: 'O/U' },
  { value: 'alt', label: 'Alt' },
];

// Exclude extreme heavy-juice filler legs (worse than -600) that add negligible payout
export const MIN_PARLAY_DECIMAL = americanToDecimal(-600); // ~1.1667

export const TARGET_MULTIPLIER_PRESETS = [2, 3, 5, 10] as const;
export const LEG_COUNT_OPTIONS = [2, 3, 4, 5, 6] as const;
export const HIT_RATE_OPTIONS: Array<{ value: HitRateFilter; label: string }> = [
  { value: '5/5', label: '5/5' },
  { value: '4/5+', label: '4/5' },
  { value: '8/10+', label: '8/10' },
  { value: '9/10+', label: '9/10' },
  { value: 'custom', label: 'Custom' },
];
export const MARKET_FILTER_OPTIONS: Array<{ value: MarketFilter; label: string }> = [
  { value: 'all', label: 'All Stats' },
  { value: 'alt_yards', label: 'Alt Yards' },
  { value: 'anytime_td', label: 'Anytime TD' },
  { value: 'receptions', label: 'Receptions' },
  { value: 'shots_goals', label: 'Shots/Goals' },
];

export const TOLERANCE_RATIO = 0.15; // ±15% target multiplier window

export interface ParlayCandidate {
  id: string;
  gameId: string;
  sport: ActivePropSport;
  matchup: string;
  homeTeam: string;
  awayTeam: string;
  commenceTime: string;
  playerId: string;
  playerName: string;
  playerKey: string;
  marketKey: string;
  marketLabel: string;
  displayProp: string; // e.g. "Anytime TD" or "200+ Pass Yds" or "Over 22.5 Pts"
  pickString: string; // compatible with /player-props betslip format
  marketId: string; // compatible with BetSlipContext marketId
  line: number;
  side: 'over' | 'under';
  odds: number; // American odds
  decimalOdds: number;
  isAlt: boolean;
  l5Hits: number;
  l5Total: number;
  l10Hits: number;
  l10Total: number;
  hitRateScore: number; // 0..1 weighted for tie-breaking
  impliedProb: number; // 0..1 sportsbook implied probability
  baseTrueProb: number; // 0..1 before NFL matchup adjustment
  trueProb: number; // 0..1 smoothed/model estimated probability
  baseEvPercent: number; // EV% before NFL matchup adjustment
  evPercent: number; // ((trueProb * decimalOdds) - 1) * 100
  edgePercent: number; // (trueProb - impliedProb) * 100
  matchupProbDelta: number; // signed NFL/NBA matchup probability shift
  nflMatchupEdge?: NflPropMatchupEdge | null;
  nbaMatchupEdge?: NbaPropMatchupEdge | null;
  valueTier: ValueTier;
  valueLabel: ValueTierLabel;
  usedDistributionCheck: boolean;
  meta?: PlayerMeta;
  games: any[];
}

export interface ParlayFallbackAction {
  type: 'relax_hit_rate' | 'adjust_legs' | 'allow_same_player';
  label: string;
  nextHitRate?: HitRateFilter;
  nextLegCount?: number;
  projectedMultiplier?: number;
}

export interface ParlayMatchResult {
  legs: ParlayCandidate[];
  combinedDecimal: number;
  combinedAmerican: number;
  withinTolerance: boolean;
  relativeError: number; // |combined - target| / target
  fallbackReason: string | null;
  fallbackActions: ParlayFallbackAction[];
  candidateCount: number;
  distinctGameCount: number;
  singleGameMode: boolean;
  autoRelaxedSameGame: boolean;
  evMode: 'positive_ev' | 'exclude_poor' | 'all';
  evRelaxedNote: string | null;
}

export function decimalToAmerican(decimalOdd: number): number {
  if (!Number.isFinite(decimalOdd) || decimalOdd <= 1.0001) return -10000;
  if (decimalOdd >= 2.0) return Math.round((decimalOdd - 1) * 100);
  return Math.round(-100 / (decimalOdd - 1));
}

export function normalizeBaseMarketKey(raw: string): string {
  const k = normalizeMarketKey(raw).replace(/_alternate$/, '');
  if (k === 'tds_over') return 'anytime_td';
  return k;
}

export function matchesMarketFilter(marketKey: string, side: 'over' | 'under', filter: MarketFilter): boolean {
  if (filter === 'all') return true;
  const mk = normalizeBaseMarketKey(marketKey);
  if (filter === 'alt_yards') {
    return (mk === 'pass_yds' || mk === 'rush_yds' || mk === 'reception_yds') && side === 'over';
  }
  if (filter === 'anytime_td') {
    return mk === 'anytime_td' && side === 'over';
  }
  if (filter === 'receptions') {
    return mk === 'receptions';
  }
  if (filter === 'shots_goals') {
    return mk === 'shots' || mk === 'shots_on_target' || mk === 'goal_scorer_anytime';
  }
  return true;
}

export function getCustomHitStats(
  candidate: Pick<ParlayCandidate, 'games' | 'marketKey' | 'line' | 'side' | 'isAlt'>,
  windowGames: number
): { hits: number; total: number } {
  const safeWindow = Math.max(1, Math.min(30, Math.floor(windowGames || 10)));
  const slice = (candidate.games || []).slice(-safeWindow);
  const hits = slice.filter(g =>
    didStatHit(getTrendStatValue(g, candidate.marketKey), candidate.line, candidate.side, candidate.isAlt)
  ).length;
  return { hits, total: slice.length };
}

export function meetsHitRateFilter(
  candidate: Pick<ParlayCandidate, 'l5Hits' | 'l5Total' | 'l10Hits' | 'l10Total' | 'games' | 'marketKey' | 'line' | 'side' | 'isAlt'>,
  filter: HitRateFilter,
  customHitRate?: CustomHitRate
): boolean {
  if (filter === '5/5') {
    return candidate.l5Total >= 5 && candidate.l5Hits === 5;
  }
  if (filter === '4/5+') {
    return candidate.l5Total >= 5 && candidate.l5Hits >= 4;
  }
  if (filter === '8/10+') {
    return candidate.l10Total >= 10 && candidate.l10Hits >= 8;
  }
  if (filter === '9/10+') {
    return candidate.l10Total >= 10 && candidate.l10Hits >= 9;
  }
  if (filter === 'custom') {
    const windowGames = Math.max(1, Math.min(30, Math.floor(customHitRate?.windowGames || 10)));
    const minHits = Math.max(0, Math.min(windowGames, Math.floor(customHitRate?.minHits || 7)));
    const { hits, total } = getCustomHitStats(candidate, windowGames);
    return total >= Math.min(windowGames, minHits) && total >= windowGames && hits >= minHits;
  }
  return false;
}

export function formatShortMarketName(marketKey: string): string {
  const mk = normalizeBaseMarketKey(marketKey);
  switch (mk) {
    case 'pass_yds': return 'Pass Yds';
    case 'rush_yds': return 'Rush Yds';
    case 'reception_yds': return 'Rec Yds';
    case 'receptions': return 'Receptions';
    case 'pass_tds': return 'Pass TDs';
    case 'anytime_td': return 'Anytime TD';
    case 'goal_scorer_anytime': return 'Anytime Goal';
    case 'shots_on_target': return 'Shots on Target';
    case 'shots': return 'Shots';
    case 'points': return 'Pts';
    case 'rebounds': return 'Reb';
    case 'assists': return 'Ast';
    case 'threes': return '3PT';
    case 'points_rebounds_assists': return 'PRA';
    default: return getMarketMeta(mk).label;
  }
}

export function formatDisplayProp(
  marketKey: string,
  line: number,
  side: 'over' | 'under',
  isAlt: boolean,
  milestoneLabel?: string
): string {
  const mk = normalizeBaseMarketKey(marketKey);
  if (mk === 'anytime_td') {
    if (milestoneLabel && milestoneLabel !== '1+ TD') return `${milestoneLabel}`;
    const n = Math.ceil(line);
    return n <= 1 ? 'Anytime TD' : `${n}+ TDs`;
  }
  if (mk === 'goal_scorer_anytime') return 'Anytime Goal';

  const short = formatShortMarketName(mk);
  if (isAlt) {
    const label = milestoneLabel || `${Number.isInteger(line) ? line : Math.ceil(line)}+`;
    return `${label} ${short}`;
  }
  const prefix = side === 'under' ? 'Under' : 'Over';
  return `${prefix} ${line} ${short}`;
}

/**
 * Expand raw loaded props into clean, deduplicated candidate legs with L5/L10 hit rates attached.
 */
export function buildCandidatePool({
  rawPropsByGame,
  gamesById,
  rosterMap,
  gamelogMap,
  nflTeamStatsByKey,
  nflDvp,
  nbaTeamBundle,
}: {
  rawPropsByGame: Map<string, LoadedProp[]>;
  gamesById: Map<string, GameTile>;
  rosterMap: Record<string, PlayerMeta>;
  gamelogMap: Map<string, any[]>;
  nflTeamStatsByKey?: Record<string, NflTeamUnitStats> | null;
  nflDvp?: NflDvpByPos | null;
  nbaTeamBundle?: { byKey: Record<string, NbaTeamStats>; dvp: NbaDvpByPos } | null;
}): ParlayCandidate[] {
  const candidates: ParlayCandidate[] = [];
  const seenIds = new Set<string>();

  for (const [gameId, props] of rawPropsByGame.entries()) {
    const game = gamesById.get(gameId);
    if (!game) continue;
    const matchup = `${game.awayTeam} @ ${game.homeTeam}`;

    // Group by canonical player (prefer ESPN athleteId to merge aliases like "Cam" / "Cameron Skattebo") + base market
    const byMarketPlayer = new Map<
      string,
      { marketKey: string; playerId: string; playerName: string; canonicalKey: string; rawNameKey: string; lines: LoadedProp[] }
    >();
    for (const p of props) {
      const marketKey = normalizeBaseMarketKey(p.market || p.marketKey || '');
      const rawNameKey = normalizePlayerName(p.playerName);
      const pMeta = rosterMap[`${game.sport}:${rawNameKey}`] || rosterMap[rawNameKey];
      const canonicalKey = pMeta?.athleteId ? `id:${pMeta.athleteId}` : rawNameKey;
      const groupKey = `${marketKey}::${canonicalKey}`;
      if (!byMarketPlayer.has(groupKey)) {
        byMarketPlayer.set(groupKey, {
          marketKey,
          playerId: pMeta?.athleteId || p.playerId || p.playerName.replace(/\s+/g, '_'),
          playerName: p.playerName,
          canonicalKey,
          rawNameKey,
          lines: [],
        });
      }
      const rawKey = (p.marketKey || '').toLowerCase();
      const isAlt = Boolean(p.isAlt) || rawKey.endsWith('_alternate') || rawKey === 'player_tds_over';
      const entry = byMarketPlayer.get(groupKey)!;
      // Deduplicate identical (line, isAlt) entries across player-name aliases, keeping the best overOdds
      const existingIdx = entry.lines.findIndex(l => l.line === p.line && Boolean(l.isAlt) === isAlt);
      if (existingIdx !== -1) {
        const existing = entry.lines[existingIdx];
        if ((p.overOdds ?? -Infinity) > (existing.overOdds ?? -Infinity)) {
          entry.lines[existingIdx] = { ...p, market: marketKey, isAlt };
        }
      } else {
        entry.lines.push({ ...p, market: marketKey, isAlt });
      }
    }

    for (const group of byMarketPlayer.values()) {
      const { marketKey, playerId, playerName, canonicalKey, rawNameKey, lines } = group;
      const playerKey = canonicalKey;
      const meta = rosterMap[`${game.sport}:${rawNameKey}`] || rosterMap[rawNameKey];
      const logKey = `${game.sport}:${meta?.athleteId || rawNameKey}`;
      const games = gamelogMap.get(logKey) || gamelogMap.get(`${game.sport}:${rawNameKey}`) || [];
      if (games.length === 0) continue;

      const l5Games = games.slice(-5);
      const l10Games = games.slice(-10);
      const l10StatValues = l10Games.map(g => getTrendStatValue(g, marketKey));
      const marketMeta = getMarketMeta(marketKey);
      const isOneSided = isOneSidedMarket(marketKey);

      const mainCandidates = lines.filter(l => !l.isAlt);
      const altCandidates = lines.filter(l => l.isAlt);
      const resolvedMainLine =
        !isOneSided
          ? (
              mainCandidates.find(m => m.underOdds !== null && m.underOdds !== undefined) ||
              mainCandidates[0]
            )?.line ?? null
          : null;

      const pushCandidate = (
        line: number,
        side: 'over' | 'under',
        odds: number,
        isAlt: boolean,
        pickString: string,
        milestoneLabel?: string
      ) => {
        if (!Number.isFinite(odds) || odds === 0) return;
        const decimalOdds = americanToDecimal(odds);
        if (!Number.isFinite(decimalOdds) || decimalOdds <= 1.02) return;

        const id = `${gameId}_${playerKey}_${marketKey}_${line}_${side}_${isAlt ? 'alt' : 'main'}`;
        if (seenIds.has(id)) return;
        seenIds.add(id);

        const l5Hits = l5Games.filter(g => didStatHit(getTrendStatValue(g, marketKey), line, side, isAlt)).length;
        const l10Hits = l10Games.filter(g => didStatHit(getTrendStatValue(g, marketKey), line, side, isAlt)).length;
        const l5Total = l5Games.length;
        const l10Total = l10Games.length;
        const hitRateScore =
          (l5Total > 0 ? l5Hits / l5Total : 0) * 0.55 + (l10Total > 0 ? l10Hits / l10Total : 0) * 0.45;

        // Pro-only NFL Offense vs. Defense matchup adjustment (only populated when `nflTeamStatsByKey` is provided)
        let nflMatchupEdge: NflPropMatchupEdge | null = null;
        if (game.sport === 'NFL' && nflTeamStatsByKey && Object.keys(nflTeamStatsByKey).length > 0) {
          const homeStats = findTeamStats(nflTeamStatsByKey, game.homeTeam);
          const awayStats = findTeamStats(nflTeamStatsByKey, game.awayTeam);
          if (homeStats && awayStats) {
            const pTeamAbbr = (meta?.teamAbbr || '').toUpperCase();
            const pTeamNorm = normalizeNflTeamKey(meta?.teamName);
            const isAway =
              (pTeamAbbr && pTeamAbbr === awayStats.abbr) ||
              (pTeamNorm && pTeamNorm === normalizeNflTeamKey(awayStats.name));
            const isHome =
              (pTeamAbbr && pTeamAbbr === homeStats.abbr) ||
              (pTeamNorm && pTeamNorm === normalizeNflTeamKey(homeStats.name));
            const offStats = isAway ? awayStats : isHome ? homeStats : null;
            const defStats = isAway ? homeStats : isHome ? awayStats : null;
            if (offStats && defStats) {
              const avgWindow = l10StatValues.length >= 3 ? l10StatValues : games.map(g => getTrendStatValue(g, marketKey));
              const playerAvg =
                avgWindow.length > 0 ? avgWindow.reduce((a, b) => a + b, 0) / avgWindow.length : null;
              const playerSeason = summarizeNflPlayerSeason(games);
              nflMatchupEdge = evaluateNflPropMatchup({
                offStats,
                defStats,
                dvp: nflDvp,
                marketKey,
                side,
                playerPosition: meta?.position,
                playerAvg,
                playerSeason,
              });
            }
          }
        }

        // Pro-only NBA Defense-vs-Position (DvP) + 3PT/Reb/Ast matchup adjustment
        let nbaMatchupEdge: NbaPropMatchupEdge | null = null;
        if (game.sport === 'NBA' && nbaTeamBundle && Object.keys(nbaTeamBundle.byKey).length > 0) {
          const homeStats = findNbaTeamStats(nbaTeamBundle.byKey, game.homeTeam);
          const awayStats = findNbaTeamStats(nbaTeamBundle.byKey, game.awayTeam);
          if (homeStats && awayStats) {
            const pAbbr = canonicalNbaAbbr(meta?.teamAbbr);
            const pNorm = normalizeNbaTeamKey(meta?.teamName);
            const isAway =
              (pAbbr && pAbbr === awayStats.abbr) ||
              (pNorm && pNorm === normalizeNbaTeamKey(awayStats.name));
            const isHome =
              (pAbbr && pAbbr === homeStats.abbr) ||
              (pNorm && pNorm === normalizeNbaTeamKey(homeStats.name));
            if (isAway || isHome) {
              nbaMatchupEdge = evaluateNbaPropMatchup({
                offStats: isAway ? awayStats : homeStats,
                defStats: isAway ? homeStats : awayStats,
                dvp: nbaTeamBundle.dvp,
                marketKey,
                side,
                playerPosition: meta?.position,
              });
            }
          }
        }

        const value = evaluatePropValue({
          odds,
          marketKey,
          line,
          side,
          isAlt,
          l5Hits,
          l5Total,
          l10Hits,
          l10Total,
          mainLine: resolvedMainLine,
          statValues: l10StatValues,
          matchupProbDelta: nflMatchupEdge?.probDelta ?? nbaMatchupEdge?.probDelta ?? 0,
        });

        if (nflMatchupEdge) {
          nflMatchupEdge = {
            ...nflMatchupEdge,
            baseEvPercent: value.baseEvPercent,
            adjustedEvPercent: value.evPercent,
          };
        }
        if (nbaMatchupEdge) {
          nbaMatchupEdge = {
            ...nbaMatchupEdge,
            baseEvPercent: value.baseEvPercent,
            adjustedEvPercent: value.evPercent,
          };
        }

        candidates.push({
          id,
          gameId,
          sport: game.sport,
          matchup,
          homeTeam: game.homeTeam,
          awayTeam: game.awayTeam,
          commenceTime: game.commenceTime,
          playerId,
          playerName,
          playerKey,
          marketKey,
          marketLabel: marketMeta.label,
          displayProp: formatDisplayProp(marketKey, line, side, isAlt, milestoneLabel),
          pickString,
          marketId: `${gameId}_${playerId}_${marketKey}_${line}`,
          line,
          side,
          odds,
          decimalOdds,
          isAlt,
          l5Hits,
          l5Total,
          l10Hits,
          l10Total,
          hitRateScore,
          impliedProb: value.impliedProb,
          baseTrueProb: value.baseTrueProb,
          trueProb: value.trueProb,
          baseEvPercent: value.baseEvPercent,
          evPercent: value.evPercent,
          edgePercent: value.edgePercent,
          matchupProbDelta: value.matchupProbDelta,
          nflMatchupEdge,
          nbaMatchupEdge,
          valueTier: value.tier,
          valueLabel: value.label,
          usedDistributionCheck: value.usedDistributionCheck,
          meta,
          games,
        });
      };

      if (isOneSided) {
        const combined = [...mainCandidates, ...altCandidates];
        if (marketKey === 'anytime_td') {
          const steps = selectCleanAltMilestones(combined, 'anytime_td');
          for (const { item, label, milestoneValue } of steps) {
            pushCandidate(
              item.line,
              'over',
              item.overOdds,
              milestoneValue > 1,
              milestoneValue === 1 ? 'Anytime (Yes)' : `${milestoneValue}+ TDs`,
              label
            );
          }
        } else {
          const main = combined.sort((a, b) => a.line - b.line)[0];
          if (main) {
            pushCandidate(main.line, 'over', main.overOdds, false, 'Anytime (Yes)', 'Goal');
          }
        }
      } else {
        const main =
          mainCandidates.find(m => m.underOdds !== null && m.underOdds !== undefined) || mainCandidates[0];
        if (main) {
          pushCandidate(main.line, 'over', main.overOdds, false, `Over ${main.line}`);
          if (main.underOdds !== null && main.underOdds !== undefined) {
            pushCandidate(main.line, 'under', main.underOdds, false, `Under ${main.line}`);
          }
        }
        if (altCandidates.length > 0) {
          // Keep ALL real alternate milestone lines (do NOT discard 18+, 8+, 3+/5+/7+/9+ Reb, 5+/7+ Ast, etc.)
          // Deduplicate by milestone integer so half-point alternates (e.g. 17.5) and integer milestones (18+)
          // map to one clean row, preferring the best payout odds.
          const bestByMilestone = new Map<string, LoadedProp>();
          for (const item of altCandidates) {
            const isCountOrYards =
              marketKey === 'points' ||
              marketKey === 'rebounds' ||
              marketKey === 'assists' ||
              marketKey === 'threes' ||
              marketKey === 'pass_yds' ||
              marketKey === 'rush_yds' ||
              marketKey === 'reception_yds' ||
              marketKey === 'receptions' ||
              marketKey === 'shots' ||
              marketKey === 'shots_on_target';
            const displayNum = isCountOrYards
              ? Number.isInteger(item.line)
                ? item.line
                : Math.floor(item.line) + 1
              : item.line;
            const key = String(displayNum);
            const prev = bestByMilestone.get(key);
            if (!prev || americanToDecimal(item.overOdds) > americanToDecimal(prev.overOdds)) {
              bestByMilestone.set(key, item);
            }
          }
          const sortedAlts = Array.from(bestByMilestone.entries())
            .sort((a, b) => Number(a[0]) - Number(b[0]));
          for (const [displayKey, item] of sortedAlts) {
            const label = `${displayKey}+`;
            pushCandidate(
              item.line,
              'over',
              item.overOdds,
              true,
              label,
              label
            );
          }
        }
      }
    }
  }

  return candidates;
}

function matchesTeamFilter(candidate: ParlayCandidate, selectedTeam?: string | null): boolean {
  if (!selectedTeam || selectedTeam === 'all') return true;
  const target = selectedTeam.trim().toUpperCase();
  const cAbbr = (candidate.meta?.teamAbbr || '').trim().toUpperCase();
  if (cAbbr && cAbbr === target) return true;
  const cName = (candidate.meta?.teamName || '').trim().toUpperCase();
  if (cName && cName === target) return true;
  return false;
}

function getCandidatePoolForFilters(
  candidates: ParlayCandidate[],
  hitRateFilter: HitRateFilter,
  selectedGames: string[],
  selectedMarket: MarketFilter,
  propTypeFilter: PropTypeFilter = 'all',
  minEvPercent?: number,
  selectedTeam?: string | null,
  customHitRate?: CustomHitRate,
  selectedSport?: ActivePropSport | null,
  selectedStats?: string[],
  includeUnders = false
): ParlayCandidate[] {
  const gameSet = selectedGames.length > 0 ? new Set(selectedGames) : null;
  const activeTeam = selectedGames.length === 1 ? selectedTeam : null;
  const statsSet = selectedStats && selectedStats.length > 0 ? new Set(selectedStats) : null;
  return candidates.filter(c => {
    if (!includeUnders && c.side === 'under') return false;
    if (gameSet && !gameSet.has(c.gameId)) return false;
    if (selectedSport && c.sport !== selectedSport) return false;
    if (statsSet && !statsSet.has(normalizeBaseMarketKey(c.marketKey))) return false;
    if (!matchesTeamFilter(c, activeTeam)) return false;
    if (propTypeFilter === 'main' && c.isAlt) return false;
    if (propTypeFilter === 'alt' && !c.isAlt) return false;
    // Skip extreme heavy-juice filler legs worse than -600
    if (c.decimalOdds < MIN_PARLAY_DECIMAL) return false;
    if (minEvPercent !== undefined && c.evPercent < minEvPercent) return false;
    if (!matchesMarketFilter(c.marketKey, c.side, selectedMarket)) return false;
    if (!meetsHitRateFilter(c, hitRateFilter, customHitRate)) return false;
    return true;
  });
}

function getEvScoreNorm(evPercent: number): number {
  return Math.max(-0.2, Math.min(0.4, evPercent / 100));
}

function getLegEvLog(evPercent: number): number {
  return Math.log(Math.max(0.05, 1 + evPercent / 100));
}

function getCombinedEvLog(legs: ParlayCandidate[]): number {
  let sum = 0;
  for (const l of legs) sum += getLegEvLog(l.evPercent);
  return sum;
}

function isCompatibleLeg(
  candidate: ParlayCandidate,
  chosen: ParlayCandidate[],
  singleGameMode: boolean,
  requireUniquePlayers = true
): boolean {
  for (const existing of chosen) {
    if (existing.id === candidate.id) return false;
    if (existing.marketId === candidate.marketId) return false;
    // Strict dedup: never pair two lines for the same player + same stat category
    // (e.g. Shai 25+ Pts with Shai O 31.5 Pts or Shai 30+ Pts)
    if (existing.playerKey === candidate.playerKey && existing.marketKey === candidate.marketKey) return false;
    if (!singleGameMode && existing.gameId === candidate.gameId) return false;
    // Optional: avoid putting the same player twice in one parlay when Unique Players is on
    if (requireUniquePlayers && existing.gameId === candidate.gameId && existing.playerKey === candidate.playerKey) return false;
  }
  return true;
}

interface SearchOutcome {
  legs: ParlayCandidate[];
  combinedDecimal: number;
  relativeError: number;
  withinTolerance: boolean;
}

function searchBestCombination({
  pool,
  lockedLegs,
  legCount,
  targetMultiplier,
  singleGameMode,
  requireUniquePlayers = true,
  excludeIds,
  preferRandomness = false,
  prioritizeEv = false,
  prioritizeClosest = false,
}: {
  pool: ParlayCandidate[];
  lockedLegs: ParlayCandidate[];
  legCount: number;
  targetMultiplier: number;
  singleGameMode: boolean;
  requireUniquePlayers?: boolean;
  excludeIds?: Set<string>;
  preferRandomness?: boolean;
  prioritizeEv?: boolean;
  prioritizeClosest?: boolean;
}): SearchOutcome {
  const closestMode = prioritizeClosest && !preferRandomness;
  const maxEvMode = prioritizeEv && !preferRandomness && !closestMode;
  const lockedDecimal = lockedLegs.reduce((acc, l) => acc * l.decimalOdds, 1);
  const remaining = Math.max(0, legCount - lockedLegs.length);

  if (remaining === 0) {
    const rel = targetMultiplier > 0 ? Math.abs(lockedDecimal - targetMultiplier) / targetMultiplier : 0;
    return {
      legs: [...lockedLegs],
      combinedDecimal: lockedDecimal,
      relativeError: rel,
      withinTolerance: rel <= TOLERANCE_RATIO,
    };
  }

  // Filter pool to legs compatible with all locked legs
  const usable = pool.filter(c => isCompatibleLeg(c, lockedLegs, singleGameMode, requireUniquePlayers));
  if (usable.length === 0) {
    return {
      legs: [...lockedLegs],
      combinedDecimal: lockedDecimal,
      relativeError: 1,
      withinTolerance: false,
    };
  }

  const targetLog = Math.log(Math.max(1.01, targetMultiplier));
  const targetLogLow = Math.log(Math.max(1.01, targetMultiplier * (1 - TOLERANCE_RATIO)));
  const targetLogHigh = Math.log(Math.max(1.02, targetMultiplier * (1 + TOLERANCE_RATIO)));
  const lockedLog = Math.log(Math.max(1.0, lockedDecimal));
  const neededLog = targetLog - lockedLog;
  const idealStepLog = neededLog / remaining;

  // Keep a diverse working set sorted by closeness to ideal step odds (plus variety bonus)
  // Cap pool per player/game bucket to keep beam search ultra-fast even with thousands of props
  const scoredPool = usable.map(c => {
    const cLog = Math.log(c.decimalOdds);
    const jitter = preferRandomness ? (Math.random() - 0.5) * 0.45 : 0;
    const excludePenalty = excludeIds?.has(c.id) ? 0.28 : 0;
    const evBonus = getEvScoreNorm(c.evPercent) * (closestMode ? 0.02 : 0.35);
    return {
      c,
      cLog,
      priority:
        Math.abs(cLog - idealStepLog) +
        excludePenalty +
        jitter -
        evBonus -
        c.hitRateScore * (closestMode ? 0.005 : 0.02),
    };
  });
  scoredPool.sort((a, b) => a.priority - b.priority);

  // Beam search over `remaining` steps
  interface BeamState {
    legs: ParlayCandidate[];
    logSum: number;
    evLogSum: number;
    score: number;
    evScore: number;
    excludedCount: number;
  }

  let beam: BeamState[] = [
    {
      legs: [],
      logSum: lockedLog,
      evLogSum: getCombinedEvLog(lockedLegs),
      score: 0,
      evScore: -getCombinedEvLog(lockedLegs),
      excludedCount: 0,
    },
  ];

  // Limit candidate breadth to keep UI snappy while still covering top-EV legs and extreme odds ends
  const workingCandidates: ParlayCandidate[] = [];
  const addedIds = new Set<string>();
  const pushUnique = (c: ParlayCandidate) => {
    if (!addedIds.has(c.id)) {
      addedIds.add(c.id);
      workingCandidates.push(c);
    }
  };

  const byAscOdds = [...usable].sort((a, b) => a.decimalOdds - b.decimalOdds);

  if (maxEvMode) {
    const byEvDesc = [...usable].sort((a, b) => {
      if (Math.abs(b.evPercent - a.evPercent) > 0.01) return b.evPercent - a.evPercent;
      if (Math.abs(b.hitRateScore - a.hitRateScore) > 0.0001) return b.hitRateScore - a.hitRateScore;
      return Math.abs(Math.log(a.decimalOdds) - idealStepLog) - Math.abs(Math.log(b.decimalOdds) - idealStepLog);
    });
    // First add diverse top-EV legs (max 2 lines per player/market so one player doesn't crowd out the pool)
    const bucketCounts = new Map<string, number>();
    let diverseAdded = 0;
    for (const c of byEvDesc) {
      if (diverseAdded >= 50) break;
      const bucket = `${c.gameId}::${c.playerKey}::${c.marketKey}`;
      const count = bucketCounts.get(bucket) || 0;
      if (count >= 2) continue;
      bucketCounts.set(bucket, count + 1);
      pushUnique(c);
      diverseAdded += 1;
    }
    // Also ensure raw top-EV legs + target-fit legs + low/high odds anchors are available
    for (const c of byEvDesc.slice(0, 15)) pushUnique(c);
    for (const item of scoredPool.slice(0, 28)) pushUnique(item.c);
    for (const c of byAscOdds.slice(0, 12)) pushUnique(c);
    for (const c of byAscOdds.slice(-12)) pushUnique(c);
  } else {
    for (const item of scoredPool.slice(0, 65)) pushUnique(item.c);
    for (const c of byAscOdds.slice(0, 18)) pushUnique(c);
    for (const c of byAscOdds.slice(-18)) pushUnique(c);
  }

  const workingLogs = workingCandidates.map(c => Math.log(c.decimalOdds));
  const minAvailLog = workingLogs.length > 0 ? Math.min(...workingLogs) : 0;
  const maxAvailLog = workingLogs.length > 0 ? Math.max(...workingLogs) : 0;
  const BEAM_WIDTH = maxEvMode ? 180 : 160;

  for (let step = 0; step < remaining; step++) {
    const stepsLeft = remaining - step - 1;
    const nextStates: BeamState[] = [];
    const stateSignatures = new Set<string>();

    for (const state of beam) {
      const targetSoFarLog =
        step === remaining - 1
          ? targetLog
          : lockedLog + neededLog * ((step + 1) / remaining);

      for (const cand of workingCandidates) {
        if (!isCompatibleLeg(cand, state.legs, singleGameMode, requireUniquePlayers)) continue;

        const nextLegs = [...state.legs, cand];
        const nextLogSum = state.logSum + Math.log(cand.decimalOdds);
        const nextEvLogSum = state.evLogSum + getLegEvLog(cand.evPercent);
        const nextExcluded = state.excludedCount + (excludeIds?.has(cand.id) ? 1 : 0);

        const logErr = Math.abs(nextLogSum - targetSoFarLog);
        const randomNoise = preferRandomness ? Math.random() * 0.06 : 0;
        const varietyPenalty = nextExcluded * (stepsLeft === 0 ? 0.14 : 0.08);
        const heavyJuicePenalty = cand.decimalOdds < 1.12 ? 0.18 : 0;
        const qualityBonus = getEvScoreNorm(cand.evPercent) * 0.06 + cand.hitRateScore * 0.015;

        // Feasibility check for Pro EV mode: can the remaining steps still reach ±15% of target?
        const reachMin = nextLogSum + stepsLeft * minAvailLog;
        const reachMax = nextLogSum + stepsLeft * maxAvailLog;
        const feasibilityGap =
          reachMax < targetLogLow
            ? targetLogLow - reachMax
            : reachMin > targetLogHigh
              ? reachMin - targetLogHigh
              : 0;
        const avgHitSoFar = nextLegs.reduce((a, l) => a + l.hitRateScore, 0) / nextLegs.length;
        const evScore =
          (feasibilityGap > 0 ? 10 + feasibilityGap * 5 : 0) -
          nextEvLogSum +
          heavyJuicePenalty -
          avgHitSoFar * 0.005 +
          (stepsLeft === 0 && feasibilityGap === 0 ? Math.abs(nextLogSum - targetLog) * 0.02 : 0);

        // Deduplicate identical unordered sets
        const sig = nextLegs
          .map(l => l.id)
          .sort()
          .join('|');
        if (stateSignatures.has(sig)) continue;
        stateSignatures.add(sig);

        nextStates.push({
          legs: nextLegs,
          logSum: nextLogSum,
          evLogSum: nextEvLogSum,
          score: closestMode
            ? logErr + varietyPenalty + heavyJuicePenalty - qualityBonus * 0.05
            : logErr + varietyPenalty + heavyJuicePenalty + randomNoise - qualityBonus,
          evScore,
          excludedCount: nextExcluded,
        });
      }
    }

    if (nextStates.length === 0) break;

    if (maxEvMode) {
      // Hybrid beam: reserve half for highest-EV target-feasible states, half for best target-fit states
      const nextBeam: BeamState[] = [];
      const pickedBeam = new Set<BeamState>();
      const half = Math.floor(BEAM_WIDTH / 2);

      nextStates.sort((a, b) => a.evScore - b.evScore);
      for (const st of nextStates) {
        if (nextBeam.length >= half) break;
        pickedBeam.add(st);
        nextBeam.push(st);
      }

      nextStates.sort((a, b) => a.score - b.score);
      for (const st of nextStates) {
        if (nextBeam.length >= BEAM_WIDTH) break;
        if (pickedBeam.has(st)) continue;
        pickedBeam.add(st);
        nextBeam.push(st);
      }

      beam = nextBeam;
    } else {
      nextStates.sort((a, b) => a.score - b.score);
      beam = nextStates.slice(0, BEAM_WIDTH);
    }
  }

  // Pick the best final state prioritizing full leg count, then ±15% tolerance + (Pro: max combined EV)
  let best = beam[0];
  let bestRank = Infinity;

  for (const st of beam) {
    const combined = Math.exp(st.logSum);
    const relErr = targetMultiplier > 0 ? Math.abs(combined - targetMultiplier) / targetMultiplier : 0;
    const missingPenalty = (remaining - st.legs.length) * 100;
    const outOfTolPenalty = relErr > TOLERANCE_RATIO ? 2 + relErr * 5 : 0;
    const freshPenalty = excludeIds && excludeIds.size > 0 && st.legs.length > 0 ? st.excludedCount * 0.18 : 0;
    const avgHit =
      st.legs.length > 0 ? st.legs.reduce((a, l) => a + l.hitRateScore, 0) / st.legs.length : 0;
    const fillerPenalty = st.legs.filter(l => l.decimalOdds < 1.12).length * 0.16;

    let rank: number;
    if (closestMode) {
      // Closest to target multiplier always wins; EV% and hit rate only break near-exact ties
      const avgEvNorm =
        st.legs.length > 0 ? st.legs.reduce((a, l) => a + getEvScoreNorm(l.evPercent), 0) / st.legs.length : 0;
      rank =
        missingPenalty +
        relErr * 10 +
        freshPenalty +
        fillerPenalty -
        avgEvNorm * 0.01 -
        avgHit * 0.005;
    } else if (maxEvMode) {
      rank =
        missingPenalty +
        outOfTolPenalty +
        (relErr > TOLERANCE_RATIO ? relErr : relErr * 0.02) +
        freshPenalty +
        fillerPenalty -
        st.evLogSum -
        avgHit * 0.005;
    } else {
      const avgEvNorm =
        st.legs.length > 0 ? st.legs.reduce((a, l) => a + getEvScoreNorm(l.evPercent), 0) / st.legs.length : 0;
      rank =
        missingPenalty + outOfTolPenalty + relErr + freshPenalty + fillerPenalty - avgEvNorm * 0.25 - avgHit * 0.02;
    }

    if (rank < bestRank) {
      bestRank = rank;
      best = st;
    }
  }

  const finalLegs = [...lockedLegs, ...(best?.legs || [])];
  const combinedDecimal = finalLegs.reduce((acc, l) => acc * l.decimalOdds, 1);
  const relativeError =
    targetMultiplier > 0 ? Math.abs(combinedDecimal - targetMultiplier) / targetMultiplier : 0;

  return {
    legs: finalLegs,
    combinedDecimal,
    relativeError,
    withinTolerance: finalLegs.length === legCount && relativeError <= TOLERANCE_RATIO,
  };
}

function computeExtremeMultipliers(
  pool: ParlayCandidate[],
  lockedLegs: ParlayCandidate[],
  legCount: number,
  singleGameMode: boolean,
  requireUniquePlayers = true
): { maxLegs: number; minDecimal: number; maxDecimal: number } {
  const lockedDecimal = lockedLegs.reduce((acc, l) => acc * l.decimalOdds, 1);
  const remaining = Math.max(0, legCount - lockedLegs.length);
  if (remaining === 0) {
    return { maxLegs: lockedLegs.length, minDecimal: lockedDecimal, maxDecimal: lockedDecimal };
  }

  const pickGreedy = (sorted: ParlayCandidate[]) => {
    const chosen: ParlayCandidate[] = [];
    for (const c of sorted) {
      if (chosen.length >= remaining) break;
      if (!isCompatibleLeg(c, lockedLegs, singleGameMode, requireUniquePlayers)) continue;
      if (!isCompatibleLeg(c, chosen, singleGameMode, requireUniquePlayers)) continue;
      chosen.push(c);
    }
    return chosen;
  };

  const asc = pickGreedy([...pool].sort((a, b) => a.decimalOdds - b.decimalOdds));
  const desc = pickGreedy([...pool].sort((a, b) => b.decimalOdds - a.decimalOdds));

  const minDecimal = asc.reduce((acc, l) => acc * l.decimalOdds, lockedDecimal);
  const maxDecimal = desc.reduce((acc, l) => acc * l.decimalOdds, lockedDecimal);
  return {
    maxLegs: lockedLegs.length + Math.max(asc.length, desc.length),
    minDecimal,
    maxDecimal,
  };
}

export function getQualifyingCandidates(
  candidates: ParlayCandidate[],
  hitRateFilter: HitRateFilter,
  selectedGames: string[],
  selectedMarket: MarketFilter,
  propTypeFilter: PropTypeFilter = 'all',
  sortBy: CandidateSortMode = 'ev',
  selectedTeam?: string | null,
  customHitRate?: CustomHitRate,
  selectedSport?: ActivePropSport | null,
  selectedStats?: string[],
  includeUnders = false
): ParlayCandidate[] {
  // Show ALL qualifying props (including lower-odds -400/-500 alt lines), sorted by EV% by default
  const pool = getCandidatePoolForFilters(
    candidates,
    hitRateFilter,
    selectedGames,
    selectedMarket,
    propTypeFilter,
    undefined,
    selectedTeam,
    customHitRate,
    selectedSport,
    selectedStats,
    includeUnders
  );

  return pool.sort((a, b) => {
    if (sortBy === 'hit_rate') {
      if (Math.abs(b.hitRateScore - a.hitRateScore) > 0.0001) return b.hitRateScore - a.hitRateScore;
      if (Math.abs(b.evPercent - a.evPercent) > 0.05) return b.evPercent - a.evPercent;
      return b.decimalOdds - a.decimalOdds;
    }
    if (sortBy === 'odds_desc') {
      if (Math.abs(b.decimalOdds - a.decimalOdds) > 0.001) return b.decimalOdds - a.decimalOdds;
      return b.evPercent - a.evPercent;
    }
    if (sortBy === 'odds_asc') {
      if (Math.abs(a.decimalOdds - b.decimalOdds) > 0.001) return a.decimalOdds - b.decimalOdds;
      return b.evPercent - a.evPercent;
    }
    // Default: 'ev' (highest Expected Value first)
    if (Math.abs(b.evPercent - a.evPercent) > 0.05) return b.evPercent - a.evPercent;
    if (b.hitRateScore !== a.hitRateScore) return b.hitRateScore - a.hitRateScore;
    return b.decimalOdds - a.decimalOdds;
  });
}

export function matchTrendParlay({
  candidates,
  targetMultiplier,
  legCount,
  hitRateFilter,
  customHitRate,
  selectedGames,
  selectedMarket,
  selectedSport = null,
  selectedStats,
  propTypeFilter = 'all',
  selectedTeam = null,
  lockedLegs = [],
  excludeIds,
  preferRandomness = false,
  allowSameGame = false,
  requireUniquePlayers = true,
  includeUnders = false,
  prioritizeEv = false,
  prioritizeClosest = false,
}: {
  candidates: ParlayCandidate[];
  targetMultiplier: number;
  legCount: number;
  hitRateFilter: HitRateFilter;
  customHitRate?: CustomHitRate;
  selectedGames: string[];
  selectedMarket: MarketFilter;
  selectedSport?: ActivePropSport | null;
  selectedStats?: string[];
  propTypeFilter?: PropTypeFilter;
  selectedTeam?: string | null;
  lockedLegs?: ParlayCandidate[];
  excludeIds?: Set<string>;
  preferRandomness?: boolean;
  allowSameGame?: boolean;
  requireUniquePlayers?: boolean;
  includeUnders?: boolean;
  prioritizeEv?: boolean;
  prioritizeClosest?: boolean;
}): ParlayMatchResult {
  const safeTarget = Math.max(1.1, Number.isFinite(targetMultiplier) ? targetMultiplier : 2);
  const clampedLocked = lockedLegs.slice(0, legCount);
  const closestMode = prioritizeClosest && !preferRandomness;

  const positivePool = getCandidatePoolForFilters(
    candidates,
    hitRateFilter,
    selectedGames,
    selectedMarket,
    propTypeFilter,
    EV_THRESHOLD_GOOD,
    selectedTeam,
    customHitRate,
    selectedSport,
    selectedStats,
    includeUnders
  );
  const nonPoorPool = getCandidatePoolForFilters(
    candidates,
    hitRateFilter,
    selectedGames,
    selectedMarket,
    propTypeFilter,
    EV_THRESHOLD_FAIR_FLOOR,
    selectedTeam,
    customHitRate,
    selectedSport,
    selectedStats,
    includeUnders
  );
  const fullPool = getCandidatePoolForFilters(
    candidates,
    hitRateFilter,
    selectedGames,
    selectedMarket,
    propTypeFilter,
    undefined,
    selectedTeam,
    customHitRate,
    selectedSport,
    selectedStats,
    includeUnders
  );

  const runWithPool = (activePool: ParlayCandidate[]) => {
    const dGames = new Set(activePool.map(c => c.gameId));
    const relaxedSameGame =
      !allowSameGame &&
      selectedGames.length !== 1 &&
      dGames.size > 0 &&
      dGames.size < legCount;
    const sgMode = allowSameGame || selectedGames.length === 1 || relaxedSameGame;
    const out = searchBestCombination({
      pool: activePool,
      lockedLegs: clampedLocked,
      legCount,
      targetMultiplier: safeTarget,
      singleGameMode: sgMode,
      requireUniquePlayers,
      excludeIds,
      preferRandomness,
      prioritizeEv,
      prioritizeClosest: closestMode,
    });
    return { activePool, dGames, relaxedSameGame, sgMode, out };
  };

  // 1. Prefer strict +EV legs (>= +1% EV)
  let selectedRun = runWithPool(positivePool);
  let evMode: 'positive_ev' | 'exclude_poor' | 'all' = 'positive_ev';
  let evRelaxedNote: string | null = null;

  // 2. Gracefully relax to include Fair / Neutral legs (>= -2% EV) if +EV alone can't meet leg count/target,
  //    or when closestMode/prioritizeEv finds a better match.
  if (
    !selectedRun.out.withinTolerance ||
    selectedRun.out.legs.length < legCount ||
    closestMode ||
    (prioritizeEv && !preferRandomness)
  ) {
    const fairRun = runWithPool(nonPoorPool);
    const fairBeatsByEv =
      prioritizeEv &&
      !preferRandomness &&
      !closestMode &&
      selectedRun.out.withinTolerance &&
      fairRun.out.withinTolerance &&
      fairRun.out.legs.length === legCount &&
      getCombinedEvLog(fairRun.out.legs) > getCombinedEvLog(selectedRun.out.legs) + 0.005;
    const fairCloser =
      closestMode &&
      fairRun.out.legs.length === legCount &&
      fairRun.out.relativeError < selectedRun.out.relativeError - 0.002;
    const fairImproves =
      fairRun.out.legs.length > selectedRun.out.legs.length ||
      (fairRun.out.legs.length === legCount &&
        ((fairRun.out.withinTolerance && !selectedRun.out.withinTolerance) ||
          (!selectedRun.out.withinTolerance && fairRun.out.relativeError < selectedRun.out.relativeError - 0.005))) ||
      fairCloser ||
      fairBeatsByEv;
    if (fairImproves || selectedRun.out.legs.length === 0) {
      selectedRun = fairRun;
      evMode = 'exclude_poor';
      evRelaxedNote = 'Included Fair Value legs to hit your target.';
    }
  }

  // 3. Fallback to full pool (including lower-odds -350 to -600 alt lines) whenever
  //    strict/fair EV pools cannot hit the requested leg count, target tolerance, or closest multiplier.
  if (
    (!selectedRun.out.withinTolerance || selectedRun.out.legs.length < legCount || closestMode) &&
    fullPool.length > 0
  ) {
    const allRun = runWithPool(fullPool);
    const fullImproves =
      allRun.out.legs.length > selectedRun.out.legs.length ||
      (allRun.out.legs.length === legCount &&
        (allRun.out.withinTolerance && !selectedRun.out.withinTolerance
          ? true
          : closestMode
            ? allRun.out.relativeError < selectedRun.out.relativeError - 0.002
            : !selectedRun.out.withinTolerance &&
              allRun.out.relativeError < selectedRun.out.relativeError - 0.005));
    if (fullImproves) {
      selectedRun = allRun;
      evMode = 'all';
      evRelaxedNote = 'Included lower alternate lines to match your target payout.';
    }
  }

  const {
    activePool: pool,
    dGames: distinctGames,
    relaxedSameGame: autoRelaxedSameGame,
    sgMode: singleGameMode,
    out: outcome,
  } = selectedRun;

  const fallbackActions: ParlayFallbackAction[] = [];
  let fallbackReason: string | null = null;

  if (!outcome.withinTolerance || outcome.legs.length < legCount) {
    const trueMinPool = fullPool.length > 0 ? fullPool : pool;
    const extremes = computeExtremeMultipliers(trueMinPool, clampedLocked, legCount, singleGameMode, requireUniquePlayers);
    const marketLabel =
      MARKET_FILTER_OPTIONS.find(m => m.value === selectedMarket)?.label || 'selected market';
    const hitLabel =
      hitRateFilter === 'custom' && customHitRate
        ? `${customHitRate.minHits}/${customHitRate.windowGames}`
        : HIT_RATE_OPTIONS.find(h => h.value === hitRateFilter)?.label || hitRateFilter;

    if (pool.length === 0) {
      fallbackReason = `No ${hitLabel} ${selectedMarket === 'all' ? '' : `${marketLabel} `}props match the current filters.`;
    } else if (outcome.legs.length < legCount) {
      fallbackReason = singleGameMode
        ? requireUniquePlayers
          ? `Only ${outcome.legs.length} unique player${outcome.legs.length === 1 ? '' : 's'} hit ${hitLabel} with these filters (requested ${legCount} legs).`
          : `Only ${outcome.legs.length} qualifying prop${outcome.legs.length === 1 ? '' : 's'} hit ${hitLabel} with these filters (requested ${legCount} legs).`
        : `Only ${distinctGames.size} game${distinctGames.size === 1 ? ' has' : 's have'} qualifying ${hitLabel} legs (max 1 leg per game, requested ${legCount}).`;
    } else if (extremes.minDecimal > safeTarget * (1 + TOLERANCE_RATIO)) {
      fallbackReason = `Lowest ${legCount}-leg ${hitLabel} ${selectedMarket === 'all' ? 'combo' : marketLabel} is ${extremes.minDecimal.toFixed(2)}x — above your ${safeTarget.toFixed(2)}x target.`;
    } else if (extremes.maxDecimal < safeTarget * (1 - TOLERANCE_RATIO)) {
      fallbackReason = `Highest ${legCount}-leg ${hitLabel} ${selectedMarket === 'all' ? 'combo' : marketLabel} reaches ${extremes.maxDecimal.toFixed(2)}x — below your ${safeTarget.toFixed(2)}x target.`;
    } else {
      fallbackReason = `Closest ${legCount}-leg ${hitLabel} combo is ${outcome.combinedDecimal.toFixed(2)}x (outside ±15% of ${safeTarget.toFixed(2)}x).`;
    }

    // One-click fallback #0: allow stacking multiple stat props from the same player
    if (requireUniquePlayers && singleGameMode && outcome.legs.length < legCount) {
      const samePlayerOutcome = searchBestCombination({
        pool,
        lockedLegs: clampedLocked,
        legCount,
        targetMultiplier: safeTarget,
        singleGameMode,
        requireUniquePlayers: false,
      });
      if (samePlayerOutcome.legs.length > outcome.legs.length) {
        fallbackActions.push({
          type: 'allow_same_player',
          label: `Allow Same Player (${samePlayerOutcome.combinedDecimal.toFixed(2)}x)`,
          projectedMultiplier: samePlayerOutcome.combinedDecimal,
        });
      }
    }

    // One-click fallback #1: relax hit rate to 4/5+ (still avoiding Poor Value when possible)
    if (hitRateFilter === '5/5' || hitRateFilter === '8/10+') {
      const relaxedNonPoor = getCandidatePoolForFilters(
        candidates,
        '4/5+',
        selectedGames,
        selectedMarket,
        propTypeFilter,
        EV_THRESHOLD_FAIR_FLOOR,
        selectedTeam,
        undefined,
        selectedSport,
        selectedStats,
        includeUnders
      );
      const relaxedPool =
        relaxedNonPoor.length >= legCount
          ? relaxedNonPoor
          : getCandidatePoolForFilters(
              candidates,
              '4/5+',
              selectedGames,
              selectedMarket,
              propTypeFilter,
              undefined,
              selectedTeam,
              undefined,
              selectedSport,
              selectedStats,
              includeUnders
            );
      const relaxedOutcome = searchBestCombination({
        pool: relaxedPool,
        lockedLegs: clampedLocked,
        legCount,
        targetMultiplier: safeTarget,
        singleGameMode,
        requireUniquePlayers,
      });
      if (
        relaxedOutcome.legs.length === legCount &&
        (relaxedOutcome.withinTolerance ||
          relaxedOutcome.relativeError < outcome.relativeError - 0.05 ||
          outcome.legs.length < legCount)
      ) {
        fallbackActions.push({
          type: 'relax_hit_rate',
          label: `Relax to 4+ of 5 (${relaxedOutcome.combinedDecimal.toFixed(2)}x)`,
          nextHitRate: '4/5+',
          projectedMultiplier: relaxedOutcome.combinedDecimal,
        });
      }
    }

    // One-click fallback #2: adjust leg count to best matching count
    let bestAltLegCount: { count: number; outcome: SearchOutcome } | null = null;
    for (const count of LEG_COUNT_OPTIONS) {
      if (count === legCount || count < clampedLocked.length) continue;
      const altOutcome = searchBestCombination({
        pool,
        lockedLegs: clampedLocked,
        legCount: count,
        targetMultiplier: safeTarget,
        singleGameMode,
        requireUniquePlayers,
      });
      if (altOutcome.legs.length !== count) continue;
      if (
        !bestAltLegCount ||
        (altOutcome.withinTolerance && !bestAltLegCount.outcome.withinTolerance) ||
        (altOutcome.withinTolerance === bestAltLegCount.outcome.withinTolerance &&
          altOutcome.relativeError < bestAltLegCount.outcome.relativeError)
      ) {
        bestAltLegCount = { count, outcome: altOutcome };
      }
    }

    if (
      bestAltLegCount &&
      (bestAltLegCount.outcome.withinTolerance ||
        outcome.legs.length < legCount ||
        bestAltLegCount.outcome.relativeError < outcome.relativeError - 0.05)
    ) {
      fallbackActions.push({
        type: 'adjust_legs',
        label: `Switch to ${bestAltLegCount.count} legs (${bestAltLegCount.outcome.combinedDecimal.toFixed(2)}x)`,
        nextLegCount: bestAltLegCount.count,
        projectedMultiplier: bestAltLegCount.outcome.combinedDecimal,
      });
    }
  }

  return {
    legs: outcome.legs,
    combinedDecimal: outcome.combinedDecimal,
    combinedAmerican: decimalToAmerican(outcome.combinedDecimal),
    withinTolerance: outcome.withinTolerance,
    relativeError: outcome.relativeError,
    fallbackReason,
    fallbackActions,
    candidateCount: pool.length,
    distinctGameCount: distinctGames.size,
    singleGameMode,
    autoRelaxedSameGame,
    evMode,
    evRelaxedNote,
  };
}

/**
 * Find the best single-leg replacement for `legToSwap` while keeping all other legs fixed.
 */
export function swapSingleLeg({
  candidates,
  currentLegs,
  legIndex,
  targetMultiplier,
  hitRateFilter,
  customHitRate,
  selectedGames,
  selectedMarket,
  selectedSport = null,
  selectedStats,
  propTypeFilter = 'all',
  selectedTeam = null,
  recentlySeenIds,
  allowSameGame = false,
  requireUniquePlayers = true,
  includeUnders = false,
  prioritizeEv = false,
}: {
  candidates: ParlayCandidate[];
  currentLegs: ParlayCandidate[];
  legIndex: number;
  targetMultiplier: number;
  hitRateFilter: HitRateFilter;
  customHitRate?: CustomHitRate;
  selectedGames: string[];
  selectedMarket: MarketFilter;
  selectedSport?: ActivePropSport | null;
  selectedStats?: string[];
  propTypeFilter?: PropTypeFilter;
  selectedTeam?: string | null;
  recentlySeenIds?: Set<string>;
  allowSameGame?: boolean;
  requireUniquePlayers?: boolean;
  includeUnders?: boolean;
  prioritizeEv?: boolean;
}): ParlayCandidate | null {
  const legToSwap = currentLegs[legIndex];
  if (!legToSwap) return null;

  const otherLegs = currentLegs.filter((_, idx) => idx !== legIndex);
  const nonPoorPool = getCandidatePoolForFilters(
    candidates,
    hitRateFilter,
    selectedGames,
    selectedMarket,
    propTypeFilter,
    EV_THRESHOLD_FAIR_FLOOR,
    selectedTeam,
    customHitRate,
    selectedSport,
    selectedStats,
    includeUnders
  );
  const allPool = getCandidatePoolForFilters(candidates, hitRateFilter, selectedGames, selectedMarket, propTypeFilter, undefined, selectedTeam, customHitRate, selectedSport, selectedStats, includeUnders);
  // In `swapSingleLeg`, include allPool (alt lines) when needed so swaps can hit target multiplier
  const pool =
    nonPoorPool.length >= currentLegs.length * 2
      ? nonPoorPool
      : allPool;
  const distinctGames = new Set(pool.map(c => c.gameId));
  const singleGameMode =
    allowSameGame ||
    selectedGames.length === 1 ||
    (distinctGames.size > 0 && distinctGames.size < currentLegs.length);

  const otherDecimal = otherLegs.reduce((acc, l) => acc * l.decimalOdds, 1);
  const idealDecimal = Math.max(1.05, targetMultiplier / Math.max(1, otherDecimal));
  const idealLog = Math.log(idealDecimal);

  let valid = pool.filter(c => c.id !== legToSwap.id && isCompatibleLeg(c, otherLegs, singleGameMode, requireUniquePlayers));
  if (valid.length === 0 && pool !== allPool) {
    valid = allPool.filter(c => c.id !== legToSwap.id && isCompatibleLeg(c, otherLegs, singleGameMode, requireUniquePlayers));
  }
  if (valid.length === 0) return null;

  const ranked = valid
    .map(c => {
      const err = Math.abs(Math.log(c.decimalOdds) - idealLog);
      const seenPenalty = recentlySeenIds?.has(c.id) ? 0.5 : 0;
      const withinTol =
        targetMultiplier > 0 &&
        Math.abs(otherDecimal * c.decimalOdds - targetMultiplier) / targetMultiplier <= TOLERANCE_RATIO;
      const evBonus = prioritizeEv ? getLegEvLog(c.evPercent) : getEvScoreNorm(c.evPercent) * 0.35;
      const fitScore = prioritizeEv ? (withinTol ? err * 0.02 : 2 + err * 5) : err;
      return { c, err, score: fitScore + seenPenalty - evBonus - c.hitRateScore * 0.02 };
    })
    .sort((a, b) => a.score - b.score);

  return ranked[0].c;
}
