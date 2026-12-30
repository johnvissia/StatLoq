import { db } from '@/lib/firebase';
import {
  assertFirestoreBudget,
  recordFirestoreUsage,
  isFirestoreQuotaExhaustedError,
  isFirestoreRemoteQuotaCoolingDown,
  markFirestoreRemoteQuotaExhausted,
} from '@/lib/firestore-quota';
import {
  readSnapshot,
  clearSnapshotMemoryCache,
  PLAYER_PROP_SPORT_SNAPSHOT_NAMES,
} from '@/lib/snapshots';

export const PLAYER_PROPS_CACHE_TAG = 'player-props-upcoming';
export const PLAYER_PROPS_TTL_SECONDS = 300; // 5 minutes (matches single-doc snapshot L1 TTL; invalidated on write)
const MEMORY_TTL_MS = PLAYER_PROPS_TTL_SECONDS * 1000;

export interface CachedPlayerProp {
  id: string;
  gameId?: string;
  sport?: string;
  matchup?: string;
  commenceTime?: string;
  playerId: string;
  playerName: string;
  market: string;
  marketKey?: string;
  line: number;
  overOdds: number;
  underOdds: number | null;
  isAlt?: boolean;
  updatedAt?: string;
}

export interface CachedPropsPayload {
  props: CachedPlayerProp[];
  cachedAt: string;
  stale?: boolean;
}

const ALT_MARKET_BASE: Record<string, string> = {
  player_points_alternate: 'points',
  player_rebounds_alternate: 'rebounds',
  player_assists_alternate: 'assists',
  player_threes_alternate: 'threes',
  player_pass_yds_alternate: 'pass_yds',
  player_rush_yds_alternate: 'rush_yds',
  player_reception_yds_alternate: 'reception_yds',
  player_tds_over: 'anytime_td',
};

function normalizePropDoc(id: string, raw: Record<string, any>): CachedPlayerProp {
  const rawKey = String(raw.marketKey || raw.market || '');
  const baseKey = (ALT_MARKET_BASE[rawKey] || rawKey.replace(/^player_/, ''))
    .toLowerCase()
    .replace(/\s+/g, '_');

  return {
    id,
    gameId: raw.gameId,
    sport: raw.sport,
    matchup: raw.matchup,
    commenceTime: raw.commenceTime,
    playerId: String(raw.playerId || ''),
    playerName: String(raw.playerName || ''),
    market: baseKey,
    marketKey: rawKey,
    line: Number(raw.line ?? 0),
    overOdds: Number(raw.overOdds ?? 0),
    underOdds:
      raw.underOdds === null || raw.underOdds === undefined ? null : Number(raw.underOdds),
    isAlt: Boolean(raw.isAlt) || rawKey in ALT_MARKET_BASE,
    updatedAt: raw.updatedAt,
  };
}

const PROPS_MEM_CACHE_KEY = '__statloqPlayerPropsMemCache__';
function getMemCache(): { expiresAt: number; payload: CachedPropsPayload } | null {
  return (globalThis as any)[PROPS_MEM_CACHE_KEY] || null;
}
function setMemCache(val: { expiresAt: number; payload: CachedPropsPayload } | null): void {
  (globalThis as any)[PROPS_MEM_CACHE_KEY] = val;
}
let inFlightPromise: Promise<CachedPropsPayload> | null = null;

async function fetchUpcomingPropsFromFirestore(): Promise<CachedPropsPayload> {
  const nowMs = Date.now();
  const isUpcoming = (p: CachedPlayerProp) => {
    if (!p?.commenceTime) return true;
    const ms = new Date(p.commenceTime).getTime();
    return Number.isFinite(ms) && ms > nowMs;
  };

  // 1a. FASTEST & SAFEST PATH: Read split per-sport snapshots in parallel (avoids 1 MiB cap!)
  try {
    const sportSnaps = await Promise.all(
      PLAYER_PROP_SPORT_SNAPSHOT_NAMES.map(({ name }) => readSnapshot<CachedPlayerProp[]>(name))
    );
    const existing = sportSnaps.filter(
      (s): s is NonNullable<typeof s> => Boolean(s && Array.isArray(s.data))
    );
    if (existing.length > 0) {
      const merged: CachedPlayerProp[] = [];
      let newestIso = '';
      for (const s of existing) {
        if (s.updatedAt && s.updatedAt > newestIso) newestIso = s.updatedAt;
        for (const p of s.data) {
          if (isUpcoming(p)) merged.push(p);
        }
      }
      return {
        props: merged,
        cachedAt: newestIso || new Date(nowMs).toISOString(),
      };
    }
  } catch {
    // Fall through to legacy combined snapshot
  }

  // 1b. Backward-compatible fallback: Read legacy combined `snapshots/player_props`
  try {
    const snap = await readSnapshot<CachedPlayerProp[]>('player_props');
    if (snap && Array.isArray(snap.data)) {
      return {
        props: snap.data.filter(isUpcoming),
        cachedAt: snap.updatedAt || new Date(nowMs).toISOString(),
      };
    }
  } catch {
    // Fall through to legacy query if snapshot is unavailable
  }

  // 2. Fallback: Legacy range query on `player_props` collection
  if (isFirestoreRemoteQuotaCoolingDown()) {
    throw new Error('RESOURCE_EXHAUSTED: Firestore quota cooldown active.');
  }
  assertFirestoreBudget({ reads: 250 }, 'player-props-cache');
  const now = Date.now();
  // Match the 48-hour active slate (only games that have not started yet)
  const minIso = new Date(now).toISOString();
  const maxIso = new Date(now + 48 * 60 * 60 * 1000).toISOString();

  let snapshot;
  try {
    snapshot = await db
      .collection('player_props')
      .where('commenceTime', '>=', minIso)
      .where('commenceTime', '<=', maxIso)
      .orderBy('commenceTime')
      .get();
  } catch (err) {
    if (isFirestoreQuotaExhaustedError(err)) {
      markFirestoreRemoteQuotaExhausted();
    }
    throw err;
  }

  recordFirestoreUsage({ reads: Math.max(1, snapshot.size), source: 'player-props-cache' });

  const props: CachedPlayerProp[] = [];
  snapshot.forEach(doc => {
    props.push(normalizePropDoc(doc.id, doc.data()));
  });

  return {
    props,
    cachedAt: new Date(now).toISOString(),
  };
}

/**
 * Fetch upcoming player_props using a shared 5-minute in-memory server cache backed by the
 * single-document `snapshots/player_props` doc (1 Firestore read max per refresh).
 * Avoids Next.js disk `unstable_cache` so stale slates from prior days can never get pinned in memory.
 */
export async function getCachedUpcomingPlayerProps(): Promise<CachedPropsPayload> {
  const now = Date.now();

  const cached = getMemCache();
  if (cached && cached.expiresAt > now) {
    return cached.payload;
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const payload = await fetchUpcomingPropsFromFirestore();
      setMemCache({
        expiresAt: Date.now() + MEMORY_TTL_MS,
        payload,
      });
      return payload;
    } catch (err) {
      const prev = getMemCache();
      if (prev) {
        return {
          ...prev.payload,
          stale: true,
        };
      }
      throw err;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

export function invalidatePlayerPropsCache(): void {
  setMemCache(null);
  clearSnapshotMemoryCache('player_props');
  for (const { name } of PLAYER_PROP_SPORT_SNAPSHOT_NAMES) {
    clearSnapshotMemoryCache(name);
  }
}
