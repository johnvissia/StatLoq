export const TOP_PICK_RATIO = 0.3;

export const TOP_PICK_SPORTS = new Set<string>(['NBA', 'NFL']);

export const EXCLUDED_GRADING_SPORTS = new Set<string>(['NCAAM', 'NCAAF', 'NCAA']);

const SOCCER_SPORTS = new Set<string>([
  'EPL',
  'MLS',
  'UCL',
  'LALIGA',
  'BUNDESLIGA',
  'SERIE A',
  'LIGUE 1',
]);

export function isExcludedGradingSport(sport?: string | null): boolean {
  return EXCLUDED_GRADING_SPORTS.has(String(sport || '').toUpperCase().trim());
}

export function isTopPickSport(sport?: string | null): boolean {
  return TOP_PICK_SPORTS.has(String(sport || '').toUpperCase().trim());
}

export function hasValidMarketSpreadForGrading(pred: {
  sport?: string | null;
  marketSpread?: number | string | null;
  spreadSource?: string | null;
}): boolean {
  const sport = String(pred.sport || '').toUpperCase().trim();
  if (SOCCER_SPORTS.has(sport)) return true;

  const mkt = pred.marketSpread;
  if (mkt === null || mkt === undefined || mkt === '') return false;
  const num = Number(mkt);
  if (!Number.isFinite(num)) return false;

  // Reject unverified 0-spread fallback docs produced when odds lookup failed
  if (num === 0) {
    const src = String(pred.spreadSource || '').trim().toLowerCase();
    if (!src || src === 'none') return false;
  }
  return true;
}

export function getNySlateDayKey(startTime?: string | null): string {
  if (!startTime) return 'unknown';
  const d = new Date(startTime);
  if (Number.isNaN(d.getTime())) return 'unknown';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/**
 * Compute how many official Top Picks to surface for a slate at ~30%.
 * Examples: 7 games -> 2, 10 games -> 3, 12 games -> 4.
 */
export function getTopPickQuota(slateSize: number, ratio = TOP_PICK_RATIO): number {
  if (!Number.isFinite(slateSize) || slateSize <= 0) return 0;
  return Math.max(1, Math.round(slateSize * ratio));
}

export interface TopPickCandidate {
  id: string;
  sport?: string | null;
  startTime?: string | null;
  marketSpread?: number | string | null;
  projectedSpread?: number | string | null;
  spreadSource?: string | null;
  zScore?: number | string | null;
  betSignal?: string | null;
  recommendedSide?: string | null;
  isActionable: boolean;
}

export interface TopPickMeta {
  isTopPick: boolean;
  topPickRank: number | null;
  slateSize: number;
  slateQuota: number;
  dayKey: string;
}

/**
 * Ranks NBA and NFL games within each (sport, NY slate day) group by absolute
 * model-vs-market edge (tiebreak: |zScore|, then id) and selects the top ~30%
 * of the slate from actionable picks only.
 * Non-NBA/NFL sports (e.g. EPL, UCL) pass through untouched.
 */
export function computeTopPickMetaMap(
  items: TopPickCandidate[],
  ratio = TOP_PICK_RATIO
): Map<string, TopPickMeta> {
  const result = new Map<string, TopPickMeta>();
  const groups = new Map<string, TopPickCandidate[]>();

  for (const item of items) {
    const sport = String(item.sport || '').toUpperCase().trim();
    const dayKey = getNySlateDayKey(item.startTime);

    if (!isTopPickSport(sport)) {
      result.set(item.id, {
        isTopPick: item.isActionable,
        topPickRank: null,
        slateSize: 1,
        slateQuota: 1,
        dayKey,
      });
      continue;
    }

    const groupKey = `${sport}::${dayKey}`;
    const bucket = groups.get(groupKey);
    if (bucket) bucket.push(item);
    else groups.set(groupKey, [item]);
  }

  for (const [, bucket] of groups.entries()) {
    const slateSize = bucket.length;
    const slateQuota = getTopPickQuota(slateSize, ratio);
    const dayKey = getNySlateDayKey(bucket[0]?.startTime);

    const eligible = bucket
      .filter(item => item.isActionable)
      .map(item => {
        const mkt = Number(item.marketSpread);
        const proj = Number(item.projectedSpread);
        const edge = Number.isFinite(mkt) && Number.isFinite(proj) ? Math.abs(mkt - proj) : -1;
        const z = Math.abs(Number(item.zScore) || 0);
        return { item, edge, z };
      })
      .sort((a, b) => {
        if (b.edge !== a.edge) return b.edge - a.edge;
        if (b.z !== a.z) return b.z - a.z;
        return String(a.item.id).localeCompare(String(b.item.id));
      });

    const selected = new Map<string, number>();
    eligible.slice(0, slateQuota).forEach((entry, idx) => {
      selected.set(entry.item.id, idx + 1);
    });

    for (const item of bucket) {
      const rank = selected.get(item.id) ?? null;
      result.set(item.id, {
        isTopPick: rank !== null,
        topPickRank: rank,
        slateSize,
        slateQuota,
        dayKey,
      });
    }
  }

  return result;
}
