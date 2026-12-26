import { NextRequest, NextResponse } from 'next/server';
import { getOddsProviderChain, buildProviderUrl } from '@/lib/odds-provider';

export const dynamic = 'force-dynamic';

interface AltSpreadRow {
  homePoint: number;
  awayPoint: number;
  awayOdds: number | null;
  homeOdds: number | null;
  book: string;
}

interface AltTotalRow {
  point: number;
  overOdds: number | null;
  underOdds: number | null;
  book: string;
}

interface AltGameLinesPayload {
  eventId: string;
  sport: string;
  provider: string;
  spreads: AltSpreadRow[];
  totals: AltTotalRow[];
}

const ALT_LINES_CACHE = new Map<string, { expiresAt: number; payload: AltGameLinesPayload }>();
const ALT_LINES_NEG_CACHE = new Map<string, number>();
const ALT_LINES_TTL_MS = 10 * 60 * 1000; // 10 minutes per game
const ALT_LINES_NEG_TTL_MS = 2 * 60 * 1000; // 2 minutes for unresolved/unavailable queries
const MAX_CACHE_ENTRIES = 500;

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const IP_RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>();

function getClientIp(request: NextRequest): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function isRateLimited(ip: string, now: number): boolean {
  if (IP_RATE_BUCKETS.size > 1000) {
    for (const [k, v] of IP_RATE_BUCKETS) {
      if (v.resetAt <= now) IP_RATE_BUCKETS.delete(k);
    }
  }
  const bucket = IP_RATE_BUCKETS.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    IP_RATE_BUCKETS.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT_MAX_REQUESTS;
}

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

const SPORT_KEYS: Record<string, string> = {
  NBA: 'basketball_nba',
  NFL: 'americanfootball_nfl',
  EPL: 'soccer_epl',
  NHL: 'icehockey_nhl',
  MLB: 'baseball_mlb',
  NCAAM: 'basketball_ncaab',
};

function normTeam(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function teamMatches(a: string, b: string): boolean {
  const na = normTeam(a);
  const nb = normTeam(b);
  if (!na || !nb) return false;
  if (na.includes(nb) || nb.includes(na)) return true;
  const lastA = a.trim().toLowerCase().split(/\s+/).pop() || '';
  const lastB = b.trim().toLowerCase().split(/\s+/).pop() || '';
  return lastA.length > 2 && lastA === lastB;
}

export async function GET(request: NextRequest) {
  try {
    const now = Date.now();
    if (isRateLimited(getClientIp(request), now)) {
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please try again shortly.' },
        { status: 429 }
      );
    }

    const sp = request.nextUrl.searchParams;
    let eventId = (sp.get('eventId') || '').trim();
    const sport = (sp.get('sport') || 'NBA').toUpperCase().trim();
    const homeTeam = (sp.get('homeTeam') || '').trim();
    const awayTeam = (sp.get('awayTeam') || '').trim();

    if (eventId.length > 100 || homeTeam.length > 64 || awayTeam.length > 64) {
      return NextResponse.json({ success: false, error: 'Invalid query parameters.' }, { status: 400 });
    }
    if (eventId && !/^[a-zA-Z0-9_-]+$/.test(eventId)) {
      return NextResponse.json({ success: false, error: 'Invalid eventId format.' }, { status: 400 });
    }

    const sportKey = SPORT_KEYS[sport];
    if (!sportKey) {
      return NextResponse.json({
        success: true,
        spreads: [],
        totals: [],
        message: `Alternate lines are not available for ${sport}.`,
      });
    }

    const cacheKey = `${sport}:${eventId || `${awayTeam.toLowerCase()}@${homeTeam.toLowerCase()}`}`;
    const cached = ALT_LINES_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return NextResponse.json({ success: true, ...cached.payload });
    }
    const negUntil = ALT_LINES_NEG_CACHE.get(cacheKey);
    if (negUntil && negUntil > now) {
      return NextResponse.json({
        success: true,
        spreads: [],
        totals: [],
        message: 'Alternate lines unavailable.',
      });
    }

    const chain = getOddsProviderChain();
    if (chain.length === 0) {
      return NextResponse.json({ success: false, error: 'Odds provider API key missing.' }, { status: 500 });
    }

    const provider = chain[0];

    // Resolve provider event ID by team names when missing or when using a legacy/ESPN ID
    const needsLookup = !eventId || (provider.provider === 'propline' && !/^\d{5,9}$/.test(eventId));
    if (needsLookup && homeTeam && awayTeam) {
      try {
        const evRes = await fetch(buildProviderUrl(provider, `/sports/${sportKey}/events`), {
          headers: provider.headers,
          cache: 'no-store',
        });
        if (evRes.ok) {
          const evList = await evRes.json();
          if (Array.isArray(evList)) {
            const match = evList.find(
              (e: any) =>
                teamMatches(String(e.home_team || ''), homeTeam) &&
                teamMatches(String(e.away_team || ''), awayTeam)
            );
            if (match?.id) {
              eventId = String(match.id);
            }
          }
        }
      } catch {
        // Continue with original eventId
      }
    }

    if (!eventId) {
      return NextResponse.json({ success: true, spreads: [], totals: [], message: 'Game ID could not be resolved.' });
    }

    const markets = provider.provider === 'propline'
      ? 'spreads,totals,alternate_spreads,alternate_totals'
      : 'alternate_spreads,alternate_totals';

    const url = buildProviderUrl(provider, `/sports/${sportKey}/events/${encodeURIComponent(eventId)}/odds`, {
      regions: 'us',
      markets,
      oddsFormat: 'american',
      ...(provider.provider === 'propline' ? { bookmakers: 'fanduel,draftkings' } : {}),
    });

    const res = await fetch(url, { headers: provider.headers, cache: 'no-store' });
    if (!res.ok) {
      setBoundedCache(ALT_LINES_NEG_CACHE, cacheKey, now + ALT_LINES_NEG_TTL_MS);
      return NextResponse.json({
        success: true,
        eventId,
        sport,
        provider: provider.provider,
        spreads: [],
        totals: [],
        message: `Alternate lines unavailable (HTTP ${res.status}).`,
      });
    }

    const data = await res.json();
    const bookmakers: any[] = Array.isArray(data?.bookmakers) ? data.bookmakers : [];
    const bkPriority = ['fanduel', 'draftkings', 'pinnacle', 'betmgm'];
    const sortedBooks = [...bookmakers].sort((a, b) => {
      const ia = bkPriority.indexOf(a.key);
      const ib = bkPriority.indexOf(b.key);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    const gameHome = String(data?.home_team || homeTeam || '');
    const gameAway = String(data?.away_team || awayTeam || '');

    const spreadMap = new Map<number, AltSpreadRow>();
    const totalMap = new Map<number, AltTotalRow>();

    for (const bk of sortedBooks) {
      const bkTitle = String(bk.title || bk.key || '');
      for (const m of (bk.markets || [])) {
        // Strictly FULL-GAME alternates only (exclude 1Q/1H/team totals!)
        if (m.period) continue;
        if (m.team) continue;
        const isAltKey = m.key === 'alternate_spreads' || m.key === 'alternate_totals';
        const isAltType = m.line_type === 'alternate';
        if (!isAltKey && !isAltType) continue;

        if (m.key === 'spreads' || m.key === 'alternate_spreads') {
          let homeOutcome: any = null;
          let awayOutcome: any = null;
          for (const o of (m.outcomes || [])) {
            const pt = Number(o.point);
            const price = Number(o.price);
            if (!Number.isFinite(pt) || !Number.isFinite(price) || price === 0) continue;
            if (o.side === 'home' || teamMatches(String(o.name || ''), gameHome)) {
              homeOutcome = { pt, price };
            } else if (o.side === 'away' || teamMatches(String(o.name || ''), gameAway)) {
              awayOutcome = { pt, price };
            }
          }
          const homePoint = homeOutcome ? homeOutcome.pt : awayOutcome ? -awayOutcome.pt : null;
          if (homePoint === null) continue;
          // Keep reasonable odds range around the board (-600..+600)
          const hOdds = homeOutcome?.price ?? null;
          const aOdds = awayOutcome?.price ?? null;
          if ((hOdds !== null && (hOdds < -600 || hOdds > 600)) && (aOdds !== null && (aOdds < -600 || aOdds > 600))) {
            continue;
          }
          if (!spreadMap.has(homePoint)) {
            spreadMap.set(homePoint, {
              homePoint,
              awayPoint: -homePoint,
              awayOdds: aOdds,
              homeOdds: hOdds,
              book: bkTitle,
            });
          }
        }

        if (m.key === 'totals' || m.key === 'alternate_totals') {
          const byPt = new Map<number, { over: number | null; under: number | null }>();
          for (const o of (m.outcomes || [])) {
            const pt = Number(o.point);
            const price = Number(o.price);
            if (!Number.isFinite(pt) || !Number.isFinite(price) || price === 0) continue;
            // Filter out quarter/half totals in case a provider omits `period`
            if ((sport === 'NBA' && pt < 175) || (sport === 'NFL' && pt < 25) || (sport === 'NHL' && pt < 3.5)) {
              continue;
            }
            if (!byPt.has(pt)) byPt.set(pt, { over: null, under: null });
            const entry = byPt.get(pt)!;
            if (o.name === 'Over' && entry.over === null) entry.over = price;
            if (o.name === 'Under' && entry.under === null) entry.under = price;
          }
          for (const [pt, entry] of byPt.entries()) {
            const inRange =
              (entry.over !== null && entry.over >= -600 && entry.over <= 600) ||
              (entry.under !== null && entry.under >= -600 && entry.under <= 600);
            if (!inRange) continue;
            if (!totalMap.has(pt)) {
              totalMap.set(pt, {
                point: pt,
                overOdds: entry.over,
                underOdds: entry.under,
                book: bkTitle,
              });
            }
          }
        }
      }
    }

    const spreads = Array.from(spreadMap.values()).sort((a, b) => a.homePoint - b.homePoint);
    const totals = Array.from(totalMap.values()).sort((a, b) => a.point - b.point);

    const payload: AltGameLinesPayload = {
      eventId,
      sport,
      provider: provider.provider,
      spreads,
      totals,
    };

    setBoundedCache(ALT_LINES_CACHE, cacheKey, { expiresAt: now + ALT_LINES_TTL_MS, payload });

    return NextResponse.json(
      { success: true, ...payload },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=300',
        },
      }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'Failed to load alternate lines.' },
      { status: 500 }
    );
  }
}
