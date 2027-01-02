'use client';

import { useState, useEffect, useMemo, type ElementType } from 'react';
import { GameCard } from '@/components/dashboard/game-card';
import { useToast } from '@/hooks/use-toast';
import { useFirestore, useUser } from '@/firebase';
import { useProAccess } from '@/hooks/use-pro-access';
import {
  fetchLiveModelPrediction,
  getCachedLiveModelPrediction,
  getGameMarketSpread,
  getModelEndpoint,
  getPredictionCacheKey,
  type LiveModelPrediction,
} from '@/lib/model-predictions-client';
import {
  buildInjuryFingerprint,
  buildInjurySnapshot,
  dedupePredictions,
  mergePredictionWithLock,
} from '@/lib/prediction-lock';
import { selectPreferredSportsbookOdds } from '@/lib/preferred-odds';
import { useRetroLogos } from '@/context/RetroLogosContext';
import { getConference } from '@/lib/ncaa-conferences';
import { isLiveStateRegression } from '@/lib/live-score-guard';
import { sportIconMap } from '@/lib/team-logos';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
  setDoc,
} from 'firebase/firestore';
import type { Game, SportName, UserBet, UserProfile } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';
import { Loader, Activity, RefreshCw, LayoutGrid } from 'lucide-react';
import { GameDetailModal, type GameLiveUpdate } from '@/components/dashboard/GameDetailModal';
import { useRouter } from 'next/navigation';

const CLIENT_CACHE_TTL_MS = 5 * 60_000; // 5 minutes (server snapshot read is cached & 1 read)
const DASHBOARD_SLATE_STORAGE_KEY = 'statloq_dashboard_slate_v3';
const LOCKED_LINES_STORAGE_KEY = 'statloq_locked_game_lines_v3';
const LEGACY_STORAGE_KEYS = [
  'statloq_dashboard_slate_v1',
  'statloq_locked_game_lines_v1',
  'statloq_dashboard_slate_v2',
  'statloq_locked_game_lines_v2',
];
const USER_META_STORAGE_KEY = 'statloq_user_meta_v1';
const LOCKED_LINE_MAX_AGE_MS = 72 * 60 * 60 * 1000; // keep locked lines 72h

type LeagueFilter =
  | 'All'
  | 'Soccer'
  | Extract<SportName, 'NBA' | 'NCAAM' | 'MLB' | 'NHL' | 'NFL'>;

type LeagueFilterIcon =
  | {
      kind: 'image';
      src: string;
      alt: string;
    }
  | {
      kind: 'component';
      Component: ElementType<{ className?: string }>;
      activeClassName?: string;
      inactiveClassName?: string;
    };

interface LeagueFilterOption {
  id: LeagueFilter;
  label: string;
  icon: LeagueFilterIcon;
}

const LEAGUE_FILTER_OPTIONS: readonly LeagueFilterOption[] = [
  {
    id: 'All',
    label: 'All',
    icon: {
      kind: 'component',
      Component: LayoutGrid,
      activeClassName: 'text-teal-300',
      inactiveClassName: 'text-zinc-400',
    },
  },
  {
    id: 'NBA',
    label: 'NBA',
    icon: {
      kind: 'image',
      src: 'https://a.espncdn.com/i/teamlogos/leagues/500/nba.png',
      alt: 'NBA',
    },
  },
  {
    id: 'NCAAM',
    label: 'NCAAM',
    icon: {
      kind: 'image',
      src: 'https://a.espncdn.com/i/espn/misc_logos/500/ncaa.png',
      alt: 'NCAAM',
    },
  },
  {
    id: 'MLB',
    label: 'MLB',
    icon: {
      kind: 'image',
      src: 'https://a.espncdn.com/i/teamlogos/leagues/500/mlb.png',
      alt: 'MLB',
    },
  },
  {
    id: 'NHL',
    label: 'NHL',
    icon: {
      kind: 'image',
      src: 'https://a.espncdn.com/i/teamlogos/leagues/500/nhl.png',
      alt: 'NHL',
    },
  },
  {
    id: 'NFL',
    label: 'NFL',
    icon: {
      kind: 'image',
      src: 'https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png',
      alt: 'NFL',
    },
  },
  {
    id: 'Soccer',
    label: 'Soccer',
    icon: {
      kind: 'component',
      Component: sportIconMap.Soccer,
      activeClassName: 'text-teal-200',
      inactiveClassName: 'text-zinc-400',
    },
  },
];

interface ClientDashboardCache {
  games: Game[];
  fetchedAt: number;
  serverCachedAt?: string;
}

function clearLegacyDashboardStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of LEGACY_STORAGE_KEYS) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

function hasCompleteMoneyline(odds?: Game['odds']): boolean {
  return Boolean(odds && (odds.moneyline?.home !== 0 || odds.moneyline?.away !== 0));
}

interface StoredLockedLine {
  odds?: Game['odds'];
  allOdds?: Game['allOdds'];
  oddsApiId?: string;
  startTime: string;
  lockedAt: number;
}

interface ClientUserMetaCache {
  uid: string;
  favoriteTeams: string[];
  favoriteLeagues: string[];
  activeBetGameIds: string[];
  fetchedAt: number;
}

let clientDashboardCache: ClientDashboardCache | null = null;
let clientDashboardInFlight: Promise<Game[]> | null = null;
let clientUserMetaCache: ClientUserMetaCache | null = null;

function readLockedLinesStore(): Record<string, StoredLockedLine> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCKED_LINES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredLockedLine>;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const clean: Record<string, StoredLockedLine> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const startMs = new Date(v?.startTime || 0).getTime();
      if (
        v &&
        hasCompleteMoneyline(v.odds) &&
        (!Number.isFinite(startMs) || now - startMs <= LOCKED_LINE_MAX_AGE_MS)
      ) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function getGameLineKey(g: Game): string {
  const home = (g.homeTeam?.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const away = (g.awayTeam?.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const day = (g.startTime || '').slice(0, 10);
  return `${g.sport}:${away}:${home}:${day}`;
}

/**
 * Cache discovered lines in localStorage as a fallback when a game is live/final
 * or missing complete odds from the server. Pre-game lines always accept fresh
 * server odds so line moves stay synced with Model Rankings.
 */
function mergeAndLockGameLines(incoming: Game[]): Game[] {
  const store = readLockedLinesStore();
  let dirty = false;
  const now = Date.now();

  const merged = incoming.map(rawGame => {
    const preferredBook =
      Array.isArray(rawGame.allOdds) && rawGame.allOdds.length > 1
        ? selectPreferredSportsbookOdds(rawGame.allOdds)
        : undefined;
    const game =
      preferredBook?.odds && preferredBook.odds.spread?.points !== rawGame.odds?.spread?.points
        ? { ...rawGame, odds: preferredBook.odds }
        : rawGame;

    const key = getGameLineKey(game);
    const locked = store[key] || (game.id ? store[`id:${game.id}`] : undefined);
    const incomingComplete = hasCompleteMoneyline(game.odds);
    const isStartedOrFinal =
      game.statusState === 'in' || game.statusState === 'post' || Boolean(game.completed);

    // Always keep the closing/cached line for live/final games or when server odds are incomplete
    if (locked && hasCompleteMoneyline(locked.odds) && (!incomingComplete || isStartedOrFinal)) {
      return {
        ...game,
        odds: locked.odds || game.odds,
        allOdds: locked.allOdds && locked.allOdds.length > 0 ? locked.allOdds : game.allOdds,
        oddsApiId: locked.oddsApiId || game.oddsApiId,
      };
    }

    // For pre-game games with complete server odds, prefer the fresh line and update the cache
    if (incomingComplete) {
      const entry: StoredLockedLine = {
        odds: game.odds,
        allOdds: game.allOdds,
        oddsApiId: game.oddsApiId,
        startTime: game.startTime,
        lockedAt: now,
      };
      store[key] = entry;
      if (game.id) store[`id:${game.id}`] = entry;
      dirty = true;
    }
    return game;
  });

  if (dirty && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCKED_LINES_STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Ignore storage quota errors
    }
  }
  return merged;
}

function mergeMonotonicLiveState(existingGames: Game[], incomingGames: Game[]): Game[] {
  if (existingGames.length === 0) return incomingGames;
  const byId = new Map<string, Game>();
  for (const g of existingGames) {
    if (g.id) byId.set(g.id, g);
  }
  return incomingGames.map(next => {
    const prev = next.id ? byId.get(next.id) : undefined;
    if (!prev || !isLiveStateRegression(prev, next)) return next;
    return {
      ...next,
      liveScore: prev.liveScore,
      statusDetail: prev.statusDetail,
      statusState: prev.statusState,
      completed: prev.completed,
    };
  });
}

function stripModelPredictionsForStorage(games: Game[]): Game[] {
  return games.map(g => {
    if (!('modelPrediction' in g) || g.modelPrediction === undefined) return g;
    const { modelPrediction: _hidden, ...rest } = g;
    return rest;
  });
}

function readPersistedDashboardCache(): ClientDashboardCache | null {
  clearLegacyDashboardStorage();
  if (typeof window === 'undefined') return clientDashboardCache;
  try {
    const raw = window.localStorage.getItem(DASHBOARD_SLATE_STORAGE_KEY);
    if (!raw) return clientDashboardCache;
    const parsed = JSON.parse(raw) as Partial<ClientDashboardCache>;
    if (!Array.isArray(parsed?.games) || typeof parsed?.fetchedAt !== 'number') {
      return clientDashboardCache;
    }
    const storedGames = mergeAndLockGameLines(parsed.games);
    if (clientDashboardCache) {
      // Never let an older localStorage snapshot overwrite newer in-memory scores
      const merged = mergeMonotonicLiveState(storedGames, clientDashboardCache.games);
      clientDashboardCache = { ...clientDashboardCache, games: merged };
      return clientDashboardCache;
    }
    clientDashboardCache = { games: storedGames, fetchedAt: parsed.fetchedAt, serverCachedAt: parsed.serverCachedAt };
    return clientDashboardCache;
  } catch {
    return clientDashboardCache;
  }
}

function persistDashboardCache(cache: ClientDashboardCache): void {
  const mergedGames = clientDashboardCache
    ? mergeMonotonicLiveState(clientDashboardCache.games, cache.games)
    : cache.games;
  const nextCache: ClientDashboardCache = { ...cache, games: mergedGames };
  clientDashboardCache = nextCache;
  if (typeof window === 'undefined') return;
  try {
    // Strip Pro modelPrediction before persisting to shared localStorage, while keeping
    // live scores & game statuses fresh for ALL users (including Pro users).
    const storageCache: ClientDashboardCache = {
      ...nextCache,
      games: stripModelPredictionsForStorage(nextCache.games),
    };
    window.localStorage.setItem(DASHBOARD_SLATE_STORAGE_KEY, JSON.stringify(storageCache));
  } catch {
    // Ignore storage quota errors
  }
}

function readPersistedUserMeta(uid: string): ClientUserMetaCache | null {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(USER_META_STORAGE_KEY);
      if (!raw) {
        clientUserMetaCache = null;
        return null;
      }
      const parsed = JSON.parse(raw) as ClientUserMetaCache;
      if (parsed?.uid === uid && typeof parsed.fetchedAt === 'number') {
        clientUserMetaCache = parsed;
        return parsed;
      }
    } catch {
      // Ignore
    }
  }
  if (clientUserMetaCache && clientUserMetaCache.uid === uid) return clientUserMetaCache;
  return null;
}

function persistUserMeta(meta: ClientUserMetaCache): void {
  clientUserMetaCache = meta;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(USER_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore
  }
}

async function fetchDashboardGamesCached(idToken?: string | null): Promise<ClientDashboardCache> {
  if (!idToken && clientDashboardInFlight) return clientDashboardInFlight.then(games => ({
    games,
    fetchedAt: clientDashboardCache?.fetchedAt || Date.now(),
    serverCachedAt: clientDashboardCache?.serverCachedAt,
  }));

  const headers: Record<string, string> = idToken ? { Authorization: `Bearer ${idToken}` } : {};
  const req = fetch('/api/dashboard', { cache: 'no-store', headers })
    .then(async res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const rawGames: Game[] = Array.isArray(data?.games) ? data.games : [];
      const games = mergeAndLockGameLines(rawGames);
      const cache: ClientDashboardCache = {
        games,
        fetchedAt: Date.now(),
        serverCachedAt: typeof data?.cachedAt === 'string' ? data.cachedAt : undefined,
      };
      // Persist monotonically merged live scores (modelPrediction stripped before writing to disk)
      persistDashboardCache(cache);
      return clientDashboardCache?.games || games;
    })
    .finally(() => {
      if (!idToken) clientDashboardInFlight = null;
    });
  if (!idToken) clientDashboardInFlight = req;
  const games = await req;
  return {
    games,
    fetchedAt: clientDashboardCache?.fetchedAt || Date.now(),
    serverCachedAt: clientDashboardCache?.serverCachedAt,
  };
}

function formatRelativeAge(iso?: string): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function extractActiveBetGameIds(bets: UserBet[]): string[] {
  const gameIds = new Set<string>();
  bets.forEach(bet => {
    if (bet.betType === 'parlay' && Array.isArray(bet.legs)) {
      bet.legs.forEach(leg => {
        if (leg.gameId) gameIds.add(leg.gameId);
      });
    } else if (bet.gameId) {
      if (bet.gameId.includes(',')) {
        bet.gameId.split(',').forEach(id => {
          if (id) gameIds.add(id);
        });
      } else {
        gameIds.add(bet.gameId);
      }
    }
  });
  return Array.from(gameIds);
}

const DASHBOARD_SPORT_ORDER: Partial<Record<SportName, number>> = {
  NFL: 1,
  NBA: 2,
  NCAAM: 3,
  EPL: 4,
  UCL: 5,
  LALIGA: 6,
  BUNDESLIGA: 7,
  'SERIE A': 8,
  'LIGUE 1': 9,
  MLB: 10,
  NHL: 99,
};

export default function DashboardPage() {
  const [selectedCategory, setSelectedCategory] = useState<LeagueFilter>('All');
  const [selectedConference, setSelectedConference] = useState('All');
  const [selectedSoccerLeague, setSelectedSoccerLeague] = useState('All');
  const [selectedGame, setSelectedGame] = useState<Game | null>(null);
  const [selectedDateOffset, setSelectedDateOffset] = useState(0);

  // Seed directly from module-level client memory cache for instant repeat navigation
  const [mergedGames, setMergedGames] = useState<Game[]>(() => clientDashboardCache?.games || []);
  const [isLoadingGames, setIsLoadingGames] = useState<boolean>(() => !clientDashboardCache);
  const [isRefreshingGames, setIsRefreshingGames] = useState<boolean>(false);
  const [serverCachedAt, setServerCachedAt] = useState<string | undefined>(
    () => clientDashboardCache?.serverCachedAt
  );
  const [liveModelPreds, setLiveModelPreds] = useState<Record<string, LiveModelPrediction>>({});
  const [lockedModelPreds, setLockedModelPreds] = useState<Record<string, any>>({});
  const [lockedPredsLoaded, setLockedPredsLoaded] = useState<boolean>(false);

  const [favoriteTeams, setFavoriteTeams] = useState<string[]>(() => clientUserMetaCache?.favoriteTeams || []);
  const [profileFavoriteLeagues, setProfileFavoriteLeagues] = useState<string[] | null>(
    () => (Array.isArray(clientUserMetaCache?.favoriteLeagues) ? clientUserMetaCache!.favoriteLeagues : null)
  );
  const [activeBetGameIdsArray, setActiveBetGameIdsArray] = useState<string[]>(
    () => clientUserMetaCache?.activeBetGameIds || []
  );
  const [localFavoriteLeagues, setLocalFavoriteLeagues] = useState<string[]>([]);

  const firestore = useFirestore();
  const { user, isUserLoading } = useUser();
  const { isPro, isLoading: isProLoading } = useProAccess();
  const { getTeamLogo } = useRetroLogos();
  const router = useRouter();
  const { toast } = useToast();

  const dateOptions = useMemo(() => {
    const options = [];
    for (let i = -1; i <= 1; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      const shortDate = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const label = i === 0 ? 'Today' : shortDate;
      options.push({
        offset: i,
        label,
        dayName: d.toLocaleDateString('en-US', { weekday: 'short' }),
        dateNum: d.getDate(),
        fullDate: d.toLocaleDateString('en-CA'),
      });
    }
    return options;
  }, []);

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.push('/login');
    }
  }, [user, isUserLoading, router]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('statloq_favorite_leagues');
      if (saved) {
        setLocalFavoriteLeagues(JSON.parse(saved));
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Load shared dashboard slate from localStorage first (instant render + locked lines).
  // Uses a 60s refresh window when a game should be live (0 Firestore reads on server!),
  // and 15m otherwise.
  useEffect(() => {
    let cancelled = false;
    const now = Date.now();
    const persisted = readPersistedDashboardCache();
    const hasActiveGame = Boolean(
      persisted?.games?.some(g => {
        if (g.completed || g.statusState === 'post') return false;
        const startMs = new Date(g.startTime || '').getTime();
        return Number.isFinite(startMs) && startMs <= now + 5 * 60_000 && now - startMs <= 4.5 * 60 * 60_000;
      })
    );
    const effectiveTtl = hasActiveGame ? 60_000 : CLIENT_CACHE_TTL_MS;
    const isFresh = persisted && now - persisted.fetchedAt < effectiveTtl;

    if (persisted) {
      setMergedGames(persisted.games);
      setServerCachedAt(persisted.serverCachedAt);
      setIsLoadingGames(false);
    }

    if (isFresh) return;
    // Wait for auth/Pro status so Pro users don't fire a redundant public CDN fetch first
    if (isUserLoading || isProLoading) return;

    if (!persisted) {
      setIsLoadingGames(true);
    }

    // When verified Pro, fetch with ID token so server returns `modelPrediction`
    (isPro && user ? user.getIdToken().catch(() => null) : Promise.resolve(null))
      .then(token => fetchDashboardGamesCached(token))
      .then(cache => {
        if (!cancelled) {
          setMergedGames(prev => mergeMonotonicLiveState(prev, cache.games));
          setServerCachedAt(cache.serverCachedAt);
        }
      })
      .catch(() => {
        // Keep any cached games displayed on transient failure
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingGames(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isPro, isProLoading, isUserLoading, user]);

  // If user becomes verified Pro while viewing cached public slate, fetch Pro payload once
  useEffect(() => {
    if (!isPro || !user) return;
    let cancelled = false;
    user
      .getIdToken()
      .then(token => fetchDashboardGamesCached(token))
      .then(cache => {
        if (!cancelled) {
          setMergedGames(prev => mergeMonotonicLiveState(prev, cache.games));
          setServerCachedAt(cache.serverCachedAt);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isPro, user]);

  // Sync saved/frozen model predictions from /api/model-data so Games tab matches Model Rankings 1:1
  useEffect(() => {
    if (isUserLoading || isProLoading) return;
    if (!isPro || !user) {
      setLockedModelPreds({});
      setLockedPredsLoaded(true);
      return;
    }
    let cancelled = false;
    setLockedPredsLoaded(false);
    user
      .getIdToken()
      .then(token =>
        fetch('/api/model-data', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
      )
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled) return;
        const rawPreds: any[] = dedupePredictions(Array.isArray(d?.predictions) ? d.predictions : []);
        const map: Record<string, any> = {};
        for (const p of rawPreds) {
          const gid = String(p.gameId || p.id || '').replace(/^[A-Z]+_/, '').trim();
          if (gid) map[gid] = p;
        }
        setLockedModelPreds(map);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLockedPredsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isPro, isProLoading, isUserLoading, user]);

  const hasLiveWindow = useMemo(() => {
    const now = Date.now();
    return mergedGames.some(g => {
      if (g.completed || g.statusState === 'post') return false;
      if (g.statusState === 'in') return true;
      const startMs = new Date(g.startTime || '').getTime();
      return Number.isFinite(startMs) && startMs <= now + 5 * 60_000 && now - startMs <= 4.5 * 60 * 60_000;
    });
  }, [mergedGames]);

  // Auto-poll live scores every 30s while games are active & tab is visible (0 Firestore reads)
  useEffect(() => {
    if (isUserLoading || isProLoading || !hasLiveWindow) return;

    let cancelled = false;
    const poll = () => {
      if (cancelled || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) return;
      (isPro && user ? user.getIdToken().catch(() => null) : Promise.resolve(null))
        .then(token => fetchDashboardGamesCached(token))
        .then(cache => {
          if (!cancelled) {
            setMergedGames(prev => mergeMonotonicLiveState(prev, cache.games));
            setServerCachedAt(cache.serverCachedAt);
          }
        })
        .catch(() => {});
    };

    const intervalId = window.setInterval(poll, 30_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        const lastFetched = clientDashboardCache?.fetchedAt ?? 0;
        if (Date.now() - lastFetched >= 20_000) poll();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hasLiveWindow, isPro, isProLoading, isUserLoading, user]);

  // Sync fresher live boxscore status/score from an open GameDetailModal straight to its card
  const handleModalLiveUpdate = (patch: GameLiveUpdate) => {
    setMergedGames(prev => {
      let changed = false;
      const next = prev.map(g => {
        if (g.id !== patch.id) return g;
        if (isLiveStateRegression(g, patch)) return g;
        if (
          g.statusState === patch.statusState &&
          g.statusDetail === patch.statusDetail &&
          g.liveScore?.home === patch.liveScore.home &&
          g.liveScore?.away === patch.liveScore.away
        ) {
          return g;
        }
        changed = true;
        return {
          ...g,
          statusState: patch.statusState ?? g.statusState,
          statusDetail: patch.statusDetail ?? g.statusDetail,
          completed: patch.completed ?? g.completed,
          liveScore: patch.liveScore,
        };
      });
      if (changed && clientDashboardCache) {
        persistDashboardCache({ ...clientDashboardCache, games: next });
      }
      return changed ? next : prev;
    });
  };

  const handleManualRefresh = () => {
    if (isRefreshingGames) return;
    setIsRefreshingGames(true);
    (isPro && user ? user.getIdToken().catch(() => null) : Promise.resolve(null))
      .then(token => fetchDashboardGamesCached(token))
      .then(cache => {
        setMergedGames(prev => mergeMonotonicLiveState(prev, cache.games));
        setServerCachedAt(cache.serverCachedAt);
      })
      .catch(() => {
        toast({
          title: 'Refresh failed',
          description: 'Could not reload latest odds right now.',
          variant: 'destructive',
        });
      })
      .finally(() => setIsRefreshingGames(false));
  };

  // Load lightweight user-specific metadata separately (cached 15m in localStorage, strict .limit(10) on pending bets, no onSnapshot)
  useEffect(() => {
    if (!user || !firestore) return;

    const now = Date.now();
    const cachedMeta = readPersistedUserMeta(user.uid);
    if (cachedMeta) {
      setFavoriteTeams(cachedMeta.favoriteTeams);
      setProfileFavoriteLeagues(cachedMeta.favoriteLeagues);
      setActiveBetGameIdsArray(cachedMeta.activeBetGameIds);
      if (now - cachedMeta.fetchedAt < CLIENT_CACHE_TTL_MS) {
        return;
      }
    }

    let cancelled = false;

    const userDocPromise = getDoc(doc(firestore, 'users', user.uid))
      .then(snap => (snap.exists() ? (snap.data() as UserProfile) : null))
      .catch(() => null);

    const pendingBetsPromise = getDocs(
      query(
        collection(firestore, 'users', user.uid, 'bets'),
        where('status', '==', 'pending'),
        limit(10)
      )
    )
      .then(snap => snap.docs.map(d => ({ ...(d.data() as UserBet), id: d.id })))
      .catch(() => [] as UserBet[]);

    Promise.all([userDocPromise, pendingBetsPromise]).then(([profile, pendingBets]) => {
      if (cancelled) return;
      const favTeams = profile?.favoriteTeams || [];
      const favLeagues = Array.isArray(profile?.favoriteLeagues) ? profile.favoriteLeagues : [];
      const betGameIds = extractActiveBetGameIds(pendingBets);

      persistUserMeta({
        uid: user.uid,
        favoriteTeams: favTeams,
        favoriteLeagues: favLeagues,
        activeBetGameIds: betGameIds,
        fetchedAt: Date.now(),
      });

      setFavoriteTeams(favTeams);
      setProfileFavoriteLeagues(favLeagues);
      setLocalFavoriteLeagues(favLeagues);
      try {
        localStorage.setItem('statloq_favorite_leagues', JSON.stringify(favLeagues));
      } catch {
        // Ignore storage errors
      }
      setActiveBetGameIdsArray(betGameIds);
    });

    return () => {
      cancelled = true;
    };
  }, [user, firestore]);

  const activeBetGameIds = useMemo(() => new Set(activeBetGameIdsArray), [activeBetGameIdsArray]);

  const SOCCER_LEAGUES = useMemo(() => ['EPL', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1'], []);

  const favoriteLeagues = useMemo(
    () => (profileFavoriteLeagues !== null ? profileFavoriteLeagues : localFavoriteLeagues),
    [profileFavoriteLeagues, localFavoriteLeagues]
  );

  const isLeagueFavorited = (league: string): boolean => {
    if (league === 'Soccer') {
      return favoriteLeagues.includes('Soccer') || SOCCER_LEAGUES.some(s => favoriteLeagues.includes(s));
    }
    return favoriteLeagues.includes(league) || (SOCCER_LEAGUES.includes(league) && favoriteLeagues.includes('Soccer'));
  };

  const handleToggleFavoriteLeague = async (league: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const isCurrentlyFavorite = isLeagueFavorited(league);
    let updated: string[];
    if (league === 'Soccer') {
      updated = isCurrentlyFavorite
        ? favoriteLeagues.filter(l => l !== 'Soccer' && !SOCCER_LEAGUES.includes(l))
        : Array.from(new Set([...favoriteLeagues.filter(l => l !== 'Soccer'), ...SOCCER_LEAGUES]));
    } else if (isCurrentlyFavorite) {
      // If 'Soccer' was previously saved as a wildcard, expand it to the remaining soccer leagues
      const base =
        SOCCER_LEAGUES.includes(league) && favoriteLeagues.includes('Soccer')
          ? Array.from(new Set([...favoriteLeagues.filter(l => l !== 'Soccer'), ...SOCCER_LEAGUES]))
          : favoriteLeagues;
      updated = base.filter(l => l !== league);
    } else {
      updated = Array.from(new Set([...favoriteLeagues, league]));
    }

    setLocalFavoriteLeagues(updated);
    setProfileFavoriteLeagues(updated);
    if (user) {
      persistUserMeta({
        uid: user.uid,
        favoriteTeams,
        favoriteLeagues: updated,
        activeBetGameIds: activeBetGameIdsArray,
        fetchedAt: Date.now(),
      });
    }

    try {
      localStorage.setItem('statloq_favorite_leagues', JSON.stringify(updated));
    } catch {
      // Ignore storage errors
    }

    toast({
      title: isCurrentlyFavorite ? 'Removed from Favorites' : 'Added to Favorites',
      description: isCurrentlyFavorite
        ? `${league} removed from your favorite leagues.`
        : `${league} is now in your favorite leagues!`,
    });

    if (user && firestore) {
      try {
        const userRef = doc(firestore, 'users', user.uid);
        await setDoc(userRef, { favoriteLeagues: updated }, { merge: true });
      } catch (err) {
        console.warn('Failed to update favoriteLeagues in Firestore:', err);
      }
    }
  };

  const filteredAndSortedGames = useMemo(() => {
    const now = new Date();
    const staleCutoff = now.getTime() - 12 * 60 * 60 * 1000;
    const selectedDay = dateOptions.find(o => o.offset === selectedDateOffset);
    const todayStr = now.toLocaleDateString('en-CA');

    return mergedGames
      .filter(game => {
        if (selectedCategory !== 'All') {
          if (selectedCategory === 'Soccer') {
            if (!['EPL', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1'].includes(game.sport)) return false;
            if (selectedSoccerLeague !== 'All' && game.sport !== selectedSoccerLeague) return false;
          } else if (game.sport !== selectedCategory) {
            return false;
          }
        }

        // Only show Power Conference NCAAM games everywhere — disregard non-power matchups
        if (game.sport === 'NCAAM') {
          const homeConf = game.homeTeam.conference || getConference(game.homeTeam.name);
          const awayConf = game.awayTeam.conference || getConference(game.awayTeam.name);
          if (!homeConf && !awayConf) {
            return false;
          }
          if (selectedCategory === 'NCAAM' && selectedConference !== 'All') {
            if (homeConf !== selectedConference && awayConf !== selectedConference) {
              return false;
            }
          }
        }

        const gameDate = new Date(game.startTime);
        const gameDateStr = gameDate.toLocaleDateString('en-CA');
        if (selectedDay && gameDateStr !== selectedDay.fullDate) {
          return false;
        }

        if (game.statusState === 'in') return true;
        if (selectedDateOffset === 0 && gameDate.getTime() < staleCutoff) return false;

        return true;
      })
      .sort((a, b) => {
        const isFavA =
          isLeagueFavorited(a.sport) ||
          favoriteTeams.includes(a.homeTeam.name) ||
          favoriteTeams.includes(a.awayTeam.name);
        const isPriorityFavA = isFavA && new Date(a.startTime).toLocaleDateString('en-CA') === todayStr;

        const isFavB =
          isLeagueFavorited(b.sport) ||
          favoriteTeams.includes(b.homeTeam.name) ||
          favoriteTeams.includes(b.awayTeam.name);
        const isPriorityFavB = isFavB && new Date(b.startTime).toLocaleDateString('en-CA') === todayStr;

        if (isPriorityFavA !== isPriorityFavB) return isPriorityFavA ? -1 : 1;

        const aHasBet = !!a.oddsApiId && activeBetGameIds.has(a.oddsApiId);
        const bHasBet = !!b.oddsApiId && activeBetGameIds.has(b.oddsApiId);
        if (aHasBet !== bHasBet) return aHasBet ? -1 : 1;

        const statusOrder: Record<string, number> = { in: 1, pre: 2, post: 3 };
        const aStatus = a.statusState ?? 'pre';
        const bStatus = b.statusState ?? 'pre';
        const aOrder = statusOrder[aStatus] || 4;
        const bOrder = statusOrder[bStatus] || 4;
        if (aOrder !== bOrder) return aOrder - bOrder;

        if (aStatus === 'post') {
          return new Date(b.startTime).getTime() - new Date(a.startTime).getTime();
        }
        return new Date(a.startTime).getTime() - new Date(b.startTime).getTime();
      })
      .map(game => {
        const homeLogo = getTeamLogo(game.homeTeam.name, game.sport, game.homeTeam.logo);
        const awayLogo = getTeamLogo(game.awayTeam.name, game.sport, game.awayTeam.logo);
        const cachedLockedPred = isPro
          ? lockedModelPreds[game.id] ||
            (game.oddsApiId ? lockedModelPreds[game.oddsApiId] : undefined)
          : undefined;
        const gameTimeMs = new Date(game.startTime).getTime();
        const isLockedWindow =
          Number.isFinite(gameTimeMs) &&
          (gameTimeMs - Date.now() <= 15 * 60 * 1000 ||
            game.statusState === 'in' ||
            game.statusState === 'post');
        const isSoccerSport =
          (game.sport || '').toUpperCase() === 'EPL' || (game.sport || '').toUpperCase() === 'UCL';
        const hasValidCachedPred = Boolean(
          cachedLockedPred &&
            (isSoccerSport ||
              (cachedLockedPred.marketSpread !== null &&
                cachedLockedPred.marketSpread !== undefined &&
                !(cachedLockedPred.marketSpread === 0 && cachedLockedPred.spreadSource === 'Consensus')))
        );
        const isCachedLocked = Boolean(
          cachedLockedPred &&
            (hasValidCachedPred ||
              cachedLockedPred.isFrozen === true ||
              cachedLockedPred.status === 'graded' ||
              isLockedWindow)
        );
        const gameMarketSpread = getGameMarketSpread(game);
        const hasRealLine = isSoccerSport || gameMarketSpread !== null;

        const spreadKey = getPredictionCacheKey(game);
        const livePred =
          isPro && lockedPredsLoaded && game.statusState === 'pre' && !isCachedLocked && hasRealLine
            ? liveModelPreds[spreadKey] || getCachedLiveModelPrediction(game)
            : null;

        let nextModelPrediction = game.modelPrediction;
        if (!hasRealLine) {
          nextModelPrediction = undefined;
        } else if (isCachedLocked && cachedLockedPred) {
          const cachedMarketMissing =
            !isSoccerSport &&
            (cachedLockedPred.marketSpread === null ||
              cachedLockedPred.marketSpread === undefined ||
              (cachedLockedPred.marketSpread === 0 && cachedLockedPred.spreadSource === 'Consensus'));
          nextModelPrediction = cachedMarketMissing
            ? undefined
            : {
                recommendedSide: cachedLockedPred.recommendedSide ?? undefined,
                projectedSpread: cachedLockedPred.projectedSpread,
                betSignal: cachedLockedPred.betSignal,
                zScore: cachedLockedPred.zScore,
              };
        } else if (livePred) {
          if (cachedLockedPred && cachedLockedPred.recommendedSide && livePred.raw?.prediction) {
            const liveInjSnap = buildInjurySnapshot(
              livePred.raw.injuries,
              game.homeTeam.name,
              game.awayTeam.name
            );
            const liveInjFp = buildInjuryFingerprint(liveInjSnap);
            const { record: merged } = mergePredictionWithLock(cachedLockedPred, {
              ...livePred.raw.prediction,
              homeTeam: game.homeTeam.name,
              awayTeam: game.awayTeam.name,
              injurySnapshot: liveInjSnap,
              injuryFingerprint: liveInjFp,
            });
            nextModelPrediction = {
              recommendedSide: merged.recommendedSide ?? undefined,
              projectedSpread: merged.projectedSpread,
              betSignal: merged.betSignal,
              zScore: merged.zScore,
            };
          } else {
            nextModelPrediction = {
              recommendedSide: livePred.recommendedSide ?? undefined,
              projectedSpread: livePred.projectedSpread,
              betSignal: livePred.betSignal,
              zScore: livePred.zScore,
            };
          }
        }

        if (
          homeLogo === game.homeTeam.logo &&
          awayLogo === game.awayTeam.logo &&
          nextModelPrediction === game.modelPrediction
        ) {
          return game;
        }
        return {
          ...game,
          modelPrediction: nextModelPrediction,
          homeTeam: { ...game.homeTeam, logo: homeLogo },
          awayTeam: { ...game.awayTeam, logo: awayLogo },
        };
      });
  }, [
    mergedGames,
    selectedCategory,
    selectedConference,
    selectedSoccerLeague,
    activeBetGameIds,
    favoriteTeams,
    favoriteLeagues,
    selectedDateOffset,
    dateOptions,
    getTeamLogo,
    isPro,
    liveModelPreds,
    lockedModelPreds,
    lockedPredsLoaded,
  ]);

  // Keep Games tab 100% synced with Model Rankings by fetching live model predictions for visible pre-game rows
  const visiblePreGameKey = useMemo(
    () =>
      filteredAndSortedGames
        .filter(g => {
          if (g.statusState !== 'pre' || !getModelEndpoint(g.sport)) return false;
          const s = (g.sport || '').toUpperCase();
          return s === 'EPL' || s === 'UCL' || getGameMarketSpread(g) !== null;
        })
        .map(g => `${g.id}:${getGameMarketSpread(g) ?? 'null'}`)
        .join('|'),
    [filteredAndSortedGames]
  );

  useEffect(() => {
    if (!isPro || !user || !lockedPredsLoaded) return;
    const targets = filteredAndSortedGames.filter(g => {
      if (g.statusState !== 'pre' || !getModelEndpoint(g.sport)) return false;
      const s = (g.sport || '').toUpperCase();
      if (s !== 'EPL' && s !== 'UCL' && getGameMarketSpread(g) === null) return false;
      const cachedLocked =
        lockedModelPreds[g.id] || (g.oddsApiId ? lockedModelPreds[g.oddsApiId] : undefined);
      const startMs = new Date(g.startTime).getTime();
      const isLockedWindow = Number.isFinite(startMs) && startMs - Date.now() <= 15 * 60 * 1000;
      const isSoccerGame =
        (g.sport || '').toUpperCase() === 'EPL' || (g.sport || '').toUpperCase() === 'UCL';
      const hasValidCachedLine = Boolean(
        cachedLocked &&
          (isSoccerGame ||
            (cachedLocked.marketSpread !== null &&
              cachedLocked.marketSpread !== undefined &&
              !(cachedLocked.marketSpread === 0 && cachedLocked.spreadSource === 'Consensus')))
      );
      if (
        cachedLocked &&
        (hasValidCachedLine ||
          cachedLocked.isFrozen === true ||
          cachedLocked.status === 'graded' ||
          isLockedWindow)
      ) {
        return false;
      }
      return !getCachedLiveModelPrediction(g);
    });
    if (targets.length === 0) return;

    let cancelled = false;
    user
      .getIdToken()
      .then(async token => {
        if (!token || cancelled) return;
        const CONCURRENCY = 6;
        for (let i = 0; i < targets.length; i += CONCURRENCY) {
          if (cancelled) break;
          const batch = targets.slice(i, i + CONCURRENCY);
          const results = await Promise.all(
            batch.map(async game => {
              const pred = await fetchLiveModelPrediction({ game, idToken: token });
              return pred ? ([getPredictionCacheKey(game), pred] as const) : null;
            })
          );
          if (cancelled) break;
          const patch: Record<string, LiveModelPrediction> = {};
          for (const entry of results) {
            if (entry) patch[entry[0]] = entry[1];
          }
          if (Object.keys(patch).length > 0) {
            setLiveModelPreds(prev => ({ ...prev, ...patch }));
          }
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPro, user, lockedPredsLoaded, visiblePreGameKey]);

  const groupedGames = useMemo(() => {
    const groups: Record<string, Game[]> = {};
    filteredAndSortedGames.forEach(game => {
      if (!groups[game.sport]) groups[game.sport] = [];
      groups[game.sport].push(game);
    });
    return Object.entries(groups).sort(([a], [b]) => {
      const rankA = DASHBOARD_SPORT_ORDER[a.toUpperCase() as SportName] ?? 50;
      const rankB = DASHBOARD_SPORT_ORDER[b.toUpperCase() as SportName] ?? 50;
      if (rankA !== rankB) return rankA - rankB;
      return a.localeCompare(b);
    });
  }, [filteredAndSortedGames]);

  useEffect(() => {
    if (selectedGame) {
      const refreshed = filteredAndSortedGames.find(g => g.id === selectedGame.id);
      if (refreshed && refreshed !== selectedGame) {
        setSelectedGame(refreshed);
      }
    }
  }, [filteredAndSortedGames, selectedGame]);

  if (isUserLoading || !user) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 text-center h-64">
        <Loader className="h-12 w-12 animate-spin text-brand-500" />
        <h2 className="text-xl font-semibold text-foreground">Redirecting to login...</h2>
        <p className="text-muted-foreground">Please log in to view the dashboard.</p>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-6 -mx-0.5 sm:mx-0 w-auto sm:w-full">
        {/* Single Clean Toolbar: Sport Tabs (Left) + Inline Date Switcher (Right) */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-0 sm:gap-3 pb-1 sm:pb-4 border-b border-white/[0.08] min-w-0">
          {/* Mobile (< 640px): FanDuel-style square icon tiles */}
          <div
            role="tablist"
            aria-label="Filter games by league"
            className="sm:hidden -mx-2.5 flex items-center gap-2 overflow-x-auto px-2.5 py-2 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
          >
            {LEAGUE_FILTER_OPTIONS.map(option => {
              const isSelected = selectedCategory === option.id;

              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedCategory(option.id)}
                  className={`min-w-[68px] h-[68px] shrink-0 flex flex-col items-center justify-center gap-1.5 rounded-xl border transition-all active:scale-95 cursor-pointer ${
                    isSelected
                      ? 'bg-teal-500/15 border-teal-400/60 text-white shadow-[0_0_12px_rgba(45,212,191,0.15)]'
                      : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:bg-white/[0.08]'
                  }`}
                >
                  {option.icon.kind === 'image' ? (
                    <img
                      src={option.icon.src}
                      alt={option.icon.alt}
                      className={`w-6 h-6 object-contain shrink-0 transition-opacity ${
                        isSelected ? 'opacity-100' : 'opacity-80'
                      }`}
                    />
                  ) : (
                    <option.icon.Component
                      className={`w-6 h-6 shrink-0 ${
                        isSelected ? option.icon.activeClassName : option.icon.inactiveClassName
                      }`}
                    />
                  )}
                  <span className="text-[11px] font-medium leading-none tracking-tight whitespace-nowrap">
                    {option.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Desktop (sm+): Existing pill bar */}
          <div className="hidden sm:flex items-center gap-1 overflow-x-auto no-scrollbar bg-[#0d1220]/90 p-1.5 border border-white/[0.08] rounded-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-md w-fit max-w-full">
            {LEAGUE_FILTER_OPTIONS.map(option => {
              const isSelected = selectedCategory === option.id;

              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setSelectedCategory(option.id)}
                  className={`shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-semibold tracking-[0.01em] transition-all duration-150 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-[0_2px_12px_rgba(99,102,241,0.38),inset_0_1px_0_rgba(255,255,255,0.22)] ring-1 ring-indigo-400/40'
                      : 'text-slate-300/80 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  {option.id === 'All' && (
                    <LayoutGrid className={`w-3.5 h-3.5 ${isSelected ? 'text-indigo-100' : 'text-slate-400'}`} />
                  )}
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>

          {/* Compact Inline Segmented Date Switcher + Lines Freshness Indicator */}
          <div className="mt-1.5 mb-3 sm:my-0 flex flex-wrap items-center justify-between lg:justify-end gap-2 w-full lg:w-auto min-w-0">
            {serverCachedAt && (
              <span
                title={`Lines updated ${new Date(serverCachedAt).toLocaleString()}`}
                className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums px-1"
              >
                Lines {formatRelativeAge(serverCachedAt)}
              </span>
            )}
            <div className="inline-flex items-center gap-0.5 overflow-x-auto no-scrollbar bg-[#0d1220]/90 p-1 border border-white/[0.08] rounded-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] max-w-full shrink-0">
              {dateOptions.map(opt => (
                <button
                  key={opt.offset}
                  type="button"
                  onClick={() => setSelectedDateOffset(opt.offset)}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap tabular-nums cursor-pointer ${
                    selectedDateOffset === opt.offset
                      ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] ring-1 ring-white/[0.12]'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {selectedCategory === 'NCAAM' && (
          <div className="inline-flex items-center gap-1 overflow-x-auto no-scrollbar bg-[#0d1220]/90 p-1 border border-white/[0.08] rounded-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] w-fit max-w-full">
            {['All', 'ACC', 'Big 10', 'Big 12', 'SEC'].map(conf => (
              <button
                key={conf}
                type="button"
                onClick={() => setSelectedConference(conf)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  selectedConference === conf
                    ? 'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-[0_2px_10px_rgba(99,102,241,0.3)] ring-1 ring-indigo-400/35'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                {conf}
              </button>
            ))}
          </div>
        )}

        {selectedCategory === 'Soccer' && (
          <div className="inline-flex items-center gap-1 overflow-x-auto no-scrollbar bg-[#0d1220]/90 p-1 border border-white/[0.08] rounded-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] w-fit max-w-full">
            {[
              { id: 'All', label: 'All' },
              { id: 'EPL', label: 'EPL' },
              { id: 'UCL', label: 'UCL' },
              { id: 'LALIGA', label: 'La Liga' },
              { id: 'BUNDESLIGA', label: 'Bundesliga' },
              { id: 'SERIE A', label: 'Serie A' },
              { id: 'LIGUE 1', label: 'Ligue 1' },
            ].map(({ id, label }) => {
              const isSelected = selectedSoccerLeague === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSelectedSoccerLeague(id)}
                  className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-[0_2px_10px_rgba(99,102,241,0.3)] ring-1 ring-indigo-400/35'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-col gap-8">
          {isLoadingGames && mergedGames.length === 0 ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-44 w-full rounded-xl bg-slate-900/40" />
              ))}
            </div>
          ) : filteredAndSortedGames.length > 0 ? (
            groupedGames.map(([sport, games]) => (
              <section key={sport} className="space-y-3">
                <div className="flex items-baseline gap-2">
                  <h3 className="text-sm font-semibold text-slate-200 tracking-wide">{sport}</h3>
                  <span className="text-xs text-slate-500 tabular-nums">({games.length})</span>
                </div>

                {games.filter(g => g.statusState === 'in' || g.statusState === 'post').length > 0 && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 2xl:grid-cols-5 sm:gap-3">
                    {games
                      .filter(g => g.statusState === 'in' || g.statusState === 'post')
                      .map(game => (
                        <GameCard
                          key={`${game.id}-${game.homeTeam.name}`}
                          game={game}
                          onGameClick={setSelectedGame}
                          hasActiveBet={!!game.oddsApiId && activeBetGameIds.has(game.oddsApiId)}
                        />
                      ))}
                  </div>
                )}

                {games.filter(g => g.statusState !== 'in' && g.statusState !== 'post').length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                    {games
                      .filter(g => g.statusState !== 'in' && g.statusState !== 'post')
                      .map(game => (
                        <GameCard
                          key={`${game.id}-${game.homeTeam.name}`}
                          game={game}
                          onGameClick={setSelectedGame}
                          hasActiveBet={!!game.oddsApiId && activeBetGameIds.has(game.oddsApiId)}
                        />
                      ))}
                  </div>
                )}
              </section>
            ))
          ) : (
            <div className="flex flex-col items-center justify-center py-20 text-center gap-4 bg-slate-900/20 rounded-xl border border-slate-800/80">
              <Activity className="h-10 w-10 text-slate-700" />
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-slate-300">No scheduled games found</h3>
                <p className="text-sm text-slate-500 max-w-[280px]">
                  Try selecting a different date or sport category.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
      <GameDetailModal
        game={selectedGame}
        isOpen={!!selectedGame}
        onClose={() => setSelectedGame(null)}
        onLiveUpdate={handleModalLiveUpdate}
      />
    </>
  );
}
