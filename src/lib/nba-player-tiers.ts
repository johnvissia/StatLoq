export type DynamicPlayerTier = 'mvp' | 'star' | 'starter' | 'rotation' | 'bench';

export interface DynamicPlayerProfile {
  name: string;
  tier: DynamicPlayerTier;
  estimatedVOR: number;
  expectedMinutes: number;
  impactScore: number;
  ppg: number;
  rpg: number;
  apg: number;
}

const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours (updates daily as season progresses)
const GLOBAL_CACHE_KEY = '__statloqNbaPlayerTiers_v1__';

interface CachedTiers {
  expiresAt: number;
  byNormalizedName: Map<string, DynamicPlayerProfile>;
}

function getStore(): { current: CachedTiers | null } {
  if (!(globalThis as any)[GLOBAL_CACHE_KEY]) {
    (globalThis as any)[GLOBAL_CACHE_KEY] = { current: null };
  }
  return (globalThis as any)[GLOBAL_CACHE_KEY];
}

export function normalizePlayerKey(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function readStatValue(
  categoriesDef: Array<{ name: string; names: string[] }>,
  athleteCats: Array<{ name: string; totals: Array<number | string> }>,
  categoryName: string,
  statName: string
): number {
  const def = categoriesDef.find(c => c.name === categoryName);
  const row = athleteCats.find(c => c.name === categoryName);
  if (!def || !row || !Array.isArray(def.names) || !Array.isArray(row.totals)) return 0;
  const idx = def.names.indexOf(statName);
  if (idx === -1) return 0;
  const val = Number(row.totals[idx]);
  return Number.isFinite(val) ? val : 0;
}

/**
 * Dynamically fetch and tier active NBA players from ESPN's live season stats API.
 * Automatically picks up every rookie, breakout player, and new star each season
 * with zero hardcoded surname lists.
 */
export async function getDynamicNbaPlayerTiers(): Promise<Map<string, DynamicPlayerProfile>> {
  const store = getStore();
  const now = Date.now();
  if (store.current && store.current.expiresAt > now) {
    return store.current.byNormalizedName;
  }

  try {
    const url =
      'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?limit=450&sort=offensive.avgPoints:desc';
    const res = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      throw new Error(`ESPN byathlete HTTP ${res.status}`);
    }

    const json = await res.json();
    const categoriesDef: Array<{ name: string; names: string[] }> = Array.isArray(json?.categories)
      ? json.categories
      : [];
    const athletes: any[] = Array.isArray(json?.athletes) ? json.athletes : [];
    if (athletes.length === 0) {
      return store.current?.byNormalizedName || new Map();
    }

    const scored: Array<{
      key: string;
      name: string;
      gp: number;
      mpg: number;
      ppg: number;
      rpg: number;
      apg: number;
      impactScore: number;
    }> = [];

    for (const entry of athletes) {
      const displayName = String(entry?.athlete?.displayName || '').trim();
      const cats: any[] = Array.isArray(entry?.categories) ? entry.categories : [];
      if (!displayName || cats.length === 0) continue;

      const gp = readStatValue(categoriesDef, cats, 'general', 'gamesPlayed');
      const mpg = readStatValue(categoriesDef, cats, 'general', 'avgMinutes');
      const rpg = readStatValue(categoriesDef, cats, 'general', 'avgRebounds');
      const ppg = readStatValue(categoriesDef, cats, 'offensive', 'avgPoints');
      const apg = readStatValue(categoriesDef, cats, 'offensive', 'avgAssists');
      const tov = readStatValue(categoriesDef, cats, 'offensive', 'avgTurnovers');
      const spg = readStatValue(categoriesDef, cats, 'defensive', 'avgSteals');
      const bpg = readStatValue(categoriesDef, cats, 'defensive', 'avgBlocks');

      // Objective composite impact score (stays calibrated across eras & seasons)
      const impactScore =
        ppg + 0.55 * rpg + 0.85 * apg + 1.2 * (spg + bpg) - 0.6 * tov;

      scored.push({
        key: normalizePlayerKey(displayName),
        name: displayName,
        gp,
        mpg,
        ppg,
        rpg,
        apg,
        impactScore,
      });
    }

    // Rank strictly by impactScore (require >= 3 games played to avoid 1-game noise)
    const qualified = scored
      .filter(p => p.gp >= 3)
      .sort((a, b) => b.impactScore - a.impactScore);

    const rankByKey = new Map<string, number>();
    qualified.forEach((p, idx) => rankByKey.set(p.key, idx + 1));

    const map = new Map<string, DynamicPlayerProfile>();
    for (const p of scored) {
      const rank = rankByKey.get(p.key) ?? 999;
      let tier: DynamicPlayerTier = 'bench';
      let estimatedVOR = 0.6;

      if (rank <= 12 || p.impactScore >= 39) {
        tier = 'mvp';
        estimatedVOR = 7.5;
      } else if (rank <= 45 || p.impactScore >= 28.5) {
        tier = 'star';
        estimatedVOR = 5.5;
      } else if (rank <= 120 || p.mpg >= 26 || p.impactScore >= 20) {
        tier = 'starter';
        estimatedVOR = 3.5;
      } else if (p.mpg >= 16 || p.impactScore >= 12.5) {
        tier = 'rotation';
        estimatedVOR = 1.8;
      }

      const expectedMinutes = Math.max(12, Math.min(38, Math.round(p.mpg || 14)));
      map.set(p.key, {
        name: p.name,
        tier,
        estimatedVOR,
        expectedMinutes,
        impactScore: parseFloat(p.impactScore.toFixed(1)),
        ppg: parseFloat(p.ppg.toFixed(1)),
        rpg: parseFloat(p.rpg.toFixed(1)),
        apg: parseFloat(p.apg.toFixed(1)),
      });
    }

    store.current = { expiresAt: now + CACHE_TTL_MS, byNormalizedName: map };
    return map;
  } catch (err: any) {
    console.warn('[nba-player-tiers] Live ESPN fetch failed, using cache/default:', err?.message || err);
    return store.current?.byNormalizedName || new Map();
  }
}

export function lookupDynamicPlayerTier(
  map: Map<string, DynamicPlayerProfile>,
  playerName: string
): DynamicPlayerProfile | null {
  if (!playerName || map.size === 0) return null;
  const key = normalizePlayerKey(playerName);
  return map.get(key) || null;
}
