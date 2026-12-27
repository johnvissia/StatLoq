export type OpportunityCategory = 'PTS' | 'AST' | 'REB';
export type PositionGroup = 'guard' | 'wing' | 'big' | 'unknown';
export type ConfidenceLevel = 'proven' | 'early' | 'projected';
export type OpportunityTier = 'big_boost' | 'boost' | 'watch';

export interface MissingTotals {
  ppg: number;
  apg: number;
  rpg: number;
  mpg: number;
}

export interface InjuryTrigger {
  athleteId: string;
  name: string;
  position: string;
  posGroup: PositionGroup;
  status: string;
  isConfirmedOut: boolean;
  detail?: string;
  ppg: number;
  apg: number;
  rpg: number;
  mpg: number;
  gamesPlayed: number;
  topCategories: OpportunityCategory[];
  isHighMinutesStarter: boolean;
}

export interface StatSplit {
  category: OpportunityCategory;
  seasonAvg: number;
  withAvg: number | null;
  withoutAvg: number | null;
  delta: number | null;
  gamesWith: number;
  gamesWithout: number;
  confidence: ConfidenceLevel;
}

export interface MinutesSplit {
  seasonMpg: number;
  withMpg: number | null;
  withoutMpg: number | null;
  delta: number | null;
  gamesWith: number;
  gamesWithout: number;
}

export interface BeneficiaryOpportunity {
  athleteId: string;
  name: string;
  teamName: string;
  position: string;
  posGroup: PositionGroup;
  tier: OpportunityTier;
  isWatchOnly: boolean;
  categories: OpportunityCategory[];
  primaryCategory: OpportunityCategory;
  score: number;
  reasonSummary: string;
  triggers: Array<{
    name: string;
    status: string;
    isConfirmedOut: boolean;
    posGroup?: PositionGroup;
    ppg: number;
    apg: number;
    rpg: number;
    mpg: number;
    topCategories: OpportunityCategory[];
  }>;
  combinedMissing: MissingTotals;
  splitSourceLabel: string;
  splits: StatSplit[];
  minutesSplit: MinutesSplit;
  bestSplit: StatSplit | null;
  sampleGamesWithout: number;
  confidence: ConfidenceLevel;
}

export interface TeamOpportunityReport {
  teamId: string;
  teamName: string;
  abbr: string;
  keyAbsences: InjuryTrigger[];
  watchlistAbsences: InjuryTrigger[];
  combinedMissing: MissingTotals;
  beneficiaries: BeneficiaryOpportunity[];
}

export function normalizePlayerKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function mapPositionGroup(pos: string): PositionGroup {
  const p = (pos || '').toUpperCase().trim();
  if (!p) return 'unknown';
  if (p === 'PG' || p === 'SG' || p === 'G' || p.includes('POINT') || p.includes('SHOOTING')) {
    return 'guard';
  }
  if (p === 'C' || p === 'PF' || p === 'F-C' || p === 'C-F' || p.includes('CENTER')) {
    return 'big';
  }
  if (p === 'SF' || p === 'F' || p === 'G-F' || p === 'F-G' || p.includes('FORWARD')) {
    return 'wing';
  }
  return 'unknown';
}

export function marketKeyToOpportunityCategory(marketKey?: string): OpportunityCategory | null {
  const key = (marketKey || '').toLowerCase();
  if (!key) return null;
  if (key.includes('points') && !key.includes('rebounds') && !key.includes('assists')) return 'PTS';
  if (key === 'player_points' || key === 'points' || key === 'pts') return 'PTS';
  if (key.includes('assists') && !key.includes('points') && !key.includes('rebounds')) return 'AST';
  if (key === 'player_assists' || key === 'assists' || key === 'ast') return 'AST';
  if (key.includes('rebounds') && !key.includes('points') && !key.includes('assists')) return 'REB';
  if (key === 'player_rebounds' || key === 'rebounds' || key === 'reb') return 'REB';
  return null;
}

export function getSplitForMarket(
  opp: BeneficiaryOpportunity,
  marketKey?: string
): StatSplit | null {
  const cat = marketKeyToOpportunityCategory(marketKey);
  if (!cat) return opp.bestSplit;
  return opp.splits.find(s => s.category === cat) || opp.bestSplit;
}

export function getRelevantTriggersForCategory(
  opp: BeneficiaryOpportunity,
  focusCategory?: OpportunityCategory | null
) {
  const all = opp.triggers || [];
  if (all.length === 0) return all;

  const samePos = (t: (typeof all)[number]) =>
    opp.posGroup !== 'unknown' && t.posGroup && t.posGroup === opp.posGroup;

  if (focusCategory) {
    const both = all.filter(t => samePos(t) && t.topCategories.includes(focusCategory));
    if (both.length > 0) return both;
  }

  const posOnly = all.filter(samePos);
  if (posOnly.length > 0) return posOnly;

  if (focusCategory) {
    const catOnly = all.filter(t => t.topCategories.includes(focusCategory));
    if (catOnly.length > 0) return catOnly;
  }

  return all;
}

export function getRelevantTriggersForMarket(
  opp: BeneficiaryOpportunity,
  marketKey?: string
) {
  const cat = marketKeyToOpportunityCategory(marketKey);
  return getRelevantTriggersForCategory(opp, cat || opp.primaryCategory);
}

export function doesOpportunityMatchMarket(
  opp: BeneficiaryOpportunity,
  marketKey?: string
): boolean {
  const key = (marketKey || '').toLowerCase();
  if (!key) return false;
  const singleCat = marketKeyToOpportunityCategory(key);
  if (singleCat) {
    return opp.categories.includes(singleCat);
  }
  // Support combo markets only when at least one boosted stat is part of the combo
  const hasPts = key.includes('points');
  const hasReb = key.includes('rebounds');
  const hasAst = key.includes('assists');
  if (hasPts && opp.categories.includes('PTS')) return true;
  if (hasReb && opp.categories.includes('REB')) return true;
  if (hasAst && opp.categories.includes('AST')) return true;
  return false;
}

export function confidenceFromGames(gamesWithout: number): ConfidenceLevel {
  if (gamesWithout >= 4) return 'proven';
  if (gamesWithout >= 2) return 'early';
  return 'projected';
}

export function confidenceLabel(level: ConfidenceLevel): string {
  switch (level) {
    case 'proven':
      return 'Proven Split';
    case 'early':
      return 'Early Trend';
    default:
      return 'Projected (Limited Sample)';
  }
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
