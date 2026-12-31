'use client';

import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  Loader2,
  AlertCircle,
  Lock,
  Unlock,
  ArrowLeftRight,
  RefreshCw,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  Plus,
  Info,
  ArrowLeft,
  Search,
  X,
  AlertTriangle,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { useBetSlip } from '@/context/BetSlipContext';
import { useOddsFormat } from '@/context/OddsFormatContext';
import { useRetroLogos } from '@/context/RetroLogosContext';
import { useToast } from '@/hooks/use-toast';
import { useProAccess } from '@/hooks/use-pro-access';
import { ProUpgradeModal } from '@/components/dashboard/ProUpgradeModal';
import { fetchAllTeamLogos } from '@/lib/espn';
import { fetchGamePropsCached } from '@/lib/game-props-client-cache';
import { nbaTeamNameToAbbreviation } from '@/lib/nba-data';
import { nflTeamNameToAbbreviation } from '@/lib/nfl-data';
import { normalizeTeamName } from '@/lib/team-names';
import {
  type ActivePropSport,
  normalizePlayerName,
  normalizeMarketKey,
  getMarketMeta,
  getMarketPriority,
} from '@/lib/prop-utils';
import {
  type GameTile,
  type LoadedProp,
  type PlayerMeta,
  LEAGUE_ORDER,
  GAMELOG_CACHE,
  normalizeLogoKey,
  findTeamLogo,
  lookupPlayerMeta,
  getTeamCityName,
  didStatHit,
  getTrendStatValue,
} from '@/lib/prop-shared';
import {
  normalizePlayerKey,
  doesOpportunityMatchMarket,
  getRelevantTriggersForMarket,
  type BeneficiaryOpportunity,
} from '@/lib/nba-opportunity';
import {
  fetchNbaOpportunity,
  OpportunityBreakdownCard,
} from '@/components/shared/NbaOpportunityPanel';
import {
  fetchAllNflBundle,
  NflMatchupBadge,
  NflMatchupMiniCard,
  type NflClientBundle,
} from '@/components/shared/NflMatchupPanel';
import {
  fetchAllNbaTeamStats,
  NbaMatchupBadge,
  NbaMatchupMiniLine,
  type NbaClientBundle,
} from '@/components/shared/NbaMatchupPanel';
import {
  getOutlierMatchupBadge,
} from '@/lib/nfl-matchup';
import {
  findPlayerInjuryWarning,
  type LiveInjuryRecord,
  type PlayerInjuryWarning,
} from '@/lib/injury-status';
import { JerseyBadge, PlayerTrendPanel, TeamLogoImg } from '@/components/props/PropRowPrimitives';
import {
  MobileParlayHeader,
  ParlayMultiplierGauge,
  MobileParlayWagerBar,
  MobileParlayChain,
  MobileParlayDock,
  MobileParlayStickyCta,
} from '@/components/parlay/MobileParlayView';
import {
  type HitRateFilter,
  type CustomHitRate,
  type PropTypeFilter,
  type CandidateSortMode,
  type ParlayCandidate,
  type ParlayMatchResult,
  type ParlayFallbackAction,
  TARGET_MULTIPLIER_PRESETS,
  LEG_COUNT_OPTIONS,
  HIT_RATE_OPTIONS,
  CANDIDATE_SORT_OPTIONS,
  buildCandidatePool,
  getCustomHitStats,
  getQualifyingCandidates,
  matchTrendParlay,
  normalizeBaseMarketKey,
  swapSingleLeg,
} from '@/lib/parlay-builder';

const PARLAY_SNAPSHOT_KEY = 'statloq_parlay_builder_snapshot_v6';
const PARLAY_SNAPSHOT_TTL_MS = 5 * 60 * 1000; // 5 minutes (matches server snapshot TTL so fresh syncs appear automatically)

const BEGINNER_HIT_RATE_OPTIONS: Array<{ value: HitRateFilter; label: string }> = [
  { value: '5/5', label: '5 of last 5' },
  { value: '4/5+', label: 'At least 4 of last 5' },
  { value: '8/10+', label: 'At least 8 of last 10' },
];

const BEGINNER_BET_STYLE_OPTIONS: Array<{
  value: PropTypeFilter;
  label: string;
  description: string;
}> = [
  {
    value: 'all',
    label: 'All',
    description: 'Uses both standard over-under lines and adjusted milestone lines.',
  },
  {
    value: 'main',
    label: 'Over-Under',
    description: 'Standard sportsbook lines where a player goes over or under a number.',
  },
  {
    value: 'alt',
    label: 'Alternate lines',
    description: 'Custom milestone lines (like 20+ yards) for easier or harder targets.',
  },
];

function formatMarketNoun(marketKey: string): string {
  const mk = normalizeMarketKey(marketKey).replace(/_alternate$/, '');
  switch (mk) {
    case 'pass_yds': return 'passing yards';
    case 'rush_yds': return 'rushing yards';
    case 'reception_yds': return 'receiving yards';
    case 'receptions': return 'receptions';
    case 'pass_tds': return 'passing touchdowns';
    case 'anytime_td': return 'touchdowns';
    case 'goal_scorer_anytime': return 'goals';
    case 'shots_on_target': return 'shots on target';
    case 'shots': return 'shots';
    case 'points': return 'points';
    case 'rebounds': return 'rebounds';
    case 'assists': return 'assists';
    case 'threes': return '3-pointers';
    case 'points_rebounds_assists': return 'points, rebounds, and assists';
    default: return mk.replace(/_/g, ' ');
  }
}

function formatPickSentence(leg: ParlayCandidate): string {
  const mk = normalizeMarketKey(leg.marketKey).replace(/_alternate$/, '');
  if (mk === 'anytime_td') {
    const n = Math.ceil(leg.line);
    return n <= 1
      ? `${leg.playerName}: Score a touchdown anytime`
      : `${leg.playerName}: Score ${n} or more touchdowns`;
  }
  if (mk === 'goal_scorer_anytime') {
    return `${leg.playerName}: Score a goal anytime`;
  }
  const noun = formatMarketNoun(mk);
  if (leg.isAlt) {
    const n = Number.isInteger(leg.line) ? leg.line : Math.floor(leg.line) + 1;
    return `${leg.playerName}: ${n} or more ${noun}`;
  }
  const direction = leg.side === 'under' ? 'Under' : 'Over';
  return `${leg.playerName}: ${direction} ${leg.line} ${noun}`;
}

function formatPlainHitRate(leg: ParlayCandidate, hitRateFilter: HitRateFilter): string {
  if (hitRateFilter === '8/10+') {
    return `Did this in ${leg.l10Hits} of the last ${leg.l10Total} games`;
  }
  return `Did this in ${leg.l5Hits} of the last ${leg.l5Total} games`;
}

const ACTIVE_SPORT_TO_KEY: Record<ActivePropSport, string> = {
  NBA: 'basketball_nba',
  NFL: 'americanfootball_nfl',
  EPL: 'soccer_epl',
};

interface ParlayBuilderSnapshot {
  version: 1;
  loadedAt: number;
  games: GameTile[];
  props: LoadedProp[];
  rosters: Record<string, PlayerMeta>;
  logs: Record<string, any[]>;
  attemptedKeys: string[];
}

function readParlaySnapshot(): ParlayBuilderSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PARLAY_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ParlayBuilderSnapshot>;
    if (
      parsed?.version !== 1 ||
      typeof parsed.loadedAt !== 'number' ||
      Date.now() - parsed.loadedAt > PARLAY_SNAPSHOT_TTL_MS ||
      !Array.isArray(parsed.games) ||
      !Array.isArray(parsed.props)
    ) {
      return null;
    }
    return {
      version: 1,
      loadedAt: parsed.loadedAt,
      games: parsed.games,
      props: parsed.props,
      rosters: parsed.rosters && typeof parsed.rosters === 'object' ? parsed.rosters : {},
      logs: parsed.logs && typeof parsed.logs === 'object' ? parsed.logs : {},
      attemptedKeys: Array.isArray(parsed.attemptedKeys) ? parsed.attemptedKeys : [],
    };
  } catch {
    return null;
  }
}

function writeParlaySnapshot(snapshot: ParlayBuilderSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PARLAY_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function formatCacheAge(loadedAt: number | null): string {
  if (!loadedAt) return '';
  const mins = Math.max(0, Math.floor((Date.now() - loadedAt) / 60_000));
  if (mins < 1) return 'Updated just now';
  if (mins === 1) return 'Updated 1m ago';
  return `Updated ${mins}m ago`;
}

function normalizeTeamMatch(name: string): string {
  return normalizeTeamName(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function matchupMatchesGame(matchup: string, homeTeam: string, awayTeam: string): boolean {
  if (!matchup) return false;
  const hNorm = normalizeTeamMatch(homeTeam);
  const aNorm = normalizeTeamMatch(awayTeam);
  if (hNorm && aNorm) {
    const parts = matchup.split(/\s+(?:@|vs\.?)\s+/i);
    if (parts.length === 2) {
      const p1 = normalizeTeamMatch(parts[0]);
      const p2 = normalizeTeamMatch(parts[1]);
      if ((p1 === aNorm && p2 === hNorm) || (p1 === hNorm && p2 === aNorm)) return true;
    }
    const mNorm = (matchup || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (mNorm.includes(hNorm) && mNorm.includes(aNorm)) return true;
  }
  const homeLast = homeTeam.toLowerCase().split(' ').pop() || '';
  const awayLast = awayTeam.toLowerCase().split(' ').pop() || '';
  const mLower = matchup.toLowerCase();
  return Boolean(
    homeLast.length > 2 && awayLast.length > 2 && mLower.includes(homeLast) && mLower.includes(awayLast)
  );
}

function dedupeGameTiles(tiles: GameTile[]): GameTile[] {
  const seen = new Set<string>();
  const out: GameTile[] = [];
  for (const g of tiles) {
    const dayKey = (g.commenceTime || '').slice(0, 10);
    const dedupeKey = `${g.sport}_${normalizeTeamMatch(g.awayTeam)}_${normalizeTeamMatch(g.homeTeam)}_${dayKey}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push(g);
  }
  return out;
}

function formatCompactHitPill(
  leg: ParlayCandidate,
  filter: HitRateFilter,
  customHitRate: CustomHitRate
): string {
  if (filter === 'custom') {
    const { hits, total } = getCustomHitStats(leg, customHitRate.windowGames);
    return `${hits}/${total} L${total}`;
  }
  if (filter === '8/10+' || filter === '9/10+') {
    return `${leg.l10Hits}/${leg.l10Total} L${leg.l10Total}`;
  }
  return `${leg.l5Hits}/${leg.l5Total} L${leg.l5Total}`;
}

function formatCompactTeamLabel(teamName: string, sport: string): string {
  if (!teamName) return '';
  if (sport === 'NBA') {
    const abbr = nbaTeamNameToAbbreviation[teamName];
    if (abbr) return abbr;
  }
  if (sport === 'NFL') {
    const abbr = nflTeamNameToAbbreviation[teamName];
    if (abbr) return abbr;
  }
  return getTeamCityName(teamName);
}

function formatShortMatchup(leg: ParlayCandidate): string {
  return `${formatCompactTeamLabel(leg.awayTeam, leg.sport)} @ ${formatCompactTeamLabel(leg.homeTeam, leg.sport)}`;
}

function MiniStatBar({
  games,
  marketKey,
  line,
  side,
  isAlt,
  count = 5,
}: {
  games: any[];
  marketKey: string;
  line: number;
  side: 'over' | 'under';
  isAlt: boolean;
  count?: number;
}) {
  const slice = (games || []).slice(-count);
  if (slice.length === 0) return null;
  const values = slice.map(g => getTrendStatValue(g, marketKey));
  const maxVal = Math.max(...values, line, 1);

  return (
    <span className="inline-flex items-end gap-[2px] h-3.5 shrink-0" aria-hidden="true">
      {values.map((val, i) => {
        const hit = didStatHit(val, line, side, isAlt);
        const push = !isAlt && val === line;
        const pct = val <= 0 ? 18 : Math.max(26, Math.min(100, Math.round((val / maxVal) * 100)));
        return (
          <span
            key={i}
            style={{ height: `${pct}%` }}
            className={`w-[3px] rounded-[1px] ${
              hit ? 'bg-emerald-400' : push ? 'bg-slate-400' : 'bg-rose-400'
            }`}
          />
        );
      })}
    </span>
  );
}

function getHitRatePillText(leg: ParlayCandidate, filter: HitRateFilter): string {
  if (filter === '8/10+') {
    return `Hit ${leg.l10Hits} of last ${leg.l10Total}`;
  }
  return `Hit ${leg.l5Hits} of last ${leg.l5Total}`;
}

export default function ParlayBuilderPage() {
  const { toast } = useToast();
  const { picks: betSlipPicks, addPick, addPicks } = useBetSlip();
  const { formatOdds } = useOddsFormat();
  const { getTeamLogo } = useRetroLogos();
  const { isPro, isLoading: isProLoading, user } = useProAccess();
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [nflTeamBundle, setNflTeamBundle] = useState<NflClientBundle | null>(null);
  const [nbaTeamBundle, setNbaTeamBundle] = useState<NbaClientBundle | null>(null);
  const [matchupStatsResolvedFor, setMatchupStatsResolvedFor] = useState<string | null>(null);
  const waitingForProMatchup = isPro && Boolean(user) && matchupStatsResolvedFor !== user?.uid;

  // Pro-only: load live NFL & NBA offense/defense (+ DvP) rankings once per session
  useEffect(() => {
    let active = true;
    if (!isPro || !user) {
      setNflTeamBundle(null);
      setNbaTeamBundle(null);
      setMatchupStatsResolvedFor(null);
      return;
    }
    const uid = user.uid;
    user
      .getIdToken()
      .then(token => Promise.all([fetchAllNflBundle(token), fetchAllNbaTeamStats(token)]))
      .then(([nflStats, nbaStats]) => {
        if (!active) return;
        if (nflStats) setNflTeamBundle(nflStats);
        if (nbaStats) setNbaTeamBundle(nbaStats);
      })
      .catch(() => {
        if (active) {
          setNflTeamBundle(null);
          setNbaTeamBundle(null);
        }
      })
      .finally(() => {
        if (active) setMatchupStatsResolvedFor(uid);
      });
    return () => {
      active = false;
    };
  }, [isPro, user]);

  // Controls state
  const [targetMultiplier, setTargetMultiplier] = useState<number>(2);
  const [customInput, setCustomInput] = useState<string>('');
  const [legCount, setLegCount] = useState<number>(3);
  const [customLegInput, setCustomLegInput] = useState<string>('');
  const [hitRateFilter, setHitRateFilter] = useState<HitRateFilter>('5/5');
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [customMinHits, setCustomMinHits] = useState<number>(7);
  const [customWindowGames, setCustomWindowGames] = useState<number>(10);
  const [selectedGames, setSelectedGames] = useState<string[]>([]);
  const [selectedTeam, setSelectedTeam] = useState<string>('all');
  const [propTypeFilter, setPropTypeFilter] = useState<PropTypeFilter>('all');
  const [allowSameGame, setAllowSameGame] = useState<boolean>(false);
  const [requireUniquePlayers, setRequireUniquePlayers] = useState<boolean>(true);
  const [includeUnders, setIncludeUnders] = useState<boolean>(false);
  const [moreOptionsOpen, setMoreOptionsOpen] = useState<boolean>(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [wager, setWager] = useState<number>(5);
  const [showQualifyingPool, setShowQualifyingPool] = useState<boolean>(false);
  const [poolSort, setPoolSort] = useState<CandidateSortMode>('ev');
  const [gamesOpen, setGamesOpen] = useState(false);
  const [datesOpen, setDatesOpen] = useState(false);
  const [activeGameLeague, setActiveGameLeague] = useState<ActivePropSport | null>(null);
  const [statMenuOpen, setStatMenuOpen] = useState(false);
  const [statMenuSport, setStatMenuSport] = useState<ActivePropSport | null>(null);
  const [selectedStatSport, setSelectedStatSport] = useState<ActivePropSport | null>(null);
  const [selectedStats, setSelectedStats] = useState<string[]>([]);

  // Interactive Replace Pick drawer state
  const [replaceLegIdx, setReplaceLegIdx] = useState<number | null>(null);
  const [replaceSearch, setReplaceSearch] = useState<string>('');
  const [replaceSort, setReplaceSort] = useState<CandidateSortMode>('hit_rate');

  const customHitRate = useMemo<CustomHitRate>(
    () => ({
      minHits: Math.max(0, Math.min(customWindowGames, customMinHits)),
      windowGames: Math.max(1, Math.min(15, customWindowGames)),
    }),
    [customMinHits, customWindowGames]
  );

  // Clear any legacy saved parlay builder snapshots / stat filters on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k) continue;
        if (
          k.startsWith('statloq_parlay_builder_snapshot_v') && k !== PARLAY_SNAPSHOT_KEY
        ) {
          keysToRemove.push(k);
        }
        if (/parlay.*(market|stat).*filter/i.test(k)) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) window.localStorage.removeItem(k);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  // Data loading state
  const [logoIndex, setLogoIndex] = useState<Map<string, string>>(new Map());
  const [rosterMap, setRosterMap] = useState<Record<string, PlayerMeta>>({});
  const [gamelogVersion, setGamelogVersion] = useState(0);
  const [trendsLoading, setTrendsLoading] = useState(false);
  const [trendsProgress, setTrendsProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [extraPropsByGame, setExtraPropsByGame] = useState<Map<string, LoadedProp[]>>(() => new Map());
  const [altSnapshotsLoading, setAltSnapshotsLoading] = useState(false);
  const [fetchingGameProps, setFetchingGameProps] = useState(false);

  // Generated slip state
  const [currentLegs, setCurrentLegs] = useState<ParlayCandidate[]>([]);
  const [lockedIds, setLockedIds] = useState<Set<string>>(() => new Set());
  const [expandedLegId, setExpandedLegId] = useState<string | null>(null);
  const [nbaOppMap, setNbaOppMap] = useState<Record<string, BeneficiaryOpportunity>>({});
  const [liveInjuriesBySport, setLiveInjuriesBySport] = useState<Record<string, Record<string, LiveInjuryRecord[]>>>({});
  const [matchResult, setMatchResult] = useState<ParlayMatchResult | null>(null);
  const swapHistoryRef = useRef<Map<number, Set<string>>>(new Map());
  const autoGeneratedRef = useRef(false);
  const userTouchedControlsRef = useRef(false);
  const attemptedTrendKeysRef = useRef<Set<string>>(new Set());

  // Load team logos once (cached in-memory inside espn.ts)
  useEffect(() => {
    fetchAllTeamLogos()
      .then(logosMap => {
        const idx = new Map<string, string>();
        for (const [name, url] of Object.entries(logosMap || {})) {
          if (url) idx.set(normalizeLogoKey(name), url);
        }
        setLogoIndex(idx);
      })
      .catch(() => {});
  }, []);

  // Loaded snapshot state (persisted in localStorage so reloads & filter changes make ZERO API calls)
  const [gameTiles, setGameTiles] = useState<GameTile[]>([]);
  const [gamesLoading, setGamesLoading] = useState<boolean>(true);
  const [rawCachedProps, setRawCachedProps] = useState<LoadedProp[] | null>(null);
  const [cachedPropsLoading, setCachedPropsLoading] = useState<boolean>(true);
  const [propsLoadError, setPropsLoadError] = useState<string | null>(null);
  const [snapshotLoadedAt, setSnapshotLoadedAt] = useState<number | null>(null);
  const [refreshingAll, setRefreshingAll] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const logsSnapshotRef = useRef<Record<string, any[]>>({});
  const rostersSnapshotRef = useRef<Record<string, PlayerMeta>>({});

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const isGameStarted = useCallback((commenceTime?: string | null, refNowMs?: number) => {
    if (!commenceTime) return false;
    const ms = new Date(commenceTime).getTime();
    return !Number.isFinite(ms) || ms <= (refNowMs ?? Date.now());
  }, []);

  const persistSnapshot = useCallback(
    (games: GameTile[], props: LoadedProp[], loadedAt: number) => {
      writeParlaySnapshot({
        version: 1,
        loadedAt,
        games,
        props,
        rosters: rostersSnapshotRef.current,
        logs: logsSnapshotRef.current,
        attemptedKeys: Array.from(attemptedTrendKeysRef.current),
      });
    },
    []
  );

  const enrichGamesWithAltSnapshots = useCallback((games: GameTile[], props: LoadedProp[]) => {
    // Match each dashboard game to its actual player_props gameId (by ID OR team-name fallback),
    // because some dashboard games may carry a legacy oddsApiId while props carry a PropLine ID.
    const targets: Array<{ tile: GameTile; propEventId: string }> = [];
    for (const g of games) {
      const matchedProp = props.find(p => {
        if (p.gameId && p.gameId === g.id) return true;
        if (p.sport && p.sport.toUpperCase() !== g.sport) return false;
        return Boolean(p.matchup && matchupMatchesGame(p.matchup, g.homeTeam, g.awayTeam));
      });
      if (matchedProp) {
        targets.push({ tile: g, propEventId: matchedProp.gameId || g.id });
      }
    }
    const activeToEnrich = targets.slice(0, 24);
    if (activeToEnrich.length === 0) {
      setAltSnapshotsLoading(false);
      return;
    }

    setAltSnapshotsLoading(true);
    Promise.allSettled(
      activeToEnrich.map(async ({ tile: g, propEventId }) => {
        const params = new URLSearchParams({
          eventId: propEventId,
          sport: g.sport,
          homeTeam: g.homeTeam,
          awayTeam: g.awayTeam,
          force: 'false',
        });
        const r = await fetchGamePropsCached(params);
        if (!r.ok) return null;
        const j = r.data;
        if (j?.source === 'game_snapshot' && Array.isArray(j.props) && j.props.length > 0) {
          return {
            gameId: g.id,
            props: j.props.map((p: LoadedProp) => ({
              ...p,
              market: normalizeMarketKey(p.marketKey || p.market),
            })),
          };
        }
        return null;
      })
    )
      .then(results => {
        const enriched: Array<{ gameId: string; props: LoadedProp[] }> = [];
        for (const res of results) {
          if (res.status === 'fulfilled' && res.value) enriched.push(res.value);
        }
        if (enriched.length > 0) {
          setExtraPropsByGame(prev => {
            const next = new Map(prev);
            for (const item of enriched) {
              next.set(item.gameId, item.props);
            }
            return next;
          });
        }
      })
      .finally(() => {
        setAltSnapshotsLoading(false);
      });
  }, []);

  // Load upcoming games (from cached /api/dashboard — NO live Firestore listener) + props (from cached /api/player-props)
  const loadInitialData = useCallback(
    async (forceRefresh = false) => {
      if (!forceRefresh) {
        const cached = readParlaySnapshot();
        if (cached) {
          // Hydrate immediately from localStorage, then load full per-game alt ladders in background
          for (const [k, recentGames] of Object.entries(cached.logs)) {
            if (Array.isArray(recentGames) && recentGames.length > 0) {
              GAMELOG_CACHE.set(k, recentGames);
            }
          }
          logsSnapshotRef.current = { ...cached.logs };
          rostersSnapshotRef.current = { ...cached.rosters };
          attemptedTrendKeysRef.current = new Set(cached.attemptedKeys);
          const currentNow = Date.now();
          const activeCachedGames = dedupeGameTiles(
            cached.games.filter(g => !isGameStarted(g.commenceTime, currentNow))
          );
          const activeCachedProps = cached.props.filter(p => !p.commenceTime || !isGameStarted(p.commenceTime, currentNow));
          setGameTiles(activeCachedGames);
          setRawCachedProps(activeCachedProps);
          setRosterMap(cached.rosters);
          setSnapshotLoadedAt(cached.loadedAt);
          setGamelogVersion(v => v + 1);
          setGamesLoading(false);
          setCachedPropsLoading(false);
          setPropsLoadError(null);
          enrichGamesWithAltSnapshots(activeCachedGames, activeCachedProps);
          return;
        }
      }

      if (forceRefresh) {
        setRefreshingAll(true);
        attemptedTrendKeysRef.current.clear();
        logsSnapshotRef.current = {};
        rostersSnapshotRef.current = {};
        GAMELOG_CACHE.clear();
        setRosterMap({});
        setExtraPropsByGame(new Map());
        autoGeneratedRef.current = false;
        userTouchedControlsRef.current = false;
      } else {
        setGamesLoading(true);
        setCachedPropsLoading(true);
      }
      setPropsLoadError(null);

      try {
        const [dashRes, propsRes] = await Promise.all([
          fetch('/api/dashboard'),
          fetch('/api/player-props'),
        ]);

        const dashData = await dashRes.json().catch(() => null);
        const propsData = await propsRes.json().catch(() => null);

        if (!propsRes.ok || !propsData?.success) {
          throw new Error(propsData?.error || 'Could not load player props.');
        }

        const currentNow = Date.now();
        const maxMs = currentNow + 48 * 60 * 60 * 1000;
        const seen = new Set<string>();
        const parsedGames: GameTile[] = [];
        const rawGames = Array.isArray(dashData?.games) ? dashData.games : [];

        for (const g of rawGames) {
          const sport = String(g?.sport || '').toUpperCase() as ActivePropSport;
          if (!(sport in ACTIVE_SPORT_TO_KEY)) continue;
          if (g?.statusState === 'in' || g?.statusState === 'post' || Boolean(g?.completed)) continue;
          const homeTeam = g?.homeTeam?.name || '';
          const awayTeam = g?.awayTeam?.name || '';
          const commenceTime = g?.startTime || '';
          if (!homeTeam || !awayTeam || !commenceTime) continue;

          const startMs = new Date(commenceTime).getTime();
          if (!Number.isFinite(startMs) || startMs <= currentNow || startMs > maxMs) continue;

          const dayKey = commenceTime.slice(0, 10);
          const dedupeKey = `${sport}_${normalizeTeamMatch(awayTeam)}_${normalizeTeamMatch(homeTeam)}_${dayKey}`;
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);

          parsedGames.push({
            id: g.oddsApiId || g.id,
            sport,
            sportKey: ACTIVE_SPORT_TO_KEY[sport],
            homeTeam,
            awayTeam,
            commenceTime,
          });
        }

        const parsedProps: LoadedProp[] = (Array.isArray(propsData.props) ? propsData.props : []).filter(
          (p: LoadedProp) => !p?.commenceTime || !isGameStarted(p.commenceTime, currentNow)
        );
        const loadedAt = Date.now();

        setGameTiles(parsedGames);
        setRawCachedProps(parsedProps);
        setSnapshotLoadedAt(loadedAt);
        persistSnapshot(parsedGames, parsedProps, loadedAt);

        // Background-enrich ALL active games with per-game alt/milestone snapshots
        // (`snapshots/props_<gameId>`, 1 cached read each, 0 Odds API credits!)
        enrichGamesWithAltSnapshots(parsedGames, parsedProps);
      } catch (err: any) {
        setPropsLoadError(err?.message || 'Could not load player props.');
        setRawCachedProps([]);
      } finally {
        setGamesLoading(false);
        setCachedPropsLoading(false);
        setRefreshingAll(false);
      }
    },
    [enrichGamesWithAltSnapshots, isGameStarted, persistSnapshot]
  );

  useEffect(() => {
    loadInitialData(false);
  }, [loadInitialData]);

  const activeGameTiles = useMemo(
    () => gameTiles.filter(g => !isGameStarted(g.commenceTime, nowMs)),
    [gameTiles, isGameStarted, nowMs]
  );

  const gamesById = useMemo(() => {
    const map = new Map<string, GameTile>();
    for (const g of activeGameTiles) map.set(g.id, g);
    return map;
  }, [activeGameTiles]);

  // Match cached Firestore props + any freshly fetched props to our upcoming activeGameTiles
  const rawPropsByGame = useMemo(() => {
    const map = new Map<string, LoadedProp[]>();

    // First index upcoming games for fast team-name matching
    const matchGameId = (p: LoadedProp): string | null => {
      if (p.gameId && gamesById.has(p.gameId)) return p.gameId;
      const pSport = (p.sport || '').toUpperCase();
      if (!p.matchup) return null;
      for (const g of activeGameTiles) {
        if (pSport && g.sport !== pSport) continue;
        if (matchupMatchesGame(p.matchup, g.homeTeam, g.awayTeam)) {
          return g.id;
        }
      }
      return null;
    };

    if (rawCachedProps) {
      for (const p of rawCachedProps) {
        if (p.commenceTime && isGameStarted(p.commenceTime, nowMs)) continue;
        const gId = matchGameId(p);
        if (!gId) continue;
        const rawKey = p.marketKey || p.market || '';
        const normalized: LoadedProp = {
          ...p,
          market: normalizeMarketKey(rawKey),
          marketKey: rawKey,
        };
        if (!map.has(gId)) map.set(gId, []);
        map.get(gId)!.push(normalized);
      }
    }

    for (const [gId, list] of extraPropsByGame.entries()) {
      if (!gamesById.has(gId)) continue;
      const upcomingList = list.filter(p => !p.commenceTime || !isGameStarted(p.commenceTime, nowMs));
      // Upgrade with per-game alt ladder snapshots whenever they carry more lines than the global main cache
      const existingLen = map.get(gId)?.length || 0;
      if (upcomingList.length > 0 && upcomingList.length >= existingLen) {
        map.set(gId, upcomingList);
      }
    }

    return map;
  }, [rawCachedProps, extraPropsByGame, activeGameTiles, gamesById, isGameStarted, nowMs]);

  const gamesWithPropsCount = rawPropsByGame.size;

  const availableDates = useMemo(() => {
    const counts = new Map<string, { key: string; label: string; count: number }>();
    for (const g of activeGameTiles) {
      const d = new Date(g.commenceTime);
      if (isNaN(d.getTime())) continue;
      const key = d.toLocaleDateString('en-CA');
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        const label = d.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'numeric',
          day: 'numeric',
        });
        counts.set(key, { key, label, count: 1 });
      }
    }
    return Array.from(counts.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [activeGameTiles]);

  const datesButtonLabel = useMemo(() => {
    if (selectedDates.length === 0) return 'All Dates';
    if (selectedDates.length === 1) {
      return availableDates.find(d => d.key === selectedDates[0])?.label || selectedDates[0];
    }
    return `${selectedDates.length} Dates Selected`;
  }, [selectedDates, availableDates]);

  const dateFilteredGameIds = useMemo(() => {
    if (selectedDates.length === 0) return null;
    const dateSet = new Set(selectedDates);
    return activeGameTiles
      .filter(g => dateSet.has(new Date(g.commenceTime).toLocaleDateString('en-CA')))
      .map(g => g.id);
  }, [activeGameTiles, selectedDates]);

  const effectiveSelectedGames = useMemo(() => {
    if (selectedGames.length > 0) return selectedGames;
    if (dateFilteredGameIds === null) return [];
    return dateFilteredGameIds.length > 0 ? dateFilteredGameIds : ['__no_games_on_date__'];
  }, [selectedGames, dateFilteredGameIds]);

  const groupedGames = useMemo(() => {
    const allowedIds = dateFilteredGameIds !== null ? new Set(dateFilteredGameIds) : null;
    const groups: Array<{ sport: ActivePropSport; games: GameTile[] }> = [];
    for (const league of LEAGUE_ORDER) {
      const games = activeGameTiles.filter(
        g => g.sport === league && (!allowedIds || allowedIds.has(g.id))
      );
      if (games.length > 0) groups.push({ sport: league, games });
    }
    return groups;
  }, [activeGameTiles, dateFilteredGameIds]);

  // Determine unique players across games with props that need server-side roster + gamelog resolution
  const activeGamesWithProps = useMemo(
    () => activeGameTiles.filter(g => rawPropsByGame.has(g.id)),
    [activeGameTiles, rawPropsByGame]
  );

  const uniquePlayersNeedingLogs = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ sport: ActivePropSport; playerName: string; matchup: string }> = [];

    for (const [gameId, props] of rawPropsByGame.entries()) {
      const game = gamesById.get(gameId);
      if (!game) continue;
      const matchup = `${game.awayTeam} @ ${game.homeTeam}`;

      for (const p of props) {
        const pKey = normalizePlayerName(p.playerName);
        if (!pKey) continue;
        const playerKey = `${game.sport}:${pKey}`;
        const hasJerseyMeta = Boolean(rosterMap[playerKey]?.jersey || rosterMap[pKey]?.jersey);
        if (
          seen.has(playerKey) ||
          (GAMELOG_CACHE.has(playerKey) && hasJerseyMeta) ||
          attemptedTrendKeysRef.current.has(playerKey)
        ) {
          continue;
        }
        seen.add(playerKey);
        list.push({
          sport: game.sport,
          playerName: p.playerName,
          matchup,
        });
      }
    }

    return list;
  }, [rawPropsByGame, gamesById, gamelogVersion, rosterMap]);

  // Fetch ESPN rosters + gamelogs server-side in batches (zero browser CORS issues)
  const loadTrendsBatch = useCallback(
    async (
      games: GameTile[],
      players: Array<{ sport: ActivePropSport; playerName: string; matchup: string }>
    ) => {
      if (players.length === 0) return;
      setTrendsLoading(true);
      const CHUNK_SIZE = 100;
      setTrendsProgress({ done: 0, total: players.length });
      const gamesPayload = games.map(g => ({
        id: g.id,
        sport: g.sport,
        homeTeam: g.homeTeam,
        awayTeam: g.awayTeam,
      }));

      try {
        for (const p of players) {
          attemptedTrendKeysRef.current.add(`${p.sport}:${normalizePlayerName(p.playerName)}`);
        }
        for (let i = 0; i < players.length; i += CHUNK_SIZE) {
          const chunk = players.slice(i, i + CHUNK_SIZE);
          const res = await fetch('/api/parlay-trends', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ games: gamesPayload, players: chunk }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.rosters && typeof data.rosters === 'object') {
              rostersSnapshotRef.current = { ...rostersSnapshotRef.current, ...data.rosters };
              setRosterMap(prev => ({ ...prev, ...data.rosters }));
            }
            if (data.logs && typeof data.logs === 'object') {
              for (const [k, recentGames] of Object.entries(data.logs)) {
                if (Array.isArray(recentGames) && recentGames.length > 0) {
                  GAMELOG_CACHE.set(k, recentGames);
                  logsSnapshotRef.current[k] = recentGames;
                }
              }
            }
          }
          setTrendsProgress({ done: Math.min(i + chunk.length, players.length), total: players.length });
          setGamelogVersion(v => v + 1);
        }
        // Persist completed snapshot using the FULL activeGameTiles list (never just activeGamesWithProps!)
        const loadedAt = snapshotLoadedAt || Date.now();
        persistSnapshot(activeGameTiles.length > 0 ? activeGameTiles : games, rawCachedProps || [], loadedAt);
      } catch {
        // Gracefully keep any cached logs loaded so far
      } finally {
        setTrendsLoading(false);
      }
    },
    [activeGameTiles, persistSnapshot, rawCachedProps, snapshotLoadedAt]
  );

  // Immediately drop any game/leg that starts while the Parlay Builder stays open
  useEffect(() => {
    setSelectedGames(prev => {
      if (prev.length === 0) return prev;
      const next = prev.filter(id => {
        const g = gameTiles.find(tile => tile.id === id);
        return g ? !isGameStarted(g.commenceTime, nowMs) : false;
      });
      return next.length === prev.length ? prev : next;
    });

    const removedIds = new Set<string>();
    setCurrentLegs(prev => {
      if (prev.length === 0) return prev;
      const next = prev.filter(leg => {
        const started = isGameStarted(leg.commenceTime, nowMs);
        if (started) removedIds.add(leg.id);
        return !started;
      });
      if (next.length === prev.length) return prev;

      if (removedIds.size > 0) {
        setLockedIds(prevLocks => {
          const nextLocks = new Set(prevLocks);
          for (const id of removedIds) nextLocks.delete(id);
          return nextLocks;
        });
        setExpandedLegId(prevExpanded => (prevExpanded && removedIds.has(prevExpanded) ? null : prevExpanded));
        setMatchResult(prevResult => {
          if (!prevResult) return prevResult;
          if (next.length === 0) return null;
          const combinedDec = next.reduce((acc, l) => acc * l.decimalOdds, 1);
          const relativeError = targetMultiplier > 0 ? Math.abs(combinedDec - targetMultiplier) / targetMultiplier : 0;
          return {
            ...prevResult,
            legs: next,
            combinedDecimal: combinedDec,
            combinedAmerican:
              combinedDec >= 2
                ? Math.round((combinedDec - 1) * 100)
                : Math.round(-100 / (combinedDec - 1)),
            relativeError,
            withinTolerance: next.length === legCount && relativeError <= 0.15,
          };
        });
      }
      return next;
    });
  }, [nowMs, gameTiles, isGameStarted, legCount, targetMultiplier]);

  // Trigger server-side roster + trends load as soon as cached props match upcoming games
  const fetchingBatchRef = useRef(false);
  useEffect(() => {
    if (fetchingBatchRef.current) return;
    if (activeGamesWithProps.length === 0 || uniquePlayersNeedingLogs.length === 0) return;

    fetchingBatchRef.current = true;
    loadTrendsBatch(activeGamesWithProps, uniquePlayersNeedingLogs).finally(() => {
      fetchingBatchRef.current = false;
    });
  }, [activeGamesWithProps, uniquePlayersNeedingLogs, loadTrendsBatch]);

  // Build normalized candidate pool with L5/L10 hit rates attached
  const candidatePool = useMemo(() => {
    // Strip sport-prefixed keys before fallback lookup so exact/sport-scoped team badges never collide
    const plainRoster: Record<string, PlayerMeta> = {};
    for (const [k, v] of Object.entries(rosterMap)) {
      if (!k.includes(':')) plainRoster[k] = v;
    }

    const normRoster: Record<string, PlayerMeta> = {};
    for (const [gameId, props] of rawPropsByGame.entries()) {
      const game = gamesById.get(gameId);
      const sport = game?.sport;
      for (const p of props) {
        const key = normalizePlayerName(p.playerName);
        const scopedKey = sport ? `${sport}:${key}` : key;
        if (!normRoster[scopedKey]) {
          const exactScoped = sport ? rosterMap[scopedKey] : undefined;
          const found = exactScoped || lookupPlayerMeta(p.playerName, plainRoster);
          if (found) {
            normRoster[scopedKey] = found;
            if (!normRoster[key]) normRoster[key] = found;
          }
        }
      }
    }

    return buildCandidatePool({
      rawPropsByGame,
      gamesById,
      rosterMap: normRoster,
      gamelogMap: GAMELOG_CACHE,
      nflTeamStatsByKey: isPro ? nflTeamBundle?.byKey : null,
      nflDvp: isPro ? nflTeamBundle?.dvp : null,
      nbaTeamBundle: isPro ? nbaTeamBundle : null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawPropsByGame, gamesById, rosterMap, gamelogVersion, isPro, nflTeamBundle, nbaTeamBundle]);

  const singleGameTeams = useMemo(() => {
    if (selectedGames.length !== 1) return [];
    const targetGameId = selectedGames[0];
    const g = gamesById.get(targetGameId);
    const byAbbr = new Map<string, { abbr: string; logo?: string | null; name?: string; isAway?: boolean; isHome?: boolean }>();
    const awayNorm = g ? normalizeLogoKey(g.awayTeam) : '';
    const homeNorm = g ? normalizeLogoKey(g.homeTeam) : '';
    const awayLogo = g ? getTeamLogo(g.awayTeam, g.sport, findTeamLogo(g.awayTeam, logoIndex)) : null;
    const homeLogo = g ? getTeamLogo(g.homeTeam, g.sport, findTeamLogo(g.homeTeam, logoIndex)) : null;

    for (const c of candidatePool) {
      if (c.gameId !== targetGameId) continue;
      const abbr = (c.meta?.teamAbbr || '').trim().toUpperCase();
      if (!abbr || byAbbr.has(abbr)) continue;
      const nameNorm = normalizeLogoKey(c.meta?.teamName || '');
      const logo = c.meta?.teamLogo || null;
      const isAway =
        (nameNorm && awayNorm && (nameNorm.includes(awayNorm) || awayNorm.includes(nameNorm))) ||
        Boolean(logo && awayLogo && logo === awayLogo);
      const isHome =
        (nameNorm && homeNorm && (nameNorm.includes(homeNorm) || homeNorm.includes(nameNorm))) ||
        Boolean(logo && homeLogo && logo === homeLogo);
      byAbbr.set(abbr, { abbr, logo: logo || (isAway ? awayLogo : isHome ? homeLogo : null), name: c.meta?.teamName, isAway, isHome });
    }

    return Array.from(byAbbr.values()).sort((a, b) => {
      if (a.isAway && !b.isAway) return -1;
      if (!a.isAway && b.isAway) return 1;
      if (a.isHome && !b.isHome) return 1;
      if (!a.isHome && b.isHome) return -1;
      return a.abbr.localeCompare(b.abbr);
    });
  }, [selectedGames, gamesById, candidatePool, logoIndex]);

  const effectiveSelectedTeam = selectedGames.length === 1 ? selectedTeam : 'all';

  const availableStatsBySport = useMemo(() => {
    const counts = new Map<ActivePropSport, Map<string, number>>();
    for (const sport of LEAGUE_ORDER) {
      counts.set(sport, new Map());
    }
    const gameSet = selectedGames.length > 0 ? new Set(selectedGames) : null;
    for (const c of candidatePool) {
      if (gameSet && !gameSet.has(c.gameId)) continue;
      const mk = normalizeBaseMarketKey(c.marketKey);
      if (!counts.has(c.sport)) counts.set(c.sport, new Map());
      const map = counts.get(c.sport)!;
      map.set(mk, (map.get(mk) || 0) + 1);
    }

    return LEAGUE_ORDER.map(sport => {
      const map = counts.get(sport) || new Map<string, number>();
      const priority = getMarketPriority(sport);
      const keysSet = new Set<string>([...priority, ...map.keys()]);
      const stats = Array.from(keysSet)
        .filter(k => map.has(k) || priority.includes(k))
        .map(key => ({
          key,
          label: getMarketMeta(key).label,
          count: map.get(key) || 0,
        }))
        .sort((a, b) => {
          const ia = priority.indexOf(a.key);
          const ib = priority.indexOf(b.key);
          if (ia !== -1 || ib !== -1) {
            return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
          }
          return a.label.localeCompare(b.label);
        });
      const totalProps = Array.from(map.values()).reduce((sum, n) => sum + n, 0);
      return { sport, stats, totalProps };
    }).filter(g => g.totalProps > 0 || groupedGames.some(gg => gg.sport === g.sport));
  }, [candidatePool, selectedGames, groupedGames]);

  const statButtonLabel = useMemo(() => {
    if (!selectedStatSport || selectedStats.length === 0) return 'All Stats';
    if (selectedStats.length === 1) {
      return `${selectedStatSport} · ${getMarketMeta(selectedStats[0]).label}`;
    }
    return `${selectedStatSport} · ${selectedStats.length} Stats`;
  }, [selectedStatSport, selectedStats]);

  const effectivePoolSort: CandidateSortMode = !isPro && poolSort === 'ev' ? 'hit_rate' : poolSort;

  const qualifyingCandidates = useMemo(
    () =>
      getQualifyingCandidates(
        candidatePool,
        hitRateFilter,
        effectiveSelectedGames,
        'all',
        propTypeFilter,
        effectivePoolSort,
        effectiveSelectedTeam,
        customHitRate,
        selectedStatSport,
        selectedStats,
        includeUnders
      ),
    [
      candidatePool,
      hitRateFilter,
      effectiveSelectedGames,
      propTypeFilter,
      effectivePoolSort,
      effectiveSelectedTeam,
      customHitRate,
      selectedStatSport,
      selectedStats,
      includeUnders,
    ]
  );

  const effectiveReplaceSort: CandidateSortMode = !isPro && replaceSort === 'ev' ? 'hit_rate' : replaceSort;

  const replaceCandidates = useMemo(() => {
    if (replaceLegIdx === null) return [];
    const base = getQualifyingCandidates(
      candidatePool,
      hitRateFilter,
      effectiveSelectedGames,
      'all',
      propTypeFilter,
      effectiveReplaceSort,
      effectiveSelectedTeam,
      customHitRate,
      selectedStatSport,
      selectedStats,
      includeUnders
    );
    const q = replaceSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(c => {
      const hay = `${c.playerName} ${c.meta?.teamAbbr || ''} ${c.meta?.teamName || ''} ${c.matchup} ${c.sport} ${c.displayProp} ${c.marketLabel}`.toLowerCase();
      return hay.includes(q);
    });
  }, [
    replaceLegIdx,
    candidatePool,
    hitRateFilter,
    effectiveSelectedGames,
    propTypeFilter,
    effectiveReplaceSort,
    effectiveSelectedTeam,
    customHitRate,
    selectedStatSport,
    selectedStats,
    includeUnders,
    replaceSearch,
  ]);

  const handleSelectReplacement = (replacement: ParlayCandidate) => {
    if (replaceLegIdx === null) return;
    const legToSwap = currentLegs[replaceLegIdx];
    const nextLegs = [...currentLegs];
    nextLegs[replaceLegIdx] = replacement;
    const combinedDecimal = nextLegs.reduce((acc, l) => acc * l.decimalOdds, 1);
    const relativeError =
      targetMultiplier > 0 ? Math.abs(combinedDecimal - targetMultiplier) / targetMultiplier : 0;

    setCurrentLegs(nextLegs);
    if (legToSwap && expandedLegId === legToSwap.id) setExpandedLegId(replacement.id);
    if (legToSwap) {
      setLockedIds(prev => {
        const next = new Set(prev);
        next.delete(legToSwap.id);
        return next;
      });
    }
    setMatchResult(prev =>
      prev
        ? {
            ...prev,
            legs: nextLegs,
            combinedDecimal,
            combinedAmerican:
              combinedDecimal >= 2
                ? Math.round((combinedDecimal - 1) * 100)
                : Math.round(-100 / (combinedDecimal - 1)),
            relativeError,
            withinTolerance: nextLegs.length === legCount && relativeError <= 0.15,
          }
        : prev
    );
    setReplaceLegIdx(null);
    setReplaceSearch('');
  };

  // Core generator
  const runGenerate = useCallback(
    (overrides?: {
      targetMultiplier?: number;
      legCount?: number;
      hitRateFilter?: HitRateFilter;
      customHitRate?: CustomHitRate;
      selectedGames?: string[];
      selectedTeam?: string;
      selectedSport?: ActivePropSport | null;
      selectedStats?: string[];
      propTypeFilter?: PropTypeFilter;
      allowSameGame?: boolean;
      requireUniquePlayers?: boolean;
      includeUnders?: boolean;
      keepLocks?: boolean;
      preferRandomness?: boolean;
      isAuto?: boolean;
    }) => {
      if (!overrides?.isAuto) {
        userTouchedControlsRef.current = true;
      }
      const nextTarget = overrides?.targetMultiplier ?? targetMultiplier;
      const nextLegs = overrides?.legCount ?? legCount;
      const nextHit = overrides?.hitRateFilter ?? hitRateFilter;
      const nextCustomHit = overrides?.customHitRate ?? customHitRate;
      const nextGames = overrides?.selectedGames ?? effectiveSelectedGames;
      const nextTeam =
        nextGames.length === 1
          ? (overrides?.selectedTeam ?? selectedTeam)
          : 'all';
      const nextSport = overrides?.selectedSport !== undefined ? overrides.selectedSport : selectedStatSport;
      const nextStats = overrides?.selectedStats !== undefined ? overrides.selectedStats : selectedStats;
      const nextPropType = overrides?.propTypeFilter ?? propTypeFilter;
      const nextAllowSameGame = overrides?.allowSameGame ?? allowSameGame;
      const nextRequireUnique = overrides?.requireUniquePlayers ?? requireUniquePlayers;
      const nextIncludeUnders = overrides?.includeUnders ?? includeUnders;
      const keepLocks = overrides?.keepLocks ?? true;
      const preferRandomness = overrides?.preferRandomness ?? false;

      const lockedLegs = keepLocks ? currentLegs.filter(l => lockedIds.has(l.id)) : [];
      const excludeIds = preferRandomness
        ? new Set(currentLegs.filter(l => !lockedIds.has(l.id)).map(l => l.id))
        : undefined;

      const res = matchTrendParlay({
        candidates: candidatePool,
        targetMultiplier: nextTarget,
        legCount: nextLegs,
        hitRateFilter: nextHit,
        customHitRate: nextCustomHit,
        selectedGames: nextGames,
        selectedTeam: nextTeam,
        selectedMarket: 'all',
        selectedSport: nextSport,
        selectedStats: nextStats,
        propTypeFilter: nextPropType,
        lockedLegs,
        excludeIds,
        preferRandomness,
        allowSameGame: nextAllowSameGame,
        requireUniquePlayers: nextRequireUnique,
        includeUnders: nextIncludeUnders,
        prioritizeEv: isPro,
      });

      // Keep locked legs in their original row positions when rerolling/regenerating
      let orderedLegs = res.legs;
      if (keepLocks && lockedLegs.length > 0 && res.legs.length > 0) {
        const lockedIdSet = new Set(lockedLegs.map(l => l.id));
        const resById = new Map(res.legs.map(l => [l.id, l]));
        const unlockedQueue = res.legs.filter(l => !lockedIdSet.has(l.id));
        const slots: Array<ParlayCandidate | undefined> = Array.from(
          { length: res.legs.length },
          () => undefined
        );
        const overflowLocked: ParlayCandidate[] = [];

        currentLegs.forEach((leg, origIdx) => {
          if (!lockedIdSet.has(leg.id)) return;
          const kept = resById.get(leg.id);
          if (!kept) return;
          if (origIdx < slots.length && !slots[origIdx]) {
            slots[origIdx] = kept;
          } else {
            overflowLocked.push(kept);
          }
        });

        let qIdx = 0;
        let oIdx = 0;
        orderedLegs = slots.map(slot => {
          if (slot) return slot;
          if (oIdx < overflowLocked.length) return overflowLocked[oIdx++];
          return unlockedQueue[qIdx++] as ParlayCandidate;
        }).filter(Boolean);
      }

      swapHistoryRef.current.clear();
      setMatchResult(orderedLegs === res.legs ? res : { ...res, legs: orderedLegs });
      setCurrentLegs(orderedLegs);
      setExpandedLegId(prev => (prev && orderedLegs.some(l => l.id === prev) ? prev : null));
    },
    [
      allowSameGame,
      includeUnders,
      isPro,
      candidatePool,
      currentLegs,
      customHitRate,
      hitRateFilter,
      legCount,
      lockedIds,
      propTypeFilter,
      requireUniquePlayers,
      effectiveSelectedGames,
      selectedGames,
      selectedStatSport,
      selectedStats,
      selectedTeam,
      targetMultiplier,
    ]
  );

  // Auto-generate once the full candidate pool (including per-game alt ladders, trend logs & Pro EV context) finishes loading
  useEffect(() => {
    if (autoGeneratedRef.current || userTouchedControlsRef.current) return;
    if (gamesLoading || cachedPropsLoading || altSnapshotsLoading || trendsLoading) return;
    if (isProLoading || waitingForProMatchup) return;
    if (candidatePool.length < 3) return;
    autoGeneratedRef.current = true;
    runGenerate({ keepLocks: false, isAuto: true });
  }, [
    altSnapshotsLoading,
    cachedPropsLoading,
    candidatePool.length,
    gamesLoading,
    isProLoading,
    runGenerate,
    trendsLoading,
    waitingForProMatchup,
  ]);

  // Optional manual fetch for games missing from Firestore cache
  const handleLoadMissingProps = async (gamesToFetch: GameTile[]) => {
    const currentNow = Date.now();
    const upcomingGames = gamesToFetch.filter(g => !isGameStarted(g.commenceTime, currentNow));
    if (upcomingGames.length === 0) return;
    setFetchingGameProps(true);
    try {
      const nextMap = new Map(extraPropsByGame);
      await Promise.allSettled(
        upcomingGames.slice(0, 6).map(async g => {
          const params = new URLSearchParams({
            eventId: g.id,
            sport: g.sport,
            homeTeam: g.homeTeam,
            awayTeam: g.awayTeam,
            force: 'false',
          });
          const res = await fetchGamePropsCached(params);
          if (!res.ok) return;
          const data = res.data;
          if (data?.started) return;
          if (Array.isArray(data.props) && data.props.length > 0) {
            nextMap.set(
              g.id,
              data.props
                .filter((p: LoadedProp) => !p?.commenceTime || !isGameStarted(p.commenceTime, currentNow))
                .map((p: LoadedProp) => ({
                  ...p,
                  market: normalizeMarketKey(p.marketKey || p.market),
                }))
            );
          }
        })
      );
      setExtraPropsByGame(nextMap);
      toast({ title: 'Props Loaded', description: `Checked ${Math.min(upcomingGames.length, 6)} matchups.` });
    } catch {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not load game props.' });
    } finally {
      setFetchingGameProps(false);
    }
  };

  const handleSelectPresetMultiplier = (val: number) => {
    setTargetMultiplier(val);
    setCustomInput('');
    if (candidatePool.length > 0) {
      runGenerate({ targetMultiplier: val, keepLocks: true, preferRandomness: false });
    }
  };

  const handleCustomMultiplierChange = (raw: string) => {
    setCustomInput(raw);
    const parsed = parseFloat(raw);
    if (Number.isFinite(parsed) && parsed >= 1.1 && parsed <= 500) {
      setTargetMultiplier(parsed);
      if (candidatePool.length > 0) {
        runGenerate({ targetMultiplier: parsed, keepLocks: true, preferRandomness: false });
      }
    }
  };

  const isCustomMultiplierActive = customInput.trim() !== '';

  const handleSelectLegCount = (n: number) => {
    setLegCount(n);
    setCustomLegInput('');
    if (candidatePool.length > 0) {
      runGenerate({ legCount: n, keepLocks: true, preferRandomness: false });
    }
  };

  const handleCustomLegCountChange = (raw: string) => {
    setCustomLegInput(raw);
    const parsed = parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed >= 2 && parsed <= 25) {
      setLegCount(parsed);
      if (candidatePool.length > 0) {
        runGenerate({ legCount: parsed, keepLocks: true, preferRandomness: false });
      }
    }
  };

  const isCustomLegCountActive = customLegInput.trim() !== '';

  const handleSelectHitRate = (val: HitRateFilter) => {
    setHitRateFilter(val);
    if (candidatePool.length > 0) {
      runGenerate({ hitRateFilter: val, keepLocks: false, preferRandomness: false });
    }
  };

  const handleSelectPropType = (val: PropTypeFilter) => {
    setPropTypeFilter(val);
    if (candidatePool.length > 0) {
      runGenerate({ propTypeFilter: val, keepLocks: false, preferRandomness: false });
    }
  };

  const toggleGameSelection = (gameId: string) => {
    const nextGames = selectedGames.includes(gameId)
      ? selectedGames.filter(id => id !== gameId)
      : [...selectedGames, gameId];
    setSelectedGames(nextGames);
    setSelectedTeam('all');
    if (candidatePool.length > 0) {
      runGenerate({ selectedGames: nextGames, selectedTeam: 'all', keepLocks: false, preferRandomness: false });
    }
  };

  const toggleLeagueSelection = (sport: ActivePropSport) => {
    const leagueIds = (groupedGames.find(gr => gr.sport === sport)?.games || []).map(g => g.id);
    if (leagueIds.length === 0) return;
    const allSelected = leagueIds.every(id => selectedGames.includes(id));
    const nextGames = allSelected
      ? selectedGames.filter(id => !leagueIds.includes(id))
      : Array.from(new Set([...selectedGames, ...leagueIds]));
    setSelectedGames(nextGames);
    setSelectedTeam('all');
    if (candidatePool.length > 0) {
      runGenerate({ selectedGames: nextGames, selectedTeam: 'all', keepLocks: false, preferRandomness: false });
    }
  };

  const handleSelectTeam = (abbr: string) => {
    setSelectedTeam(abbr);
    if (candidatePool.length > 0) {
      runGenerate({ selectedTeam: abbr, keepLocks: false, preferRandomness: false });
    }
  };

  const toggleLock = (legId: string) => {
    setLockedIds(prev => {
      const next = new Set(prev);
      if (next.has(legId)) next.delete(legId);
      else next.add(legId);
      return next;
    });
  };

  const handleSwapLeg = (idx: number) => {
    const legToSwap = currentLegs[idx];
    if (!legToSwap) return;

    const history = swapHistoryRef.current.get(idx) || new Set<string>();
    history.add(legToSwap.id);
    swapHistoryRef.current.set(idx, history);

    let replacement = swapSingleLeg({
      candidates: candidatePool,
      currentLegs,
      legIndex: idx,
      targetMultiplier,
      hitRateFilter,
      customHitRate,
      selectedGames,
      selectedTeam: effectiveSelectedTeam,
      selectedMarket: 'all',
      selectedSport: selectedStatSport,
      selectedStats,
      propTypeFilter,
      recentlySeenIds: history,
      allowSameGame,
      requireUniquePlayers,
      includeUnders,
      prioritizeEv: isPro,
    });

    // Cycle back if every option was seen
    if (!replacement) {
      history.clear();
      history.add(legToSwap.id);
      replacement = swapSingleLeg({
        candidates: candidatePool,
        currentLegs,
        legIndex: idx,
        targetMultiplier,
        hitRateFilter,
        customHitRate,
        selectedGames,
        selectedTeam: effectiveSelectedTeam,
        selectedMarket: 'all',
        selectedSport: selectedStatSport,
        selectedStats,
        propTypeFilter,
        recentlySeenIds: history,
        allowSameGame,
        requireUniquePlayers,
        includeUnders,
        prioritizeEv: isPro,
      });
    }

    if (!replacement) {
      toast({
        variant: 'destructive',
        title: 'No Swap Available',
        description: 'No other qualifying leg matches the current filters and game correlation rule.',
      });
      return;
    }

    const nextLegs = [...currentLegs];
    nextLegs[idx] = replacement;
    const combinedDecimal = nextLegs.reduce((acc, l) => acc * l.decimalOdds, 1);
    const relativeError = targetMultiplier > 0 ? Math.abs(combinedDecimal - targetMultiplier) / targetMultiplier : 0;

    setCurrentLegs(nextLegs);
    if (expandedLegId === legToSwap.id) setExpandedLegId(replacement.id);
    setLockedIds(prev => {
      const next = new Set(prev);
      next.delete(legToSwap.id);
      return next;
    });
    setMatchResult(prev =>
      prev
        ? {
            ...prev,
            legs: nextLegs,
            combinedDecimal,
            combinedAmerican:
              combinedDecimal >= 2
                ? Math.round((combinedDecimal - 1) * 100)
                : Math.round(-100 / (combinedDecimal - 1)),
            relativeError,
            withinTolerance: nextLegs.length === legCount && relativeError <= 0.15,
          }
        : prev
    );
  };

  const handleFallbackAction = (action: ParlayFallbackAction) => {
    if (action.type === 'allow_same_player') {
      setRequireUniquePlayers(false);
      runGenerate({ requireUniquePlayers: false, keepLocks: true });
    } else if (action.type === 'relax_hit_rate' && action.nextHitRate) {
      setHitRateFilter(action.nextHitRate);
      runGenerate({ hitRateFilter: action.nextHitRate, keepLocks: true });
    } else if (action.type === 'adjust_legs' && action.nextLegCount) {
      setLegCount(action.nextLegCount);
      runGenerate({ legCount: action.nextLegCount, keepLocks: true });
    }
  };

  const betSlipPickIds = useMemo(
    () => new Set(betSlipPicks.map(p => p.id)),
    [betSlipPicks]
  );

  const getLegSlipPickId = (leg: ParlayCandidate) => {
    const pickText = `${leg.playerName} ${leg.marketLabel} - ${leg.pickString}`;
    return `${leg.marketId}-${pickText.replace(/\s/g, '')}`;
  };

  const toBetSlipPick = (leg: ParlayCandidate) => ({
    game: {
      id: leg.gameId,
      oddsApiId: leg.gameId,
      sport: leg.sport,
      startTime: leg.commenceTime,
      homeTeam: {
        id: '',
        name: leg.homeTeam,
        logo: getTeamLogo(leg.homeTeam, leg.sport, findTeamLogo(leg.homeTeam, logoIndex)),
        players: [],
      },
      awayTeam: {
        id: '',
        name: leg.awayTeam,
        logo: getTeamLogo(leg.awayTeam, leg.sport, findTeamLogo(leg.awayTeam, logoIndex)),
        players: [],
      },
    },
    pick: `${leg.playerName} ${leg.marketLabel} - ${leg.pickString}`,
    odds: leg.odds,
    betType: 'player_prop' as const,
    marketId: leg.marketId,
    playerId: leg.playerId,
    market: leg.marketLabel,
    line: leg.line,
  });

  const handleToggleSingleLegInSlip = (leg: ParlayCandidate) => {
    if (isGameStarted(leg.commenceTime, Date.now())) {
      toast({
        variant: 'destructive',
        title: 'Game has started',
        description: 'Player props close once a game begins.',
      });
      return;
    }

    const alreadyInSlip = betSlipPickIds.has(getLegSlipPickId(leg));
    addPick(toBetSlipPick(leg));

    if (!alreadyInSlip) {
      toast({
        title: 'Added to Bet Slip',
        description: `${leg.playerName} · ${leg.displayProp} (${formatOdds(leg.odds)})`,
      });
    }
  };

  const handleAddAllToSlip = () => {
    if (currentLegs.length === 0) return;
    const currentNow = Date.now();
    const upcomingLegs = currentLegs.filter(leg => !isGameStarted(leg.commenceTime, currentNow));
    if (upcomingLegs.length === 0) {
      setCurrentLegs([]);
      setMatchResult(null);
      toast({
        variant: 'destructive',
        title: 'Games have started',
        description: 'Player props close once a game begins.',
      });
      return;
    }
    if (upcomingLegs.length < currentLegs.length) {
      setCurrentLegs(upcomingLegs);
      toast({
        title: 'Started leg removed',
        description: `Only ${upcomingLegs.length} upcoming leg${upcomingLegs.length === 1 ? '' : 's'} were added to your slip.`,
      });
    }

    addPicks(upcomingLegs.map(toBetSlipPick));

    const addedMult = upcomingLegs.reduce((acc, l) => acc * l.decimalOdds, 1).toFixed(2);
    toast({
      title: 'Added to Bet Slip',
      description: `${upcomingLegs.length} leg${upcomingLegs.length === 1 ? '' : 's'} pushed to your sim slip (${addedMult}x).`,
    });
  };

  const gamesButtonLabel = useMemo(() => {
    if (selectedGames.length === 0) return 'All Games';
    if (selectedGames.length === 1) {
      const g = gamesById.get(selectedGames[0]);
      if (g) return `${getTeamCityName(g.awayTeam)} at ${getTeamCityName(g.homeTeam)}`;
    }
    const matchingFullLeague = groupedGames.find(
      gr =>
        gr.games.length === selectedGames.length &&
        gr.games.every(g => selectedGames.includes(g.id))
    );
    if (matchingFullLeague) {
      return `All ${matchingFullLeague.sport} (${matchingFullLeague.games.length})`;
    }
    return `${selectedGames.length} Games`;
  }, [selectedGames, gamesById, groupedGames]);

  const missingPropsGames = useMemo(() => {
    const targets =
      selectedGames.length > 0
        ? activeGameTiles.filter(g => selectedGames.includes(g.id))
        : activeGameTiles;
    return targets.filter(g => !rawPropsByGame.has(g.id));
  }, [activeGameTiles, selectedGames, rawPropsByGame]);

  const combinedDecimal = useMemo(
    () => (currentLegs.length > 0 ? currentLegs.reduce((acc, l) => acc * l.decimalOdds, 1) : 1),
    [currentLegs]
  );
  const combinedDecimalDisplay = combinedDecimal.toFixed(2);
  const combinedAmerican = useMemo(() => {
    if (currentLegs.length === 0 || combinedDecimal <= 1.0001) return 0;
    return combinedDecimal >= 2
      ? Math.round((combinedDecimal - 1) * 100)
      : Math.round(-100 / (combinedDecimal - 1));
  }, [currentLegs.length, combinedDecimal]);
  const mobileFilterSummary = `${hitRateFilter === 'custom' ? `${customHitRate.minHits}/${customHitRate.windowGames}` : hitRateFilter}${selectedDates.length > 0 ? ` · ${selectedDates.length}d` : ''}${selectedGames.length > 0 ? ` · ${selectedGames.length}g` : ''}${selectedStats.length > 0 ? ` · ${selectedStats.length}s` : ''}`;

  const unlockedCount = currentLegs.filter(l => !lockedIds.has(l.id)).length;
  const lockedCount = currentLegs.length - unlockedCount;
  const isInitialLoading = gamesLoading || cachedPropsLoading;
  const activeBetStyleOption =
    BEGINNER_BET_STYLE_OPTIONS.find(o => o.value === propTypeFilter) || BEGINNER_BET_STYLE_OPTIONS[0];
  const moreOptionsCount =
    (propTypeFilter !== 'all' ? 1 : 0) +
    (allowSameGame ? 1 : 0) +
    (!requireUniquePlayers ? 1 : 0) +
    (includeUnders ? 1 : 0);

  const currentLegIds = new Set(currentLegs.map(l => l.id));

  // Build unique NBA matchup key for current legs with Unders so we fetch opportunity flags once per game
  const nbaUnderMatchupKey = useMemo(() => {
    const keys = new Set<string>();
    for (const leg of currentLegs) {
      if (leg.sport === 'NBA' && leg.side === 'under' && leg.awayTeam && leg.homeTeam) {
        keys.add(`${leg.awayTeam}__${leg.homeTeam}`);
      }
    }
    return Array.from(keys).sort().join('|');
  }, [currentLegs]);

  useEffect(() => {
    let active = true;
    if (!nbaUnderMatchupKey) {
      setNbaOppMap({});
      return;
    }
    const pairs = nbaUnderMatchupKey.split('|').filter(Boolean);
    Promise.all(
      pairs.map(pair => {
        const [awayTeam, homeTeam] = pair.split('__');
        return fetchNbaOpportunity(awayTeam, homeTeam).catch(() => ({
          teamReports: [],
          byPlayerName: {} as Record<string, BeneficiaryOpportunity>,
        }));
      })
    ).then(results => {
      if (!active) return;
      const merged: Record<string, BeneficiaryOpportunity> = {};
      for (const r of results) {
        Object.assign(merged, r.byPlayerName || {});
      }
      setNbaOppMap(merged);
    });
    return () => {
      active = false;
    };
  }, [nbaUnderMatchupKey]);

  const getUnderTrapOpp = useCallback(
    (leg: ParlayCandidate): BeneficiaryOpportunity | undefined => {
      if (leg.sport !== 'NBA' || leg.side !== 'under') return undefined;
      const opp = nbaOppMap[normalizePlayerKey(leg.playerName)];
      if (!opp) return undefined;
      return doesOpportunityMatchMarket(opp, leg.marketKey) ? opp : undefined;
    },
    [nbaOppMap]
  );

  const underTrapCount = useMemo(
    () => currentLegs.reduce((acc, leg) => acc + (getUnderTrapOpp(leg) ? 1 : 0), 0),
    [currentLegs, getUnderTrapOpp]
  );

  // Fetch live injury reports once per active sport so GTD/Out warnings appear on player cards
  const activeInjurySportsKey = useMemo(() => {
    const sports = new Set<string>();
    for (const g of activeGameTiles) {
      if (g.sport === 'NBA' || g.sport === 'NFL') sports.add(g.sport);
    }
    return Array.from(sports).sort().join(',');
  }, [activeGameTiles]);

  useEffect(() => {
    let active = true;
    if (!activeInjurySportsKey) return;
    const sports = activeInjurySportsKey.split(',').filter(Boolean);
    Promise.allSettled(
      sports.map(async sport => {
        const res = await fetch(`/api/live-injuries?sport=${encodeURIComponent(sport)}`);
        if (!res.ok) return null;
        const json = await res.json();
        if (json?.success && json?.injuriesByTeam && typeof json.injuriesByTeam === 'object') {
          return { sport, data: json.injuriesByTeam as Record<string, LiveInjuryRecord[]> };
        }
        return null;
      })
    ).then(results => {
      if (!active) return;
      const next: Record<string, Record<string, LiveInjuryRecord[]>> = {};
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          next[r.value.sport] = r.value.data;
        }
      }
      if (Object.keys(next).length > 0) {
        setLiveInjuriesBySport(prev => ({ ...prev, ...next }));
      }
    });
    return () => {
      active = false;
    };
  }, [activeInjurySportsKey]);

  const getPlayerInjuryWarning = useCallback(
    (leg: ParlayCandidate): PlayerInjuryWarning | null => {
      const sportMap = liveInjuriesBySport[leg.sport];
      if (!sportMap) return null;
      return findPlayerInjuryWarning(sportMap, {
        playerName: leg.playerName,
        athleteId: leg.meta?.athleteId || (leg.playerId && /^\d+$/.test(leg.playerId) ? leg.playerId : undefined),
        teamName: leg.meta?.teamName,
        homeTeam: leg.homeTeam,
        awayTeam: leg.awayTeam,
      });
    },
    [liveInjuriesBySport]
  );

  const injuryWarningCount = useMemo(
    () => currentLegs.reduce((acc, leg) => acc + (getPlayerInjuryWarning(leg) ? 1 : 0), 0),
    [currentLegs, getPlayerInjuryWarning]
  );
  const replacingLeg = replaceLegIdx !== null ? currentLegs[replaceLegIdx] : null;

  return (
    <div className="container mx-auto px-2.5 sm:px-4 py-1 sm:py-5 md:px-6 md:py-7 max-w-6xl space-y-3 sm:space-y-6">
      {/* Mobile Header (< lg) */}
      <MobileParlayHeader
        trendsLoading={trendsLoading}
        trendsProgress={trendsProgress}
        unlockedCount={unlockedCount}
        onReroll={() => runGenerate({ keepLocks: true, preferRandomness: true })}
      />

      {/* Minimalist Desktop Header (lg+) */}
      <header className="hidden lg:flex items-center justify-between gap-4 pb-4 border-b border-white/5">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/player-props"
            className="text-xs font-medium text-slate-500 hover:text-[#F8FAFC] inline-flex items-center gap-1 transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Props</span>
          </Link>
          <span className="h-3.5 w-px bg-white/10 hidden sm:block" />
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[#F8FAFC] truncate">
            Parlay Builder
          </h1>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums shrink-0">
          {trendsLoading ? (
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
              <span>Trends {trendsProgress.done}/{trendsProgress.total}</span>
            </span>
          ) : (
            <span className="hidden sm:inline">
              {candidatePool.length.toLocaleString()} props · {gamesWithPropsCount} games
            </span>
          )}
        </div>
      </header>

      {/* Mobile Filters Slide-Up Backdrop */}
      {mobileFiltersOpen && (
        <button
          type="button"
          aria-label="Close filters"
          onClick={() => setMobileFiltersOpen(false)}
          className="lg:hidden fixed inset-0 z-40 bg-black/65 backdrop-blur-[2px]"
        />
      )}

      {/* Modern 2-Column Desktop Layout: Left Filter Panel | Right Parlay + Pool */}
      <div className="grid grid-cols-1 lg:grid-cols-[304px_minmax(0,1fr)] gap-3 sm:gap-6 items-start">
        {/* LEFT RAIL (Desktop) / Slide-Up Filters Drawer (Mobile) */}
        <aside
          className={`${
            mobileFiltersOpen
              ? 'fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-50 max-h-[75dvh] overflow-y-auto overscroll-contain rounded-t-2xl border-t border-white/15 bg-[#0c141a] p-4 pb-6 shadow-2xl space-y-3'
              : 'hidden'
          } lg:block lg:static lg:inset-auto lg:z-auto lg:max-h-none lg:overflow-visible lg:rounded-xl lg:border-0 lg:sticky lg:top-16 lg:bg-white/[0.025] lg:p-5 lg:shadow-none lg:space-y-5`}
        >
          {/* Mobile Filters Sheet Header */}
          <div className="lg:hidden flex items-center justify-between pb-2.5 border-b border-white/10">
            <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
              <SlidersHorizontal className="h-4 w-4 text-teal-300" />
              Filters
            </span>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="h-8 px-3 rounded-lg bg-emerald-400 text-slate-950 text-xs font-bold"
            >
              Done
            </button>
          </div>

          {/* Target Payout (Desktop rail; mobile uses big-button dock below chain) */}
          <div className="hidden lg:block space-y-2.5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 block">
              Target Payout
            </span>
            <div className="flex items-center gap-1.5">
              <div
                className="grid grid-cols-4 flex-1 bg-white/[0.03] p-1 rounded-lg gap-0.5"
                role="group"
                aria-label="Target payout presets"
              >
                {TARGET_MULTIPLIER_PRESETS.map(preset => {
                  const active = !isCustomMultiplierActive && Math.abs(targetMultiplier - preset) < 0.001;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleSelectPresetMultiplier(preset)}
                      className={`py-1.5 rounded-md text-xs font-medium tabular-nums transition-colors ${
                        active
                          ? 'bg-white/[0.12] text-[#F8FAFC] font-semibold shadow-sm'
                          : 'text-slate-400 hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                      }`}
                    >
                      {preset}x
                    </button>
                  );
                })}
              </div>
              <div className="relative w-[76px] shrink-0">
                <input
                  type="number"
                  min="1.1"
                  max="500"
                  step="0.1"
                  value={customInput}
                  placeholder="Custom"
                  onChange={e => handleCustomMultiplierChange(e.target.value)}
                  aria-label="Custom payout multiplier"
                  className={`w-full h-[36px] rounded-lg text-xs font-medium tabular-nums placeholder:font-sans placeholder:font-normal placeholder:text-slate-500 focus:outline-none transition-colors ${
                    isCustomMultiplierActive
                      ? 'pl-2.5 pr-4 font-mono bg-white/[0.12] text-[#F8FAFC] ring-1 ring-white/20'
                      : 'px-2 text-center bg-white/[0.03] text-slate-300 hover:bg-white/[0.05] focus:bg-white/[0.06] focus:ring-1 focus:ring-white/20'
                  }`}
                />
                {isCustomMultiplierActive && (
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-mono text-slate-300">
                    x
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Number of Picks (Desktop rail; mobile uses big-button dock below chain) */}
          <div className="hidden lg:block space-y-2 sm:space-y-2.5 pt-3 sm:pt-4 border-t border-white/5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 block">
              Picks
            </span>
            <div className="flex items-center gap-1.5">
              <div
                className="grid grid-cols-5 flex-1 bg-white/[0.03] p-1 rounded-lg gap-0.5"
                role="group"
                aria-label="Number of picks"
              >
                {LEG_COUNT_OPTIONS.map(n => {
                  const active = !isCustomLegCountActive && legCount === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => handleSelectLegCount(n)}
                      className={`py-1.5 rounded-md text-xs font-medium tabular-nums transition-colors ${
                        active
                          ? 'bg-white/[0.12] text-[#F8FAFC] font-semibold shadow-sm'
                          : 'text-slate-400 hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                      }`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
              <div className="relative w-[76px] shrink-0">
                <input
                  type="number"
                  min="2"
                  max="25"
                  step="1"
                  value={customLegInput}
                  placeholder="Custom"
                  onChange={e => handleCustomLegCountChange(e.target.value)}
                  aria-label="Custom number of picks"
                  className={`w-full h-[36px] rounded-lg px-2 text-xs font-medium tabular-nums placeholder:font-sans placeholder:font-normal placeholder:text-slate-500 focus:outline-none transition-colors ${
                    isCustomLegCountActive
                      ? 'font-mono text-center bg-white/[0.12] text-[#F8FAFC] ring-1 ring-white/20'
                      : 'text-center bg-white/[0.03] text-slate-300 hover:bg-white/[0.05] focus:bg-white/[0.06] focus:ring-1 focus:ring-white/20'
                  }`}
                />
              </div>
            </div>
          </div>

          {/* Filters container (always visible inside mobile sheet & desktop rail) */}
          <div className="block space-y-3 sm:space-y-5">
          {/* Player Hit Rate */}
          <div className="space-y-2 sm:space-y-2.5 pt-3 sm:pt-4 border-t border-white/5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 block">
              Player Hit Rate
            </span>
            <div
              className="grid grid-cols-5 bg-white/[0.03] p-1 rounded-lg gap-0.5"
              role="group"
              aria-label="Player hit rate"
            >
              {HIT_RATE_OPTIONS.map(opt => {
                const active = hitRateFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setHitRateFilter(opt.value);
                      if (candidatePool.length > 0) {
                        runGenerate({
                          hitRateFilter: opt.value,
                          customHitRate,
                          keepLocks: false,
                          preferRandomness: false,
                        });
                      }
                    }}
                    className={`py-1.5 rounded-md text-[11px] font-medium tabular-nums whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-white/[0.12] text-[#F8FAFC] font-semibold shadow-sm'
                        : 'text-slate-400 hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {hitRateFilter === 'custom' && (
              <div className="flex items-center flex-wrap gap-1.5 rounded-lg bg-white/[0.03] px-3 py-2 text-xs text-slate-400">
                <span>At least</span>
                <input
                  type="number"
                  min={1}
                  max={customWindowGames}
                  value={customMinHits}
                  onChange={e => {
                    const nextHits = Math.max(1, Math.min(customWindowGames, Number(e.target.value) || 1));
                    setCustomMinHits(nextHits);
                    if (candidatePool.length > 0) {
                      runGenerate({
                        hitRateFilter: 'custom',
                        customHitRate: { minHits: nextHits, windowGames: customWindowGames },
                        keepLocks: false,
                      });
                    }
                  }}
                  aria-label="Minimum hits"
                  className="w-11 h-7 rounded-md bg-white/[0.06] px-1.5 text-center font-mono text-xs font-medium text-[#F8FAFC] focus:outline-none focus:ring-1 focus:ring-white/25"
                />
                <span>of last</span>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={customWindowGames}
                  onChange={e => {
                    const nextWin = Math.max(1, Math.min(15, Number(e.target.value) || 5));
                    const clampedHits = Math.min(customMinHits, nextWin);
                    setCustomWindowGames(nextWin);
                    setCustomMinHits(clampedHits);
                    if (candidatePool.length > 0) {
                      runGenerate({
                        hitRateFilter: 'custom',
                        customHitRate: { minHits: clampedHits, windowGames: nextWin },
                        keepLocks: false,
                      });
                    }
                  }}
                  aria-label="Window games"
                  className="w-11 h-7 rounded-md bg-white/[0.06] px-1.5 text-center font-mono text-xs font-medium text-[#F8FAFC] focus:outline-none focus:ring-1 focus:ring-white/25"
                />
                <span>games</span>
              </div>
            )}
          </div>

          {/* Date & Game Filters: side-by-side on mobile, stacked on desktop */}
          <div
            className={`${
              availableDates.length > 0
                ? 'grid grid-cols-2 gap-2 sm:grid-cols-1 sm:gap-0 sm:space-y-5 pt-3 sm:pt-0 border-t border-white/5 sm:border-t-0'
                : 'space-y-3 sm:space-y-5'
            }`}
          >
          {/* Date Filter (expandable multi-select dropdown matching Game and Stats) */}
          {availableDates.length > 0 && (
            <div className="space-y-1.5 sm:space-y-2.5 sm:pt-4 sm:border-t sm:border-white/5 min-w-0">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 block">
                Date
              </span>
              <Popover open={datesOpen} onOpenChange={setDatesOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={`w-full h-[36px] px-3 rounded-lg border border-white/5 text-xs font-medium flex items-center justify-between gap-2 transition-colors ${
                      selectedDates.length > 0
                        ? 'bg-white/[0.08] text-[#F8FAFC]'
                        : 'bg-white/[0.03] text-slate-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    <span className="truncate">{datesButtonLabel}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="start"
                  className="w-64 max-w-[calc(100vw-2rem)] p-0 bg-[#111520] border-white/10 text-slate-200 shadow-2xl"
                >
                  <div className="px-3 py-2 border-b border-white/5 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                      Select Dates
                    </span>
                    {selectedDates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDates([]);
                          setSelectedGames([]);
                          setSelectedTeam('all');
                          if (candidatePool.length > 0) {
                            runGenerate({
                              selectedGames: [],
                              selectedTeam: 'all',
                              keepLocks: false,
                            });
                          }
                        }}
                        className="text-xs text-slate-300 hover:text-[#F8FAFC] font-medium shrink-0"
                      >
                        All Dates
                      </button>
                    )}
                  </div>
                  <div className="p-1.5 space-y-0.5">
                    {availableDates.map(d => {
                      const isSelected = selectedDates.includes(d.key);
                      return (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() => {
                            const rawNext = isSelected
                              ? selectedDates.filter(k => k !== d.key)
                              : [...selectedDates, d.key];
                            const nextDates =
                              rawNext.length === availableDates.length ? [] : rawNext;
                            setSelectedDates(nextDates);
                            setSelectedGames([]);
                            setSelectedTeam('all');
                            if (candidatePool.length > 0) {
                              let nextGames: string[] = [];
                              if (nextDates.length > 0) {
                                const nextSet = new Set(nextDates);
                                const ids = activeGameTiles
                                  .filter(g => nextSet.has(new Date(g.commenceTime).toLocaleDateString('en-CA')))
                                  .map(g => g.id);
                                nextGames = ids.length > 0 ? ids : ['__no_games_on_date__'];
                              }
                              runGenerate({
                                selectedGames: nextGames,
                                selectedTeam: 'all',
                                keepLocks: false,
                              });
                            }
                          }}
                          className="w-full px-2.5 py-2 rounded-md flex items-center justify-between gap-2 text-xs hover:bg-white/[0.06] transition-colors text-left"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                isSelected
                                  ? 'bg-indigo-600 border-indigo-500 text-white'
                                  : 'border-white/20 bg-white/[0.02]'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" />}
                            </span>
                            <span className={isSelected ? 'text-white font-semibold' : 'text-slate-300'}>
                              {d.label}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                            {d.count} {d.count === 1 ? 'game' : 'games'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          )}

          {/* Game Filter (always visible) */}
          <div className={`space-y-1.5 sm:space-y-2.5 min-w-0 ${availableDates.length > 0 ? 'sm:pt-4 sm:border-t sm:border-white/5' : 'pt-3 sm:pt-4 border-t border-white/5'}`}>
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 block">
              Game
            </span>
            <Popover
              open={gamesOpen}
              onOpenChange={open => {
                setGamesOpen(open);
                if (!open) setActiveGameLeague(null);
              }}
            >
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={`w-full h-[36px] px-3 rounded-lg border border-white/5 text-xs font-medium flex items-center justify-between gap-2 transition-colors ${
                    selectedGames.length > 0
                      ? 'bg-white/[0.08] text-[#F8FAFC]'
                      : 'bg-white/[0.03] text-slate-300 hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="truncate">{gamesButtonLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="w-80 max-w-[calc(100vw-2rem)] p-0 bg-[#111520] border-white/10 text-slate-200 shadow-2xl"
              >
                <div className="px-3 py-2 border-b border-white/5 flex items-center justify-between gap-2">
                  {activeGameLeague ? (
                    <button
                      type="button"
                      onClick={() => setActiveGameLeague(null)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-300 hover:text-[#F8FAFC] transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Leagues</span>
                      <span className="text-slate-600 mx-0.5">/</span>
                      <span className="text-[#F8FAFC] font-semibold">{activeGameLeague}</span>
                    </button>
                  ) : (
                    <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                      Select League
                    </span>
                  )}
                  {selectedGames.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGames([]);
                        setSelectedTeam('all');
                        if (candidatePool.length > 0) {
                          const fallbackGames =
                            dateFilteredGameIds !== null
                              ? dateFilteredGameIds.length > 0
                                ? dateFilteredGameIds
                                : ['__no_games_on_date__']
                              : [];
                          runGenerate({ selectedGames: fallbackGames, selectedTeam: 'all', keepLocks: false });
                        }
                      }}
                      className="text-xs text-slate-300 hover:text-[#F8FAFC] font-medium shrink-0"
                    >
                      All Games
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto">
                  {groupedGames.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center">No upcoming games found.</div>
                  ) : !activeGameLeague ? (
                    <div className="p-1.5 space-y-0.5">
                      {groupedGames.map(group => {
                        const selectedInLeague = group.games.filter(g => selectedGames.includes(g.id)).length;
                        const allLeagueSelected =
                          group.games.length > 0 && selectedInLeague === group.games.length;
                        return (
                          <div
                            key={group.sport}
                            className="w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 hover:bg-white/[0.06] text-slate-200 transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  toggleLeagueSelection(group.sport);
                                }}
                                aria-label={
                                  allLeagueSelected
                                    ? `Deselect all ${group.sport} games`
                                    : `Select all ${group.sport} games`
                                }
                                title={
                                  allLeagueSelected
                                    ? `Deselect all ${group.sport}`
                                    : `Select whole ${group.sport} league`
                                }
                                className={`w-4 h-4 rounded-[4px] flex items-center justify-center shrink-0 transition-colors ${
                                  allLeagueSelected
                                    ? 'bg-[#F8FAFC] text-slate-950'
                                    : selectedInLeague > 0
                                      ? 'bg-emerald-500/30 ring-1 ring-emerald-400/70'
                                      : 'bg-white/[0.06] ring-1 ring-white/15 hover:ring-white/35'
                                }`}
                              >
                                {allLeagueSelected && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                                {!allLeagueSelected && selectedInLeague > 0 && (
                                  <span className="w-1.5 h-1.5 rounded-[1px] bg-emerald-400" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setActiveGameLeague(group.sport)}
                                className="flex items-center gap-2 min-w-0 flex-1 py-1 text-left"
                              >
                                <span className="text-xs font-semibold text-[#F8FAFC]">
                                  {group.sport}
                                </span>
                                {selectedInLeague > 0 && (
                                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 tabular-nums">
                                    {allLeagueSelected ? 'All' : `${selectedInLeague} selected`}
                                  </span>
                                )}
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveGameLeague(group.sport)}
                              className="flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-slate-300 shrink-0 tabular-nums py-1 pl-1"
                            >
                              <span>
                                {group.games.length} {group.games.length === 1 ? 'game' : 'games'}
                              </span>
                              <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-1.5 space-y-0.5">
                      {(() => {
                        const leagueGames =
                          groupedGames.find(gr => gr.sport === activeGameLeague)?.games || [];
                        const allLeagueSelected =
                          leagueGames.length > 0 &&
                          leagueGames.every(g => selectedGames.includes(g.id));
                        return leagueGames.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => toggleLeagueSelection(activeGameLeague)}
                            className={`w-full px-2 py-2 mb-1 rounded-md border-b border-white/5 flex items-center justify-between gap-2 text-left transition-colors ${
                              allLeagueSelected
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-white/[0.03] hover:bg-white/[0.06] text-[#F8FAFC]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-3.5 h-3.5 rounded-[4px] flex items-center justify-center shrink-0 transition-colors ${
                                  allLeagueSelected
                                    ? 'bg-emerald-400 text-slate-950'
                                    : 'bg-white/[0.06] ring-1 ring-white/20'
                                }`}
                              >
                                {allLeagueSelected && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                              </span>
                              <span className="text-xs font-semibold">
                                All {activeGameLeague} games
                              </span>
                            </div>
                            <span className="text-[11px] opacity-75 tabular-nums shrink-0">
                              {leagueGames.length}
                            </span>
                          </button>
                        ) : null;
                      })()}
                      {(groupedGames.find(gr => gr.sport === activeGameLeague)?.games || []).map(g => {
                        const checked = selectedGames.includes(g.id);
                        const hasProps = rawPropsByGame.has(g.id);
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => toggleGameSelection(g.id)}
                            className={`w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 text-left transition-colors ${
                              checked ? 'bg-white/[0.08] text-[#F8FAFC]' : 'hover:bg-white/[0.04] text-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-3.5 h-3.5 rounded-[4px] flex items-center justify-center shrink-0 transition-colors ${
                                  checked
                                    ? 'bg-[#F8FAFC] text-slate-950'
                                    : 'bg-white/[0.06] ring-1 ring-white/15'
                                }`}
                              >
                                {checked && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                              </span>
                              <TeamLogoImg src={getTeamLogo(g.awayTeam, g.sport, findTeamLogo(g.awayTeam, logoIndex))} name={g.awayTeam} size="xs" />
                              <span className="text-xs truncate">
                                {getTeamCityName(g.awayTeam)} @ {getTeamCityName(g.homeTeam)}
                              </span>
                              <TeamLogoImg src={getTeamLogo(g.homeTeam, g.sport, findTeamLogo(g.homeTeam, logoIndex))} name={g.homeTeam} size="xs" />
                            </div>
                            <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                              {hasProps ? `${rawPropsByGame.get(g.id)!.length}` : '—'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </PopoverContent>
            </Popover>

            {selectedGames.length === 1 && singleGameTeams.length > 0 && (
              <div
                className="grid grid-cols-3 rounded-lg bg-white/[0.03] p-1 gap-0.5"
                role="group"
                aria-label="Filter by team"
              >
                <button
                  type="button"
                  onClick={() => handleSelectTeam('all')}
                  className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                    selectedTeam === 'all'
                      ? 'bg-white/[0.12] text-[#F8FAFC] font-semibold'
                      : 'text-slate-400 hover:text-[#F8FAFC]'
                  }`}
                >
                  Both
                </button>
                {singleGameTeams.map(t => (
                  <button
                    key={t.abbr}
                    type="button"
                    onClick={() => handleSelectTeam(t.abbr)}
                    className={`py-1.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                      selectedTeam === t.abbr
                        ? 'bg-white/[0.12] text-[#F8FAFC] font-semibold'
                        : 'text-slate-400 hover:text-[#F8FAFC]'
                    }`}
                  >
                    {t.logo && <TeamLogoImg src={t.logo} name={t.name || t.abbr} size="xs" />}
                    <span>{t.abbr}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Sport-first Stat Filter (dropdown, no pills) */}
          </div>
          <div className="space-y-2 sm:space-y-2.5 pt-3 sm:pt-4 border-t border-white/5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 block">
              Stat
            </span>
            <Popover
              open={statMenuOpen}
              onOpenChange={open => {
                setStatMenuOpen(open);
                if (!open) setStatMenuSport(null);
              }}
            >
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={`w-full h-[36px] px-3 rounded-lg border border-white/5 text-xs font-medium flex items-center justify-between gap-2 transition-colors ${
                    selectedStatSport && selectedStats.length > 0
                      ? 'bg-white/[0.08] text-[#F8FAFC]'
                      : 'bg-white/[0.03] text-slate-300 hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="truncate">{statButtonLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="w-80 max-w-[calc(100vw-2rem)] p-0 bg-[#111520] border-white/10 text-slate-200 shadow-2xl"
              >
                <div className="px-3 py-2 border-b border-white/5 flex items-center justify-between gap-2">
                  {statMenuSport ? (
                    <button
                      type="button"
                      onClick={() => setStatMenuSport(null)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-300 hover:text-[#F8FAFC] transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Sports</span>
                      <span className="text-slate-600 mx-0.5">/</span>
                      <span className="text-[#F8FAFC] font-semibold">{statMenuSport}</span>
                    </button>
                  ) : (
                    <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                      Select Sport
                    </span>
                  )}
                  {(selectedStatSport || selectedStats.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStatSport(null);
                        setSelectedStats([]);
                        if (candidatePool.length > 0) {
                          runGenerate({ selectedSport: null, selectedStats: [], keepLocks: false });
                        }
                      }}
                      className="text-xs text-slate-300 hover:text-[#F8FAFC] font-medium shrink-0"
                    >
                      All Stats
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto">
                  {availableStatsBySport.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center">No sports available.</div>
                  ) : !statMenuSport ? (
                    <div className="p-1.5 space-y-0.5">
                      {availableStatsBySport.map(group => {
                        const activeCount = selectedStatSport === group.sport ? selectedStats.length : 0;
                        return (
                          <button
                            key={group.sport}
                            type="button"
                            onClick={() => setStatMenuSport(group.sport)}
                            className="w-full px-2.5 py-2.5 rounded-md flex items-center justify-between gap-2 text-left hover:bg-white/[0.06] text-slate-200 transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs font-semibold text-[#F8FAFC]">
                                {group.sport}
                              </span>
                              {activeCount > 0 && (
                                <span className="text-[10px] font-medium text-emerald-400 tabular-nums">
                                  ({activeCount} selected)
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 shrink-0 tabular-nums">
                              <span>
                                {group.stats.length} {group.stats.length === 1 ? 'stat' : 'stats'}
                              </span>
                              <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-1.5 space-y-0.5">
                      {(availableStatsBySport.find(g => g.sport === statMenuSport)?.stats || []).map(stat => {
                        const checked = selectedStatSport === statMenuSport && selectedStats.includes(stat.key);
                        return (
                          <button
                            key={stat.key}
                            type="button"
                            onClick={() => {
                              const baseStats = selectedStatSport === statMenuSport ? selectedStats : [];
                              const nextStats = baseStats.includes(stat.key)
                                ? baseStats.filter(k => k !== stat.key)
                                : [...baseStats, stat.key];
                              const nextSport = nextStats.length > 0 ? statMenuSport : null;
                              setSelectedStatSport(nextSport);
                              setSelectedStats(nextStats);
                              if (candidatePool.length > 0) {
                                runGenerate({
                                  selectedSport: nextSport,
                                  selectedStats: nextStats,
                                  keepLocks: false,
                                });
                              }
                            }}
                            className={`w-full px-2 py-2 rounded-md flex items-center justify-between gap-2 text-left transition-colors ${
                              checked ? 'bg-white/[0.08] text-[#F8FAFC]' : 'hover:bg-white/[0.04] text-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-3.5 h-3.5 rounded-[4px] flex items-center justify-center shrink-0 transition-colors ${
                                  checked
                                    ? 'bg-[#F8FAFC] text-slate-950'
                                    : 'bg-white/[0.06] ring-1 ring-white/15'
                                }`}
                              >
                                {checked && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                              </span>
                              <span className="text-xs truncate">{stat.label}</span>
                            </div>
                            <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                              {stat.count > 0 ? stat.count : '—'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* Collapsible More Options */}
          <div className="border-t border-white/5 pt-4 mt-4">
            <button
              type="button"
              onClick={() => setMoreOptionsOpen(v => !v)}
              aria-expanded={moreOptionsOpen}
              className="w-full flex items-center justify-between gap-2 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <span>More options</span>
                {moreOptionsCount > 0 && (
                  <span className="text-[11px] font-medium text-slate-300 tabular-nums">
                    ({moreOptionsCount})
                  </span>
                )}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-150 ${
                  moreOptionsOpen ? 'rotate-180 text-slate-300' : ''
                }`}
              />
            </button>

            {moreOptionsOpen && (
              <div className="mt-4 space-y-4">
                {/* Include Unders toggle (off by default to keep picks focused on Overs) */}
                <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                  <span className="text-xs text-slate-300 leading-tight">
                    Include unders
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeUnders}
                    onClick={() => {
                      const checked = !includeUnders;
                      setIncludeUnders(checked);
                      if (candidatePool.length > 0) {
                        runGenerate({ includeUnders: checked, keepLocks: false });
                      }
                    }}
                    className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30 ${
                      includeUnders ? 'bg-emerald-500/80' : 'bg-white/10'
                    }`}
                  >
                    <span
                      className={`pointer-events-none block h-3 w-3 rounded-full bg-[#F8FAFC] shadow-sm transition-transform duration-150 ${
                        includeUnders ? 'translate-x-3.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </label>

                {/* Bet Style */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                    Bet style
                  </span>
                  <div
                    className="grid grid-cols-3 rounded-lg bg-white/[0.03] p-1 gap-0.5"
                    role="group"
                    aria-label="Bet style"
                  >
                    {BEGINNER_BET_STYLE_OPTIONS.map(opt => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSelectPropType(opt.value)}
                        className={`py-1.5 px-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                          propTypeFilter === opt.value
                            ? 'bg-white/[0.12] text-[#F8FAFC] font-semibold'
                            : 'text-slate-400 hover:text-[#F8FAFC]'
                        }`}
                      >
                        {opt.value === 'alt' ? 'Alternates' : opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Sleek Compact Switches */}
                <div className="space-y-2.5 pt-1">
                  <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                    <span className="text-xs text-slate-300 leading-tight">
                      Same-game picks
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={allowSameGame || selectedGames.length === 1}
                      disabled={selectedGames.length === 1}
                      onClick={() => {
                        const checked = !allowSameGame;
                        setAllowSameGame(checked);
                        if (candidatePool.length > 0) {
                          runGenerate({ allowSameGame: checked, keepLocks: true });
                        }
                      }}
                      className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30 disabled:opacity-40 disabled:cursor-not-allowed ${
                        allowSameGame || selectedGames.length === 1
                          ? 'bg-emerald-500/80'
                          : 'bg-white/10'
                      }`}
                    >
                      <span
                        className={`pointer-events-none block h-3 w-3 rounded-full bg-[#F8FAFC] shadow-sm transition-transform duration-150 ${
                          allowSameGame || selectedGames.length === 1
                            ? 'translate-x-3.5'
                            : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </label>

                  <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                    <span className="text-xs text-slate-300 leading-tight">
                      One pick per player
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={requireUniquePlayers}
                      onClick={() => {
                        const checked = !requireUniquePlayers;
                        setRequireUniquePlayers(checked);
                        if (candidatePool.length > 0) {
                          runGenerate({ requireUniquePlayers: checked, keepLocks: true });
                        }
                      }}
                      className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30 ${
                        requireUniquePlayers
                          ? 'bg-emerald-500/80'
                          : 'bg-white/10'
                      }`}
                    >
                      <span
                        className={`pointer-events-none block h-3 w-3 rounded-full bg-[#F8FAFC] shadow-sm transition-transform duration-150 ${
                          requireUniquePlayers
                            ? 'translate-x-3.5'
                            : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </label>
                </div>
              </div>
            )}
          </div>
          </div>
        </aside>

        {/* RIGHT COLUMN: Generated Parlay Card + Browse All Matching Picks */}
        <main className="space-y-4 min-w-0">
          {/* Missing Cached Props Notice */}
          {!isInitialLoading && selectedGames.length > 0 && missingPropsGames.length > 0 && (
            <div className="rounded-xl bg-amber-500/[0.06] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <p className="text-xs text-slate-300">
                  No picks loaded for:{' '}
                  <span className="font-medium text-[#F8FAFC]">
                    {missingPropsGames.map(g => `${getTeamCityName(g.awayTeam)} @ ${getTeamCityName(g.homeTeam)}`).join(', ')}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={fetchingGameProps}
                onClick={() => handleLoadMissingProps(missingPropsGames)}
                className="h-8 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[#F8FAFC] text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                {fetchingGameProps && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Load Game Picks
              </button>
            </div>
          )}

          {/* Smart Fallback Banner */}
          {matchResult && matchResult.fallbackReason && (
            <div className="rounded-xl bg-amber-500/[0.06] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <p className="text-xs text-slate-300 leading-relaxed">{matchResult.fallbackReason}</p>
              </div>
              {matchResult.fallbackActions.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  {matchResult.fallbackActions.map((action, i) => (
                    <button
                      key={`${action.type}-${i}`}
                      type="button"
                      onClick={() => handleFallbackAction(action)}
                      className="h-7 px-2.5 rounded-md bg-white/[0.08] hover:bg-white/[0.14] text-[#F8FAFC] text-[11px] font-medium tabular-nums transition-colors whitespace-nowrap"
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Main Parlay Card */}
          {isInitialLoading || (!matchResult && (altSnapshotsLoading || trendsLoading)) || (gamesWithPropsCount > 0 && candidatePool.length === 0 && trendsLoading) ? (
            <div className="rounded-xl bg-white/[0.025] py-16 flex flex-col items-center justify-center gap-3 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-slate-300" />
              <p className="text-xs">
                {trendsLoading
                  ? `Checking recent games (${trendsProgress.done}/${trendsProgress.total})...`
                  : altSnapshotsLoading
                    ? 'Loading alternate lines...'
                    : 'Loading upcoming games and picks...'}
              </p>
            </div>
          ) : propsLoadError ? (
            <div className="rounded-xl bg-white/[0.025] py-12 px-6 text-center">
              <div className="inline-flex items-center gap-2 text-sm font-medium text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{propsLoadError}</span>
              </div>
            </div>
          ) : gamesWithPropsCount === 0 ? (
            <div className="rounded-xl bg-white/[0.025] py-14 px-6 text-center space-y-3">
              <p className="text-sm font-medium text-slate-300">No player picks are loaded yet.</p>
              {missingPropsGames.length > 0 && (
                <button
                  type="button"
                  disabled={fetchingGameProps}
                  onClick={() => handleLoadMissingProps(missingPropsGames)}
                  className="h-9 px-4 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[#F8FAFC] text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {fetchingGameProps && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Load Upcoming Game Picks
                </button>
              )}
            </div>
          ) : currentLegs.length === 0 ? (
            <div className="rounded-xl bg-white/[0.025] py-14 px-6 text-center space-y-3">
              <p className="text-sm font-medium text-slate-300">
                No picks matched these filters. Try lowering the hit rate.
              </p>
              {hitRateFilter !== '4/5+' && (
                <button
                  type="button"
                  onClick={() => {
                    setHitRateFilter('4/5+');
                    runGenerate({ hitRateFilter: '4/5+', keepLocks: false });
                  }}
                  className="h-8 px-3.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[#F8FAFC] text-xs font-medium transition-colors"
                >
                  Switch to 4/5
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile (< lg): Glowing Radial Multiplier Gauge + Target/Pick Dock + Parlay Cards */}
              <div className="lg:hidden space-y-3.5">
                <div className="space-y-0">
                  <ParlayMultiplierGauge
                    combinedDecimal={combinedDecimal}
                    combinedDecimalDisplay={combinedDecimalDisplay}
                    combinedAmerican={combinedAmerican}
                    formatOdds={formatOdds}
                    targetMultiplier={targetMultiplier}
                    legCount={currentLegs.length}
                    targetLegCount={legCount}
                    withinTolerance={Boolean(matchResult?.withinTolerance)}
                  />

                  <MobileParlayDock
                    targetMultiplier={targetMultiplier}
                    isCustomMultiplierActive={isCustomMultiplierActive}
                    customInput={customInput}
                    onSelectPresetMultiplier={handleSelectPresetMultiplier}
                    onCustomMultiplierChange={handleCustomMultiplierChange}
                    legCount={legCount}
                    isCustomLegCountActive={isCustomLegCountActive}
                    customLegInput={customLegInput}
                    onSelectLegCount={handleSelectLegCount}
                    onCustomLegCountChange={handleCustomLegCountChange}
                    filterSummary={mobileFilterSummary}
                    filtersOpen={mobileFiltersOpen}
                    onToggleFilters={() => setMobileFiltersOpen(v => !v)}
                  />
                </div>

                <MobileParlayChain
                  currentLegs={currentLegs}
                  matchResult={matchResult}
                  lockedIds={lockedIds}
                  expandedLegId={expandedLegId}
                  isPro={isPro}
                  trendBarCount={
                    hitRateFilter === 'custom'
                      ? customHitRate.windowGames
                      : hitRateFilter === '8/10+' || hitRateFilter === '9/10+'
                        ? 10
                        : 5
                  }
                  formatOdds={formatOdds}
                  formatShortMatchup={formatShortMatchup}
                  getUnderTrapOpp={getUnderTrapOpp}
                  underTrapCount={underTrapCount}
                  getPlayerInjuryWarning={getPlayerInjuryWarning}
                  injuryWarningCount={injuryWarningCount}
                  onToggleExpand={legId => setExpandedLegId(expandedLegId === legId ? null : legId)}
                  onToggleLock={toggleLock}
                  onReplace={idx => {
                    setReplaceLegIdx(idx);
                    setReplaceSearch('');
                    setReplaceSort(isPro ? 'ev' : 'hit_rate');
                  }}
                  unlockedCount={unlockedCount}
                  lockedCount={lockedCount}
                  onReroll={() => runGenerate({ keepLocks: true, preferRandomness: true })}
                />
              </div>

              {/* Desktop (lg+): Existing Minimalist Parlay Card */}
              <div className="hidden lg:block rounded-xl bg-white/[0.025] sm:overflow-hidden">
              {/* Minimalist Result Header */}
              <div className="px-3 sm:px-5 py-3 sm:py-4 border-b border-white/5 flex flex-wrap items-baseline justify-between gap-2 sm:gap-3 rounded-t-xl">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="text-2xl font-semibold tracking-tight text-[#F8FAFC] tabular-nums leading-none">
                    {combinedDecimalDisplay}x
                  </span>
                  <span className="text-xs font-medium text-slate-400 tabular-nums">
                    {currentLegs.length} {currentLegs.length === 1 ? 'Pick' : 'Picks'}
                  </span>
                  {matchResult && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          matchResult.withinTolerance ? 'bg-emerald-400' : 'bg-amber-400'
                        }`}
                      />
                      <span
                        className={
                          matchResult.withinTolerance ? 'text-emerald-400' : 'text-amber-400'
                        }
                      >
                        {matchResult.withinTolerance ? 'On Target' : 'Closest'}
                      </span>
                    </span>
                  )}
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  Goal {targetMultiplier.toFixed(2)}x
                </span>
              </div>

              {/* Heads-up warning if any player in the parlay is GTD or Out */}
              {injuryWarningCount > 0 && (
                <div className="px-5 py-2.5 border-b border-amber-500/25 bg-amber-500/[0.07] flex items-center gap-2 text-xs text-amber-200">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                  <span>
                    {injuryWarningCount === 1
                      ? '1 player in this parlay is listed as a game-time decision or out. Picks with 0 minutes are refunded.'
                      : `${injuryWarningCount} players in this parlay are listed as game-time decisions or out. Picks with 0 minutes are refunded.`}
                  </span>
                </div>
              )}

              {/* Heads-up warning if any Under leg has a teammate injury usage boost */}
              {underTrapCount > 0 && (
                <div className="px-5 py-2.5 border-b border-amber-500/20 bg-amber-500/[0.06] flex items-center gap-2 text-xs text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                  <span>
                    {underTrapCount === 1
                      ? '1 Under leg has a teammate-injury usage boost tonight — tap it to review.'
                      : `${underTrapCount} Under legs have teammate-injury usage boosts tonight — tap each to review.`}
                  </span>
                </div>
              )}

              {/* Clean Minimalist Pick Rows */}
              <div className="divide-y divide-white/5">
                {currentLegs.map((leg, idx) => {
                  const isLocked = lockedIds.has(leg.id);
                  const isExpanded = expandedLegId === leg.id;
                  const underTrapOpp = getUnderTrapOpp(leg);
                  const injuryWarning = getPlayerInjuryWarning(leg);
                  const trapShortNames = underTrapOpp
                    ? getRelevantTriggersForMarket(underTrapOpp, leg.marketKey)
                        .slice(0, 2)
                        .map(t => t.name.trim().split(/\s+/).pop() || t.name)
                        .join(' & ')
                    : '';
                  const teamBadge = leg.meta?.teamAbbr || '';
                  const compactHit = formatCompactHitPill(leg, hitRateFilter, customHitRate);
                  const oddsLabel = formatOdds(leg.odds);

                  const trendBarCount =
                    hitRateFilter === 'custom'
                      ? customHitRate.windowGames
                      : hitRateFilter === '8/10+' || hitRateFilter === '9/10+'
                        ? 10
                        : 5;

                  return (
                    <div
                      key={leg.id}
                      className={`transition-colors ${
                        isLocked
                          ? 'bg-white/[0.03] border-l-2 border-l-[#F8FAFC]'
                          : isExpanded
                            ? 'bg-white/[0.02]'
                            : ''
                      }`}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedLegId(isExpanded ? null : leg.id)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setExpandedLegId(isExpanded ? null : leg.id);
                          }
                        }}
                        className="group px-3 sm:px-5 py-2.5 sm:py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-4 cursor-pointer hover:bg-white/[0.02] transition-colors focus:outline-none focus-visible:bg-white/[0.04]"
                      >
                        {/* Left: Jersey + Name · TEAM + Prop · Alt · Matchup */}
                        <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                          <div className="shrink-0 mt-0.5 sm:mt-0">
                            <JerseyBadge meta={leg.meta} />
                          </div>
                          <div className="min-w-0 flex-1">
                            {/* Line 1: Player name · TEAM (left) + Odds (right on mobile) */}
                            <div className="flex items-baseline justify-between gap-2 min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-sm font-semibold text-[#F8FAFC] leading-tight truncate">
                                  {leg.playerName}
                                </span>
                                {teamBadge && (
                                  <span className="text-xs font-medium text-slate-500 shrink-0">
                                    · {teamBadge}
                                  </span>
                                )}
                              </div>
                              <span className="sm:hidden text-sm font-semibold font-mono text-[#F8FAFC] tabular-nums whitespace-nowrap shrink-0">
                                {oddsLabel}
                              </span>
                            </div>
                            {/* Line 2: Single truncated line combining prop · matchup */}
                            <div className="flex flex-nowrap items-center gap-2 text-xs text-slate-400 mt-1 min-w-0 overflow-hidden">
                              <span className="inline-flex items-center rounded-md border border-teal-400/30 bg-teal-400/10 px-2 py-0.5 text-[13px] font-semibold tracking-tight text-teal-200 shrink-0">
                                {leg.displayProp}
                              </span>
                              <span className="text-slate-600 shrink-0">·</span>
                              <span className="text-[11px] sm:text-xs text-slate-500 truncate min-w-0">
                                {formatShortMatchup(leg)}
                              </span>
                            </div>
                            {injuryWarning && (
                              <div
                                title={injuryWarning.detail || injuryWarning.label}
                                className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold max-w-full ${
                                  injuryWarning.level === 'out'
                                    ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                                    : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                                }`}
                              >
                                <AlertTriangle
                                  className={`w-3 h-3 shrink-0 ${
                                    injuryWarning.level === 'out' ? 'text-rose-400' : 'text-amber-400'
                                  }`}
                                />
                                <span className="truncate">{injuryWarning.badgeText}</span>
                              </div>
                            )}
                            {underTrapOpp && (
                              <div className="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 max-w-full">
                                <AlertTriangle className="w-3 h-3 shrink-0 text-amber-400" />
                                <span className="truncate">
                                  {underTrapOpp.isWatchOnly
                                    ? `Watch: ${trapShortNames} GTD — potential boost`
                                    : `Usage Trap: ${trapShortNames} OUT`}
                                </span>
                              </div>
                            )}
                            {isPro && getOutlierMatchupBadge(leg.nflMatchupEdge) && (
                              <div className="mt-1">
                                <NflMatchupBadge edge={leg.nflMatchupEdge} />
                              </div>
                            )}
                            {isPro && leg.nbaMatchupEdge?.badgeText && (
                              <div className="mt-1">
                                <NbaMatchupBadge edge={leg.nbaMatchupEdge} />
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Line 3 (mobile) / Right column (desktop): Hit Rate + (Pro EV) + Ghost Icons */}
                        <div className="flex items-center justify-between sm:justify-end gap-2.5 sm:gap-4 pl-[42px] sm:pl-0 shrink-0">
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-xs font-medium text-emerald-400 tabular-nums whitespace-nowrap">
                              {compactHit}
                            </span>

                            <span className="hidden sm:inline text-sm font-semibold text-[#F8FAFC] tabular-nums whitespace-nowrap min-w-[40px] text-right">
                              {oddsLabel}
                            </span>
                          </div>

                          <div className="flex items-center gap-0.5 pl-1 border-l border-white/5">
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                toggleLock(leg.id);
                              }}
                              aria-pressed={isLocked}
                              aria-label={isLocked ? `Unlock ${leg.playerName}` : `Lock ${leg.playerName}`}
                              title={isLocked ? 'Unlock leg (kept on reroll)' : 'Lock leg (keep on reroll)'}
                              className={`h-7 w-7 rounded-md inline-flex items-center justify-center transition-colors ${
                                isLocked
                                  ? 'text-[#F8FAFC] bg-white/[0.12] hover:bg-white/[0.18]'
                                  : 'text-slate-500 hover:text-[#F8FAFC] hover:bg-white/[0.06]'
                              }`}
                            >
                              {isLocked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <Unlock className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {(() => {
                              const inSlip = betSlipPickIds.has(getLegSlipPickId(leg));
                              return (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    handleToggleSingleLegInSlip(leg);
                                  }}
                                  aria-pressed={inSlip}
                                  aria-label={inSlip ? 'Remove pick from bet slip' : 'Add pick to bet slip'}
                                  title={inSlip ? 'In bet slip (click to remove)' : 'Add to bet slip'}
                                  className={`h-7 w-7 rounded-md inline-flex items-center justify-center transition-colors ${
                                    inSlip
                                      ? 'text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/15'
                                      : 'text-slate-500 hover:text-[#F8FAFC] hover:bg-white/[0.06]'
                                  }`}
                                >
                                  {inSlip ? (
                                    <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                                  ) : (
                                    <Plus className="w-3.5 h-3.5" strokeWidth={2.25} />
                                  )}
                                </button>
                              );
                            })()}

                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setReplaceLegIdx(idx);
                                setReplaceSearch('');
                                setReplaceSort(isPro ? 'ev' : 'hit_rate');
                              }}
                              aria-label="Replace pick"
                              title="Replace pick"
                              className="h-7 w-7 rounded-md text-slate-500 hover:text-[#F8FAFC] hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                            </button>

                            <span
                              aria-hidden="true"
                              className={`h-7 w-5 inline-flex items-center justify-center text-slate-600 transition-all ${
                                isExpanded
                                  ? 'text-slate-300 opacity-100'
                                  : 'opacity-0 group-hover:opacity-100 group-hover:text-slate-400'
                              }`}
                            >
                              <ChevronDown
                                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Expandable Trend Chart + Under Usage Trap Breakdown */}
                      {isExpanded && (
                        <div className="border-t border-white/5 bg-white/[0.015]">
                          {injuryWarning && (
                            <div className="px-4 sm:px-5 pt-3.5 pb-1">
                              <div
                                className={`rounded-lg border px-3 py-2 text-xs leading-snug flex items-start gap-2 ${
                                  injuryWarning.level === 'out'
                                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                                }`}
                              >
                                <AlertTriangle
                                  className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                    injuryWarning.level === 'out' ? 'text-rose-400' : 'text-amber-400'
                                  }`}
                                />
                                <div className="min-w-0">
                                  <span className="font-semibold">{injuryWarning.label}</span>
                                  {injuryWarning.detail && (
                                    <p className="text-slate-300 mt-0.5 text-[11px]">{injuryWarning.detail}</p>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                          {isPro && leg.nflMatchupEdge && (
                            <div className="px-4 sm:px-5 pt-3.5 pb-1">
                              <NflMatchupMiniCard edge={leg.nflMatchupEdge} />
                            </div>
                          )}
                          {isPro && leg.nbaMatchupEdge && (
                            <div className="px-4 sm:px-5 pt-3.5 pb-1">
                              <NbaMatchupMiniLine edge={leg.nbaMatchupEdge} />
                            </div>
                          )}
                          {underTrapOpp && (
                            <div className="px-4 sm:px-5 pt-3.5 pb-1">
                              <OpportunityBreakdownCard
                                opp={underTrapOpp}
                                marketKey={leg.marketKey}
                                line={leg.line}
                              />
                            </div>
                          )}
                          <PlayerTrendPanel
                            athleteId={leg.meta?.athleteId}
                            playerName={leg.playerName}
                            matchup={leg.matchup}
                            sport={leg.sport}
                            marketKey={leg.marketKey}
                            line={leg.line}
                            side={leg.side}
                            isAlt={leg.isAlt}
                            initialGames={leg.games}
                            defaultGameCount={trendBarCount}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Sticky Mobile Action Footer (static on desktop) */}
              <div className="sticky bottom-16 z-20 bg-zinc-950/90 backdrop-blur-md border-t border-white/10 py-2.5 px-3 sm:static sm:z-auto sm:bg-transparent sm:backdrop-blur-none sm:border-white/5 sm:px-5 sm:py-3.5 rounded-b-xl flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={unlockedCount === 0}
                  onClick={() => runGenerate({ keepLocks: true, preferRandomness: true })}
                  title={
                    unlockedCount === 0
                      ? 'All legs are locked'
                      : lockedCount > 0
                        ? `Reroll ${unlockedCount} unlocked leg${unlockedCount === 1 ? '' : 's'}`
                        : 'Reroll all legs'
                  }
                  className="h-9 px-3.5 rounded-lg text-xs font-medium text-slate-400 hover:text-[#F8FAFC] hover:bg-white/[0.06] inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{lockedCount > 0 ? 'Reroll Unlocked' : 'Reroll'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleAddAllToSlip}
                  className="h-9 px-4 rounded-lg bg-[#F8FAFC] hover:bg-white text-slate-950 text-xs font-semibold tracking-tight inline-flex items-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                  <span>Add All to Slip</span>
                </button>
              </div>
              </div>
            </>
          )}

          {/* Mobile (< lg): Wager Bar above Sticky CTA (or Target/Pick dock when no legs are displayed yet) */}
          {currentLegs.length > 0 && !isInitialLoading ? (
            <MobileParlayWagerBar
              combinedDecimal={combinedDecimal}
              wager={wager}
              onWagerChange={setWager}
            />
          ) : (
            <div className="lg:hidden pt-3">
              <MobileParlayDock
                targetMultiplier={targetMultiplier}
                isCustomMultiplierActive={isCustomMultiplierActive}
                customInput={customInput}
                onSelectPresetMultiplier={handleSelectPresetMultiplier}
                onCustomMultiplierChange={handleCustomMultiplierChange}
                legCount={legCount}
                isCustomLegCountActive={isCustomLegCountActive}
                customLegInput={customLegInput}
                onSelectLegCount={handleSelectLegCount}
                onCustomLegCountChange={handleCustomLegCountChange}
                filterSummary={mobileFilterSummary}
                filtersOpen={mobileFiltersOpen}
                onToggleFilters={() => setMobileFiltersOpen(v => !v)}
              />
            </div>
          )}

          {/* Mobile (< lg): Sticky Cyan-to-Emerald Add Parlay CTA */}
          {!isInitialLoading && currentLegs.length > 0 && (
            <MobileParlayStickyCta
              legCount={currentLegs.length}
              combinedDecimal={combinedDecimal}
              combinedDecimalDisplay={combinedDecimalDisplay}
              wager={wager}
              onAddAll={handleAddAllToSlip}
            />
          )}

          {/* Standalone Browse All Matching Picks */}
          {!isInitialLoading && qualifyingCandidates.length > 0 && (
            <div className="rounded-xl bg-white/[0.025] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowQualifyingPool(v => !v)}
                aria-expanded={showQualifyingPool}
                className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-center gap-2 text-xs sm:text-sm">
                  <span className="font-medium text-slate-200">Browse all matching picks</span>
                  <span className="text-xs font-medium text-slate-500 tabular-nums">
                    {qualifyingCandidates.length}
                  </span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-500 transition-transform duration-150 ${
                    showQualifyingPool ? 'rotate-180 text-slate-300' : ''
                  }`}
                />
              </button>

              {showQualifyingPool && (
                <div className="border-t border-white/5">
                  <div className="px-5 py-2.5 border-b border-white/5 flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                      Sort
                    </span>
                    <div
                      className="inline-flex items-center rounded-lg bg-white/[0.03] p-1 gap-0.5"
                      role="group"
                      aria-label="Sort matching picks"
                    >
                      {CANDIDATE_SORT_OPTIONS.map(opt => {
                        const isLockedEv = opt.value === 'ev' && !isPro;
                        const isActive = effectivePoolSort === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              if (isLockedEv) setUpgradeOpen(true);
                              else setPoolSort(opt.value);
                            }}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap inline-flex items-center gap-1 transition-colors ${
                              isActive
                                ? 'bg-white/[0.12] text-[#F8FAFC] font-semibold'
                                : isLockedEv
                                  ? 'text-slate-500 hover:text-slate-300'
                                  : 'text-slate-400 hover:text-[#F8FAFC]'
                            }`}
                          >
                            {isLockedEv && <Lock className="w-3 h-3 shrink-0" />}
                            <span>{opt.value === 'ev' ? 'Best Value' : opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="max-h-96 overflow-y-auto divide-y divide-white/5">
                    {qualifyingCandidates.map(c => {
                      const onSlip = currentLegIds.has(c.id);
                      const compactHit = formatCompactHitPill(c, hitRateFilter, customHitRate);
                      const injuryWarning = getPlayerInjuryWarning(c);
                      return (
                        <div
                          key={c.id}
                          className={`px-3.5 sm:px-5 py-3 sm:py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3 transition-colors ${
                            onSlip ? 'bg-white/[0.03]' : 'hover:bg-white/[0.02]'
                          }`}
                        >
                          <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                            <div className="shrink-0 mt-0.5 sm:mt-0">
                              <JerseyBadge meta={c.meta} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-2 min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-xs sm:text-xs font-semibold text-[#F8FAFC] leading-tight sm:truncate">
                                    {c.playerName}
                                  </span>
                                  {c.meta?.teamAbbr && (
                                    <span className="text-[11px] font-medium text-slate-500 shrink-0">
                                      · {c.meta.teamAbbr}
                                    </span>
                                  )}
                                  {onSlip && (
                                    <span className="text-[10px] font-medium text-slate-400 shrink-0">
                                      · In Parlay
                                    </span>
                                  )}
                                </div>
                                <span className="sm:hidden text-xs font-semibold font-mono text-[#F8FAFC] tabular-nums whitespace-nowrap shrink-0">
                                  {formatOdds(c.odds)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-400 sm:truncate mt-0.5 leading-snug">
                                <span className="text-teal-200 font-semibold">{c.displayProp}</span>
                                <span className="block sm:inline text-slate-500">
                                  <span className="hidden sm:inline"> · </span>
                                  {formatShortMatchup(c)}
                                </span>
                              </p>
                              {injuryWarning && (
                                <div
                                  title={injuryWarning.detail || injuryWarning.label}
                                  className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold max-w-full ${
                                    injuryWarning.level === 'out'
                                      ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                                      : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                                  }`}
                                >
                                  <AlertTriangle
                                    className={`w-2.5 h-2.5 shrink-0 ${
                                      injuryWarning.level === 'out' ? 'text-rose-400' : 'text-amber-400'
                                    }`}
                                  />
                                  <span className="truncate">{injuryWarning.badgeText}</span>
                                </div>
                              )}
                              {isPro && getOutlierMatchupBadge(c.nflMatchupEdge) && (
                                <div className="mt-1">
                                  <NflMatchupBadge edge={c.nflMatchupEdge} compact />
                                </div>
                              )}
                              {isPro && c.nbaMatchupEdge?.badgeText && (
                                <div className="mt-1">
                                  <NbaMatchupBadge edge={c.nbaMatchupEdge} />
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 pl-[50px] sm:pl-0 shrink-0">
                            <span className="text-xs font-medium text-emerald-400 tabular-nums whitespace-nowrap">
                              {compactHit}
                            </span>
                            <span className="hidden sm:inline text-xs font-semibold text-[#F8FAFC] tabular-nums whitespace-nowrap min-w-[36px] text-right">
                              {formatOdds(c.odds)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Interactive Slide-Over Replace Pick Drawer */}
      <Sheet open={replaceLegIdx !== null} onOpenChange={open => { if (!open) setReplaceLegIdx(null); }}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-lg p-0 flex flex-col bg-[#0c1018] border-l border-white/10 text-slate-100"
        >
          <SheetHeader className="px-5 py-4 border-b border-white/5 text-left space-y-1">
            <SheetTitle className="text-base font-semibold text-[#F8FAFC]">
              Replace Pick {replaceLegIdx !== null ? `· Leg ${replaceLegIdx + 1}` : ''}
            </SheetTitle>
            <SheetDescription className="text-xs text-slate-400">
              {replacingLeg
                ? `${replacingLeg.playerName} · ${replacingLeg.displayProp} (${formatOdds(replacingLeg.odds)})`
                : 'Choose a pick from all matching options.'}
            </SheetDescription>
          </SheetHeader>

          {/* Search + Sort Bar */}
          <div className="p-4 border-b border-white/5 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={replaceSearch}
                onChange={e => setReplaceSearch(e.target.value)}
                placeholder="Search player, team, or stat..."
                className="w-full h-9 pl-9 pr-8 rounded-lg bg-white/[0.04] text-xs text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:bg-white/[0.06] focus:ring-1 focus:ring-white/20"
              />
              {replaceSearch && (
                <button
                  type="button"
                  onClick={() => setReplaceSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-[#F8FAFC]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex items-center rounded-lg bg-white/[0.03] p-1 gap-0.5">
                {[
                  { value: 'hit_rate' as CandidateSortMode, label: 'Highest Hit Rate' },
                  { value: 'ev' as CandidateSortMode, label: 'Best Value' },
                  { value: 'odds_desc' as CandidateSortMode, label: 'Odds' },
                ].map(opt => {
                  const isLockedEv = opt.value === 'ev' && !isPro;
                  const active = effectiveReplaceSort === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        if (isLockedEv) setUpgradeOpen(true);
                        else setReplaceSort(opt.value);
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                        active
                          ? 'bg-white/[0.12] text-[#F8FAFC] font-semibold'
                          : isLockedEv
                            ? 'text-slate-500 hover:text-slate-300'
                            : 'text-slate-400 hover:text-[#F8FAFC]'
                      }`}
                    >
                      {isLockedEv && <Lock className="w-3 h-3" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {replaceCandidates.length} picks
              </span>
            </div>
          </div>

          {/* Scrollable Matching Picks */}
          <div className="flex-1 overflow-y-auto divide-y divide-white/5">
            {replaceCandidates.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No matching picks found for &ldquo;{replaceSearch}&rdquo;.
              </div>
            ) : (
              replaceCandidates.map(c => {
                const isInParlay = currentLegIds.has(c.id);
                const compactHit = formatCompactHitPill(c, hitRateFilter, customHitRate);
                const injuryWarning = getPlayerInjuryWarning(c);

                return (
                  <div
                    key={c.id}
                    className={`px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                      isInParlay ? 'bg-white/[0.02] opacity-60' : 'hover:bg-white/[0.025]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="shrink-0 mt-0.5">
                          <JerseyBadge meta={c.meta} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="text-xs font-semibold text-[#F8FAFC] leading-tight">{c.playerName}</span>
                            {c.meta?.teamAbbr && (
                              <span className="text-[11px] font-medium text-slate-500 shrink-0">
                                · {c.meta.teamAbbr}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                            <span className="text-teal-200 font-semibold">{c.displayProp}</span>
                            <span className="block text-slate-500">{formatShortMatchup(c)}</span>
                          </p>
                          {injuryWarning && (
                            <div
                              title={injuryWarning.detail || injuryWarning.label}
                              className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold max-w-full ${
                                injuryWarning.level === 'out'
                                  ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                                  : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                              }`}
                            >
                              <AlertTriangle
                                className={`w-2.5 h-2.5 shrink-0 ${
                                  injuryWarning.level === 'out' ? 'text-rose-400' : 'text-amber-400'
                                }`}
                              />
                              <span className="truncate">{injuryWarning.badgeText}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 pl-[50px]">
                        <span className="text-[11px] font-medium text-emerald-400 tabular-nums">
                          {compactHit}
                        </span>
                        <span className="text-[11px] font-semibold text-[#F8FAFC] tabular-nums">
                          {formatOdds(c.odds)}
                        </span>
                      </div>
                    </div>

                    {isInParlay ? (
                      <span className="text-[11px] font-medium text-slate-500 shrink-0">
                        In Parlay
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSelectReplacement(c)}
                        className="h-8 px-3 rounded-lg bg-[#F8FAFC] hover:bg-white text-slate-950 text-xs font-semibold transition-colors shrink-0"
                      >
                        Select
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </SheetContent>
      </Sheet>

      <ProUpgradeModal isOpen={upgradeOpen} onClose={() => setUpgradeOpen(false)} />
    </div>
  );
}
