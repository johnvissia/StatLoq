/**
 * Lightweight browser-side cache + in-flight request deduplicator for
 * `/api/fetch-game-props` so clicking between games or navigating between
 * Player Props and Parlay Builder reuses cached responses within the tab.
 */

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes (matches server CDN cache)

interface CacheEntry {
  expiresAt: number;
  data: any;
}

const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<{ ok: boolean; data: any }>>();

export async function fetchGamePropsCached(
  params: URLSearchParams,
  options?: { bypassCache?: boolean }
): Promise<{ ok: boolean; data: any }> {
  const bypass = Boolean(options?.bypassCache || params.get('force') === 'true');
  const key = params.toString();
  const now = Date.now();

  if (!bypass) {
    const cached = responseCache.get(key);
    if (cached && cached.expiresAt > now) {
      return { ok: true, data: cached.data };
    }
    const pending = inFlightRequests.get(key);
    if (pending) {
      return pending;
    }
  }

  const reqPromise = fetch(`/api/fetch-game-props?${key}`)
    .then(async res => {
      const data = await res.json().catch(() => ({}));
      if (res.ok && !bypass && data?.success !== false) {
        responseCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data });
      }
      return { ok: res.ok, data };
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });

  if (!bypass) {
    inFlightRequests.set(key, reqPromise);
  }

  return reqPromise;
}
