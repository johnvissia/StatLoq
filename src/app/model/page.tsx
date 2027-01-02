'use client';

import { Fragment, Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { Game } from '@/lib/types';
import {
  ChevronDown,
  Lock,
  Plus,
  Check,
  Loader2,
  Calculator,
  TrendingUp,
} from 'lucide-react';
import { normalizeTeamName } from '@/lib/team-names';
import { nbaTeamNameToAbbreviation } from '@/lib/nba-data';
import { nflTeamNameToAbbreviation } from '@/lib/nfl-data';
import { fetchLiveModelPrediction } from '@/lib/model-predictions-client';
import {
  buildInjuryFingerprint,
  buildInjurySnapshot,
  dedupePredictions,
  mergePredictionWithLock,
} from '@/lib/prediction-lock';
import { selectPreferredSportsbookOdds, selectPreferredSpreadFromBookmakers } from '@/lib/preferred-odds';
import { computeTopPickMetaMap, hasValidMarketSpreadForGrading } from '@/lib/top-picks';
import { GameDetailSheet } from '@/components/dashboard/GameDetailSheet';
import { ProLockGate } from '@/components/shared/ProLockGate';
import { useProAccess } from '@/hooks/use-pro-access';
import { useBetSlip } from '@/context/BetSlipContext';
import { useToast } from '@/hooks/use-toast';

type SupportedSport = 'ALL' | 'NFL' | 'NBA' | 'MLB' | 'UCL' | 'EPL';

interface InjuryItem {
  name: string;
  status: string;
  impact?: string;
  detail?: string;
}

interface PredictionResult {
  game: Game;
  prediction: any;
}

const sportsList: SupportedSport[] = ['ALL', 'NFL', 'NBA', 'MLB', 'UCL', 'EPL'];
const ALL_ACTIVE_SPORTS = ['NFL', 'NBA', 'MLB', 'UCL', 'EPL'] as const;

function getPointsEdge(item: PredictionResult): number | null {
  const pred = item.prediction?.prediction || {};
  const marketSpread = pred.marketSpread;
  const projectedSpread = pred.projectedSpread;
  if (
    marketSpread === null ||
    marketSpread === undefined ||
    !Number.isFinite(Number(marketSpread)) ||
    projectedSpread === null ||
    projectedSpread === undefined ||
    !Number.isFinite(Number(projectedSpread))
  ) {
    return null;
  }
  return Math.abs(Number(marketSpread) - Number(projectedSpread));
}

function normTeamKey(name: string): string {
  return normalizeTeamName(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function matchesTeamName(rec?: string | null, team?: string | null): boolean {
  if (!rec || !team) return false;
  const r = normTeamKey(rec);
  const t = normTeamKey(team);
  if (!r || !t) return false;
  return r === t || r.includes(t) || t.includes(r);
}

function getTeamAbbrShort(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
  return parts[0].slice(0, 3).toUpperCase();
}

function getLeagueTeamCode(name: string, sport: SupportedSport): string {
  const trimmed = (name || '').trim();
  if (sport === 'NBA' && nbaTeamNameToAbbreviation[trimmed]) {
    return nbaTeamNameToAbbreviation[trimmed];
  }
  if (sport === 'NFL' && nflTeamNameToAbbreviation[trimmed]) {
    return nflTeamNameToAbbreviation[trimmed];
  }
  return getTeamAbbrShort(trimmed);
}

function formatLine(val: number | null | undefined, decimals = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  if (val === 0) return 'EVEN';
  const num = decimals
    ? Number(val).toFixed(1)
    : Number.isInteger(val)
      ? String(val)
      : Number(val).toFixed(1);
  return val > 0 ? `+${num}` : `${num}`;
}

function formatNyDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  return `${parts.find(p => p.type === 'year')?.value}-${parts.find(p => p.type === 'month')?.value}-${parts.find(p => p.type === 'day')?.value}`;
}

function getGameNyDateKey(game: Game): string {
  const d = new Date(game.startTime);
  return Number.isNaN(d.getTime()) ? '9999-99-99' : formatNyDate(d);
}

function isGameTodayNy(game: Game, now: Date = new Date()): boolean {
  if (game.statusState === 'in') return true;
  return getGameNyDateKey(game) === formatNyDate(now);
}

function formatGameStart(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow = d.toDateString() === tomorrow.toDateString();
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (isToday) return `Today, ${time}`;
  if (isTomorrow) return `Tomorrow, ${time}`;
  return `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
}

function isHealthyEntry(item: InjuryItem): boolean {
  const status = (item.status || '').toLowerCase();
  const impact = (item.impact || '').toLowerCase();
  return status === 'healthy' || status === 'active' || impact === 'starting qb';
}

function injuryPriority(status: string): number {
  const s = (status || '').toLowerCase();
  if (s === 'out') return 0;
  if (s.includes('doubtful')) return 1;
  if (s.includes('questionable')) return 2;
  if (s.includes('day-to-day') || s.includes('dtd')) return 3;
  if (s.includes('injured reserve') || s === 'ir') return 4;
  return 5;
}

function extractInjuriesByTeam(
  item: PredictionResult,
  liveInjuriesMap: Record<string, InjuryItem[]>
): {
  away: Array<InjuryItem & { team: string }>;
  home: Array<InjuryItem & { team: string }>;
  all: Array<InjuryItem & { team: string }>;
} {
  const awayKey = normTeamKey(item.game.awayTeam.name);
  const homeKey = normTeamKey(item.game.homeTeam.name);
  const awayRawKey = item.game.awayTeam.name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const homeRawKey = item.game.homeTeam.name.toLowerCase().replace(/[^a-z0-9]/g, '');

  const liveAway = liveInjuriesMap[awayKey] || liveInjuriesMap[awayRawKey] || [];
  const liveHome = liveInjuriesMap[homeKey] || liveInjuriesMap[homeRawKey] || [];

  const modelInj = item.prediction?.injuries || { home: [], away: [] };
  const modelAway: InjuryItem[] = Array.isArray(modelInj.away) ? modelInj.away : [];
  const modelHome: InjuryItem[] = Array.isArray(modelInj.home) ? modelInj.home : [];

  const pickList = (live: InjuryItem[], model: InjuryItem[], team: string) =>
    (live.length > 0 ? live : model)
      .filter(i => !isHealthyEntry(i))
      .map(i => ({ ...i, team }))
      .sort((a, b) => injuryPriority(a.status) - injuryPriority(b.status) || a.name.localeCompare(b.name));

  const away = pickList(liveAway, modelAway, item.game.awayTeam.name);
  const home = pickList(liveHome, modelHome, item.game.homeTeam.name);
  const all = [...away, ...home].sort(
    (a, b) => injuryPriority(a.status) - injuryPriority(b.status) || a.name.localeCompare(b.name)
  );

  return { away, home, all };
}

function ModelPageContent() {
  const searchParams = useSearchParams();
  const sportQuery = searchParams?.get('sport')?.toUpperCase() as SupportedSport | undefined;
  const initialSport: SupportedSport =
    sportQuery && sportsList.includes(sportQuery) ? sportQuery : 'ALL';

  const { addPick, picks } = useBetSlip();
  const { toast } = useToast();

  const [selectedSport, setSelectedSport] = useState<SupportedSport>(initialSport);
  const [rankedPredictions, setRankedPredictions] = useState<PredictionResult[]>([]);
  const [liveInjuriesMap, setLiveInjuriesMap] = useState<Record<string, InjuryItem[]>>({});
  const [loading, setLoading] = useState(true);
  const [hideLocked, setHideLocked] = useState(true);
  const [expandedGameId, setExpandedGameId] = useState<string | null>(null);
  const [expandedInjuriesIds, setExpandedInjuriesIds] = useState<Set<string>>(() => new Set());
  const [expandedInjuryUpdateIds, setExpandedInjuryUpdateIds] = useState<Set<string>>(() => new Set());
  const [showAllMobilePicks, setShowAllMobilePicks] = useState(false);
  const [showAllDesktopPicks, setShowAllDesktopPicks] = useState(false);
  const [detailItem, setDetailItem] = useState<PredictionResult | null>(null);
  const [cachedDetailItem, setCachedDetailItem] = useState<PredictionResult | null>(null);

  useEffect(() => {
    if (detailItem?.prediction?.trace) {
      setCachedDetailItem(detailItem);
    }
  }, [detailItem]);

  useEffect(() => {
    if (sportQuery === 'UCL') {
      window.location.replace('/soccer-cl');
      return;
    }
    if (sportQuery === 'EPL') {
      window.location.replace('/soccer-pl');
      return;
    }
    if (sportQuery && sportsList.includes(sportQuery) && sportQuery !== selectedSport) {
      setSelectedSport(sportQuery);
    }
  }, [sportQuery, selectedSport]);

  const { isPro, isLoading: isProLoading, user } = useProAccess();

  useEffect(() => {
    let cancelled = false;

    async function initModelPage() {
      if (isProLoading || !isPro) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setRankedPredictions([]);
      setExpandedGameId(null);
      setExpandedInjuriesIds(new Set());
      setExpandedInjuryUpdateIds(new Set());
      setShowAllMobilePicks(false);

      try {
        const token = user ? await user.getIdToken().catch(() => null) : null;
        const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        const injurySportsToFetch =
          selectedSport === 'ALL'
            ? ['NFL', 'NBA', 'MLB']
            : ['NBA', 'NFL', 'MLB', 'NHL'].includes(selectedSport)
              ? [selectedSport]
              : [];

        const [dashRes, modelDataRes, ...injuryResponses] = await Promise.all([
          fetch('/api/dashboard', { headers: authHeaders }).catch(() => null),
          fetch('/api/model-data', { headers: authHeaders }).catch(() => null),
          ...injurySportsToFetch.map(s => fetch(`/api/live-injuries?sport=${s}`).catch(() => null)),
        ]);

        const dashJson = dashRes && dashRes.ok ? await dashRes.json().catch(() => ({})) : {};
        const modelJson = modelDataRes && modelDataRes.ok ? await modelDataRes.json().catch(() => ({})) : {};
        const mergedInjuries: Record<string, InjuryItem[]> = {};
        for (const injRes of injuryResponses) {
          if (injRes && injRes.ok) {
            const injJson = await injRes.json().catch(() => ({}));
            if (injJson?.injuriesByTeam && typeof injJson.injuriesByTeam === 'object') {
              Object.assign(mergedInjuries, injJson.injuriesByTeam);
            }
          }
        }

        if (!cancelled) {
          setLiveInjuriesMap(mergedInjuries);
        }

        const allGames: Game[] = Array.isArray(dashJson.games) ? dashJson.games : [];
        const dailyGames: any[] = Array.isArray(modelJson.dailyGames) ? modelJson.dailyGames : [];
        const predictions: any[] = dedupePredictions(
          Array.isArray(modelJson.predictions) ? modelJson.predictions : []
        );

        const lockedPredictionsMap = new Map<string, any>();
        for (const p of predictions) {
          const gid = String(p.gameId || p.id || '').replace(/^[A-Z]+_/, '').trim();
          if (gid) lockedPredictionsMap.set(gid, p);
        }

        const now = new Date();
        const todayNy = formatNyDate(now);

        const filterGamesForSport = (sport: string) => {
          const sportGames = allGames.filter(g => g.sport === sport);
          const todayGames = sportGames.filter(g => {
            const gameNy = formatNyDate(new Date(g.startTime));
            const gameTime = new Date(g.startTime).getTime();
            const staleCutoff = now.getTime() - 4 * 60 * 60 * 1000;
            if (g.statusState === 'post' && gameTime < staleCutoff) return false;
            return gameNy === todayNy || g.statusState === 'in';
          });

          if (todayGames.length > 0) return todayGames;
          return sportGames.filter(g => {
            const gameTime = new Date(g.startTime).getTime();
            const timeUntilStart = gameTime - now.getTime();
            if (timeUntilStart > 24 * 60 * 60 * 1000 && g.statusState !== 'in') return false;
            if (gameTime < now.getTime() - 4 * 60 * 60 * 1000) return false;
            return true;
          });
        };

        const filteredGames =
          selectedSport === 'ALL'
            ? ALL_ACTIVE_SPORTS.flatMap(s => filterGamesForSport(s))
            : filterGamesForSport(selectedSport);

        const predictPromises = filteredGames.map(async game => {
          const gameTime = new Date(game.startTime).getTime();
          const isLocked =
            gameTime - Date.now() <= 15 * 60 * 1000 ||
            game.statusState === 'in' ||
            game.statusState === 'post';

          const cachedPred =
            lockedPredictionsMap.get(game.id) ||
            (game.oddsApiId ? lockedPredictionsMap.get(game.oddsApiId) : undefined);

          // Single source of truth: whenever a saved prediction exists in Firestore
          // (whether actionable or No Play, early_look, official, frozen, or graded),
          // display it directly with its saved line instead of silently recomputing a
          // different live pick in the browser that could flip at tip-off.
          const isSoccerSport =
            (game.sport || '').toUpperCase() === 'EPL' ||
            (game.sport || '').toUpperCase() === 'UCL';
          const hasValidCachedLine = Boolean(
            cachedPred &&
              (isSoccerSport ||
                (cachedPred.marketSpread !== null &&
                  cachedPred.marketSpread !== undefined &&
                  Number(cachedPred.marketSpread) !== 0))
          );
          if (cachedPred && (hasValidCachedLine || cachedPred.isFrozen === true || cachedPred.status === 'graded' || isLocked)) {
            return {
              game,
              prediction: {
                prediction: cachedPred,
                isLocked: Boolean(
                  isLocked || cachedPred.isFrozen === true || cachedPred.status === 'graded'
                ),
              },
            };
          }

          // Never compute live predictions for games that are already locked, live, or finished
          if (isLocked) {
            return null;
          }

          const hName = normalizeTeamName(game.homeTeam.name);
          const aName = normalizeTeamName(game.awayTeam.name);

          const preferredBook =
            Array.isArray(game.allOdds) && game.allOdds.length > 0
              ? selectPreferredSportsbookOdds(game.allOdds)
              : undefined;
          const preferredPts = preferredBook?.odds?.spread?.points;
          let spreadPoints: number | null =
            typeof preferredPts === 'number' && Number.isFinite(preferredPts) && Math.abs(preferredPts) <= 50
              ? preferredPts
              : typeof game.odds?.spread?.points === 'number' && Number.isFinite(game.odds.spread.points) && Math.abs(game.odds.spread.points) <= 50
                ? game.odds.spread.points
                : null;

          if (spreadPoints === null) {
            const dg = dailyGames.find(
              (d: any) =>
                normalizeTeamName(d.homeTeam) === hName && normalizeTeamName(d.awayTeam) === aName
            );
            const preferredSpread = selectPreferredSpreadFromBookmakers(
              dg?.bookmakerOdds,
              game.homeTeam.name
            );
            if (preferredSpread) {
              spreadPoints = preferredSpread.points;
            }
          }

          try {
            const livePred = await fetchLiveModelPrediction({
              game,
              idToken: token,
              spreadOverride: spreadPoints,
              isLocked,
            });
            if (livePred?.raw) {
              // Enforce sticky-pick rule: stick to the saved pick unless key injuries changed
              if (cachedPred && cachedPred.recommendedSide) {
                const liveInjSnap = buildInjurySnapshot(
                  livePred.raw.injuries,
                  game.homeTeam.name,
                  game.awayTeam.name
                );
                const liveInjFp = buildInjuryFingerprint(liveInjSnap);
                const { record: merged, keptLockedPick, changedDueToInjury } = mergePredictionWithLock(
                  cachedPred,
                  {
                    ...livePred.raw.prediction,
                    homeTeam: game.homeTeam.name,
                    awayTeam: game.awayTeam.name,
                    injurySnapshot: liveInjSnap,
                    injuryFingerprint: liveInjFp,
                  }
                );
                return {
                  game,
                  prediction: {
                    ...livePred.raw,
                    prediction: {
                      ...livePred.raw.prediction,
                      ...merged,
                      // Always show the canonical Vegas line (DraftKings-first) for open games
                      marketSpread: isLocked ? merged.marketSpread : spreadPoints,
                    },
                    keptLockedPick,
                    changedDueToInjury,
                  },
                };
              }
              return {
                game,
                prediction: livePred.raw,
              };
            }
          } catch {
            // Skip failed prediction
          }
          return null;
        });

        const results = await Promise.all(predictPromises);
        if (cancelled) return;

        // Sort order:
        // 1. Unlocked actionable picks before locked/finished games
        // 2. Today's games (America/New_York slate or live) above other-day games
        // 3. Among other-day games, earlier game day first
        // 4. Highest Model Edge descending (tie-break by |zScore| desc)
        const sortNow = new Date();
        const validResults = (results.filter(Boolean) as PredictionResult[]).sort((a, b) => {
          const aLocked = Boolean(a.prediction?.isLocked);
          const bLocked = Boolean(b.prediction?.isLocked);
          if (aLocked !== bLocked) return aLocked ? 1 : -1;

          const aToday = isGameTodayNy(a.game, sortNow);
          const bToday = isGameTodayNy(b.game, sortNow);
          if (aToday !== bToday) return aToday ? -1 : 1;

          if (!aToday && !bToday) {
            const aDay = getGameNyDateKey(a.game);
            const bDay = getGameNyDateKey(b.game);
            if (aDay !== bDay) return aDay.localeCompare(bDay);
          }

          const edgeA = getPointsEdge(a) ?? -1;
          const edgeB = getPointsEdge(b) ?? -1;
          if (edgeA !== edgeB) return edgeB - edgeA;
          const zA = Math.abs(Number(a.prediction?.prediction?.zScore) || 0);
          const zB = Math.abs(Number(b.prediction?.prediction?.zScore) || 0);
          return zB - zA;
        });

        const seenTeams = new Set<string>();
        const uniquePredictions: PredictionResult[] = [];
        for (const r of validResults) {
          const homeKey = `${r.game.sport}::${r.game.homeTeam.name}`;
          const awayKey = `${r.game.sport}::${r.game.awayTeam.name}`;
          if (!seenTeams.has(homeKey) && !seenTeams.has(awayKey)) {
            seenTeams.add(homeKey);
            seenTeams.add(awayKey);
            uniquePredictions.push(r);
          }
        }

        const hasUpcoming = uniquePredictions.some(r => !r.prediction?.isLocked);
        setHideLocked(hasUpcoming);
        setRankedPredictions(uniquePredictions);
      } catch (e) {
        console.error('[ModelPage] Load error:', e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    initModelPage();
    return () => {
      cancelled = true;
    };
  }, [selectedSport, isPro, isProLoading, user]);

  const lockedCount = useMemo(
    () => rankedPredictions.filter(r => Boolean(r.prediction?.isLocked)).length,
    [rankedPredictions]
  );

  const visiblePredictions = useMemo(
    () => (hideLocked ? rankedPredictions.filter(r => !r.prediction?.isLocked) : rankedPredictions),
    [rankedPredictions, hideLocked]
  );

  // Top 30% per (sport, NY slate day) for NBA & NFL (EPL/UCL pass through unchanged)
  const {
    mobileHighValuePicks,
    mobileDisplayPredictions,
    hiddenMobileCount,
    desktopDisplayPredictions,
    hiddenDesktopCount,
  } = useMemo(() => {
    const candidates = visiblePredictions.map(item => {
      const pred = item.prediction?.prediction || {};
      const gameSport = (item.game.sport || 'NFL') as SupportedSport;
      const mkt = pred.marketSpread;
      const proj = pred.projectedSpread;
      const hasValidSpread = hasValidMarketSpreadForGrading({
        sport: gameSport,
        marketSpread: mkt,
        spreadSource: item.prediction?.spreadSource ?? pred.spreadSource,
      });
      const isHome = matchesTeamName(pred.recommendedSide, item.game.homeTeam.name);
      const isAway = !isHome && matchesTeamName(pred.recommendedSide, item.game.awayTeam.name);
      const sig = String(pred.betSignal || '').trim();
      const edge =
        hasValidSpread && Number.isFinite(Number(mkt)) && Number.isFinite(Number(proj))
          ? Math.abs(Number(mkt) - Number(proj))
          : null;
      const minEdge = gameSport === 'NBA' ? 0.7 : 0.25;
      const isActionable = Boolean(
        hasValidSpread &&
          pred.recommendedSide &&
          (isHome || isAway) &&
          !/^no play$/i.test(sig) &&
          !/^pass$/i.test(sig) &&
          !pred.guardrailTriggered &&
          (edge === null || edge >= minEdge)
      );
      return {
        id: item.game.id,
        sport: gameSport,
        startTime: item.game.startTime,
        marketSpread: mkt,
        projectedSpread: proj,
        spreadSource: item.prediction?.spreadSource ?? pred.spreadSource,
        zScore: pred.zScore,
        betSignal: pred.betSignal,
        recommendedSide: pred.recommendedSide,
        isActionable,
      };
    });

    const metaMap = computeTopPickMetaMap(candidates);
    const topAll = visiblePredictions.filter(item => metaMap.get(item.game.id)?.isTopPick);
    const todayTop = topAll.filter(item => isGameTodayNy(item.game));
    const mobileTop = todayTop.length > 0 ? todayTop : topAll;
    const desktopTop = topAll;

    return {
      mobileHighValuePicks: mobileTop,
      mobileDisplayPredictions: showAllMobilePicks ? visiblePredictions : mobileTop,
      hiddenMobileCount: Math.max(0, visiblePredictions.length - mobileTop.length),
      desktopDisplayPredictions: showAllDesktopPicks ? visiblePredictions : desktopTop,
      hiddenDesktopCount: Math.max(0, visiblePredictions.length - desktopTop.length),
    };
  }, [visiblePredictions, showAllMobilePicks, showAllDesktopPicks]);

  const toggleInjuryUpdateNote = (gameId: string) => {
    setExpandedInjuryUpdateIds(prev => {
      const next = new Set(prev);
      if (next.has(gameId)) next.delete(gameId);
      else next.add(gameId);
      return next;
    });
  };

  const toggleShowAllInjuries = (gameId: string) => {
    setExpandedInjuriesIds(prev => {
      const next = new Set(prev);
      if (next.has(gameId)) next.delete(gameId);
      else next.add(gameId);
      return next;
    });
  };

  const handleAddToSlip = (
    item: PredictionResult,
    pickTeam: string,
    pickSpread: number,
    isHomePick: boolean
  ) => {
    const marketId = `${item.game.oddsApiId || item.game.id}_spread`;
    const odds = isHomePick ? item.game.odds?.spread?.home || -110 : item.game.odds?.spread?.away || -110;
    const lineStr = pickSpread === 0 ? '0' : pickSpread > 0 ? `+${pickSpread}` : `${pickSpread}`;

    addPick({
      game: {
        id: item.game.id,
        oddsApiId: item.game.oddsApiId || item.game.id,
        sport: item.game.sport,
        startTime: item.game.startTime,
        homeTeam: item.game.homeTeam,
        awayTeam: item.game.awayTeam,
      },
      pick: `${pickTeam} ${lineStr}`,
      odds,
      betType: 'spread',
      marketId,
    });

    toast({
      title: 'Slip Updated',
      description: `${pickTeam} ${formatLine(pickSpread)}`,
    });
  };

  return (
    <div className="container mx-auto px-2.5 sm:px-4 py-3 md:p-6 max-w-5xl space-y-3.5 md:space-y-4">
      {/* Header: Title + Subtitle (mobile) | Sport Tabs + Hide Locked Toggle */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-3 md:pb-4 md:border-b md:border-slate-800/80">
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div>
            <h1 className="text-[22px] md:text-xl font-bold tracking-tight text-white leading-tight">
              Model Rankings
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Ranked by Model Edge · {selectedSport === 'ALL' ? 'All Sports' : selectedSport}
            </p>
          </div>
          {lockedCount > 0 && (
            <button
              type="button"
              onClick={() => setHideLocked(v => !v)}
              aria-pressed={hideLocked}
              className={`md:hidden h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                hideLocked
                  ? 'bg-teal-500/15 border-teal-400/50 text-teal-200'
                  : 'bg-[#0c131c] border-white/10 text-slate-400'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full transition-colors ${
                  hideLocked ? 'bg-teal-300' : 'bg-slate-600'
                }`}
              />
              <span>Hide Locked</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-0.5 md:pb-0">
          <div className="inline-flex items-center gap-1.5 shrink-0">
            {sportsList.map(sport => {
              const active = selectedSport === sport;
              return (
                <button
                  key={sport}
                  type="button"
                  onClick={() => {
                    if (sport === 'UCL') {
                      window.location.href = '/soccer-cl';
                      return;
                    }
                    if (sport === 'EPL') {
                      window.location.href = '/soccer-pl';
                      return;
                    }
                    setSelectedSport(sport);
                    window.history.replaceState(null, '', `/model?sport=${sport}`);
                  }}
                  className={`h-9 md:h-8 px-4 md:px-3.5 rounded-full border text-xs tracking-wide transition-all whitespace-nowrap shrink-0 active:scale-[0.97] ${
                    active
                      ? 'bg-[#01BDC6] md:bg-indigo-500/20 border-[#01BDC6] md:border-indigo-400/60 text-slate-950 md:text-indigo-200 font-bold shadow-[0_0_16px_rgba(1,189,198,0.28)] md:shadow-none'
                      : 'bg-[#0c131c] md:bg-[#0f121b] border-white/[0.09] md:border-slate-800 text-slate-300 md:text-slate-400 font-semibold hover:text-white hover:border-white/20 md:hover:border-slate-700 hover:bg-white/[0.04]'
                  }`}
                >
                  {sport === 'ALL' ? 'All' : sport}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowAllDesktopPicks(v => !v)}
            aria-pressed={!showAllDesktopPicks}
            title="Show only the top 30% of each NBA & NFL slate (e.g. 2 of 7, 3 of 10)"
            className={`hidden md:inline-flex h-8 px-3.5 rounded-full border text-xs font-medium items-center gap-2 whitespace-nowrap shrink-0 transition-all ${
              !showAllDesktopPicks
                ? 'bg-teal-500/15 border-teal-400/50 text-teal-200'
                : 'bg-[#0f121b] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full transition-colors ${
                !showAllDesktopPicks ? 'bg-teal-300' : 'bg-slate-600'
              }`}
            />
            <span>Top 30%</span>
          </button>

          {lockedCount > 0 && (
            <button
              type="button"
              onClick={() => setHideLocked(v => !v)}
              aria-pressed={hideLocked}
              className={`hidden md:inline-flex h-8 px-3.5 rounded-full border text-xs font-medium items-center gap-2 whitespace-nowrap shrink-0 transition-all ${
                hideLocked
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                  : 'bg-[#0f121b] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full transition-colors ${
                  hideLocked ? 'bg-emerald-400' : 'bg-slate-600'
                }`}
              />
              <span>Hide Locked</span>
            </button>
          )}
        </div>
      </header>

      {/* Content */}
      {loading ? (
        <div className="rounded-xl border border-slate-800/90 bg-[#0f121b] py-16 flex items-center justify-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
          <span>
            {selectedSport === 'ALL'
              ? 'Loading games across all sports...'
              : `Loading ${selectedSport} games...`}
          </span>
        </div>
      ) : visiblePredictions.length === 0 ? (
        <div className="rounded-xl border border-slate-800/90 bg-[#0f121b] py-14 px-6 text-center space-y-3">
          <p className="text-xs text-slate-400">
            {hideLocked && lockedCount > 0
              ? `All ${lockedCount} ${selectedSport === 'ALL' ? '' : `${selectedSport} `}game${lockedCount === 1 ? ' is' : 's are'} locked.`
              : selectedSport === 'ALL'
                ? 'No games found for analysis across active sports.'
                : `No ${selectedSport} games found for analysis.`}
          </p>
          {hideLocked && lockedCount > 0 && (
            <button
              type="button"
              onClick={() => setHideLocked(false)}
              className="h-8 px-3 rounded-lg border border-slate-700 bg-[#141824] hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors"
            >
              Show Locked Games
            </button>
          )}
        </div>
      ) : (
        <>
        {/* Mobile (< md): Top 30% High-Value Picks per slate (others hidden by default) */}
        <div className="md:hidden space-y-3">
          {!showAllMobilePicks && mobileHighValuePicks.length === 0 && (
            <div className="rounded-xl border border-white/[0.08] bg-[#0c131c] px-4 py-5 text-center text-xs text-slate-400">
              No high-value plays right now.
            </div>
          )}
          {mobileDisplayPredictions.map((item, idx) => {
            const pred = item.prediction?.prediction || {};
            const comps = item.prediction?.components;
            const gameSport = (item.game.sport || 'NFL') as SupportedSport;
            const isHomePick = matchesTeamName(pred.recommendedSide, item.game.homeTeam.name);
            const isAwayPick = !isHomePick && matchesTeamName(pred.recommendedSide, item.game.awayTeam.name);
            const isLocked = Boolean(item.prediction?.isLocked);

            const marketSpread = pred.marketSpread;
            const projectedSpread = pred.projectedSpread;
            const hasMarketSpread =
              marketSpread !== null &&
              marketSpread !== undefined &&
              Number.isFinite(Number(marketSpread));
            const vegasOnPick = hasMarketSpread
              ? isAwayPick
                ? -Number(marketSpread)
                : Number(marketSpread)
              : null;
            const projOnPick = Number.isFinite(Number(projectedSpread))
              ? isAwayPick
                ? -Number(projectedSpread)
                : Number(projectedSpread)
              : null;

            const pointsEdge =
              hasMarketSpread && projOnPick !== null && vegasOnPick !== null
                ? Math.abs(Number(marketSpread) - Number(projectedSpread))
                : null;

            const rawSignalStr = String(pred.betSignal || '').trim();
            const isNoPlaySignal = /^no play$/i.test(rawSignalStr);
            const minPlayableEdge = gameSport === 'NBA' ? 0.7 : 0.25;
            const meetsEdgeThreshold = pointsEdge === null || pointsEdge >= minPlayableEdge;
            const hasPick = Boolean(
              hasMarketSpread &&
              pred.recommendedSide &&
              (isHomePick || isAwayPick) &&
              !isNoPlaySignal &&
              meetsEdgeThreshold
            );
            const isGuardrailHold =
              !hasPick &&
              Boolean(
                pred.guardrailTriggered ||
                (gameSport === 'NBA' && pointsEdge !== null && pointsEdge >= 2.98)
              );
            const isInjuryUpdateExpanded = expandedInjuryUpdateIds.has(item.game.id);

            const zScoreNum = Number(pred.zScore);
            const hasZ = Number.isFinite(zScoreNum);
            const isPositivePlay = hasPick && pointsEdge !== null && pointsEdge >= minPlayableEdge;
            const isTopEdge = isPositivePlay && (idx < 2 || (pointsEdge !== null && pointsEdge >= 8));

            const isExpanded = expandedGameId === item.game.id;
            const showAllInjuries = expandedInjuriesIds.has(item.game.id);
            const {
              away: awayInjuries,
              home: homeInjuries,
              all: allInjuries,
            } = extractInjuriesByTeam(item, liveInjuriesMap);
            const injuryLimit = showAllInjuries ? Infinity : 4;

            const awayCode = getLeagueTeamCode(item.game.awayTeam.name, gameSport);
            const homeCode = getLeagueTeamCode(item.game.homeTeam.name, gameSport);
            const pickLogo = isHomePick
              ? item.game.homeTeam.logo
              : isAwayPick
                ? item.game.awayTeam.logo
                : '';
            const marketId = `${item.game.oddsApiId || item.game.id}_spread`;
            const isInSlip = picks.some(p => p.marketId === marketId);

            const awayProjPts = Number(comps?.away?.finalTPR);
            const homeProjPts = Number(comps?.home?.finalTPR);
            const hasProjScore =
              Number.isFinite(awayProjPts) &&
              Number.isFinite(homeProjPts) &&
              awayProjPts > 0 &&
              homeProjPts > 0;

            const pickWinProb = isHomePick
              ? Number(pred.homeWinProb)
              : isAwayPick
                ? Number(pred.awayWinProb)
                : Number(pred.homeWinProb);
            const hasWinProb = Number.isFinite(pickWinProb) && pickWinProb > 0 && pickWinProb < 100;

            const prevItem = idx > 0 ? mobileDisplayPredictions[idx - 1] : null;
            const showLaterDayDivider = Boolean(
              prevItem &&
              !isLocked &&
              !prevItem.prediction?.isLocked &&
              isGameTodayNy(prevItem.game) &&
              !isGameTodayNy(item.game)
            );

            return (
              <Fragment key={`m-${item.game.id}`}>
                {showLaterDayDivider && (
                  <div className="pt-2 pb-0.5 px-1 flex items-center gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 whitespace-nowrap">
                      Upcoming · Later Days
                    </span>
                    <div className="h-px flex-1 bg-white/[0.08]" />
                  </div>
                )}
                <div
                  className={`rounded-2xl border bg-[#0c131c] overflow-hidden shadow-lg transition-colors ${
                  isTopEdge
                    ? 'border-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.08)]'
                    : 'border-white/[0.09]'
                } ${isLocked ? 'opacity-65' : ''}`}
              >
                <div className="p-4 space-y-3.5">
                  {/* Top Row: Rank + League Badge + Start Time + Edge Pill */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-7 min-w-[32px] px-2 rounded-lg border text-xs font-extrabold tabular-nums inline-flex items-center justify-center shrink-0 ${
                          isPositivePlay
                            ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                            : 'border-white/10 bg-white/[0.05] text-slate-300'
                        }`}
                      >
                        #{idx + 1}
                      </span>

                      <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
                        {isLocked ? (
                          <span className="inline-flex items-center gap-1 text-slate-300 font-medium">
                            <Lock className="w-3 h-3" />
                            Locked
                          </span>
                        ) : (
                          formatGameStart(item.game.startTime)
                        )}
                      </span>
                    </div>

                    {pointsEdge !== null ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums whitespace-nowrap shrink-0 ${
                          isTopEdge
                            ? 'border-emerald-400/60 bg-emerald-500/18 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.22)]'
                            : isPositivePlay
                              ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                              : 'border-white/10 bg-white/[0.05] text-slate-400'
                        }`}
                      >
                        {isTopEdge && <TrendingUp className="w-3.5 h-3.5 shrink-0" />}
                        <span>
                          {isPositivePlay ? '+' : ''}
                          {pointsEdge.toFixed(1)} pts
                        </span>
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500 shrink-0">—</span>
                    )}
                  </div>

                  {/* Matchup Row */}
                  <div className="flex items-center gap-2 text-[15px] font-bold text-white leading-snug">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {item.game.awayTeam.logo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.game.awayTeam.logo}
                          alt=""
                          className="w-6 h-6 object-contain drop-shadow shrink-0"
                        />
                      )}
                      <span className="truncate">{awayCode}</span>
                    </div>
                    <span className="text-slate-500 text-xs font-medium shrink-0">@</span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      {item.game.homeTeam.logo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.game.homeTeam.logo}
                          alt=""
                          className="w-6 h-6 object-contain drop-shadow shrink-0"
                        />
                      )}
                      <span className="truncate">{homeCode}</span>
                    </div>
                  </div>

                  {/* Prominent Recommended Pick Highlight */}
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                      hasPick
                        ? 'border-emerald-500/35 bg-emerald-500/[0.09]'
                        : 'border-white/[0.07] bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {hasPick && pickLogo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={pickLogo}
                          alt=""
                          className="w-7 h-7 object-contain shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider ${
                              hasPick ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          >
                            Model Pick:
                          </span>
                          {pred.pickStage === 'early_look' && (
                            <span
                              title={
                                pred.hasQuestionableInjuries && Array.isArray(pred.questionablePlayers) && pred.questionablePlayers.length > 0
                                  ? `Early lean — pending injury report: ${pred.questionablePlayers.join(', ')}`
                                  : 'Early lean — will lock Official ~3h before tip-off'
                              }
                              className="inline-flex items-center rounded-full border border-sky-400/40 bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-300"
                            >
                              Early Look
                            </span>
                          )}
                          {isGuardrailHold && (
                            <span
                              title={
                                pred.guardrailReason ||
                                `Outlier guardrail: raw model disagreement exceeded 8.5 pts vs. Vegas (${pointsEdge !== null ? `${pointsEdge.toFixed(1)} pts blended` : 'large gap'})`
                              }
                              className="inline-flex items-center rounded-full border border-orange-400/40 bg-orange-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-orange-300"
                            >
                              Guardrail
                            </span>
                          )}
                          {pred.pickChangedReason === 'injury_update' && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                toggleInjuryUpdateNote(item.game.id);
                              }}
                              aria-expanded={isInjuryUpdateExpanded}
                              title={isInjuryUpdateExpanded ? 'Hide injury update details' : 'Click to view injury update details'}
                              className="inline-flex items-center gap-1 rounded-full border border-amber-400/45 bg-amber-500/15 hover:bg-amber-500/25 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-300 transition-colors cursor-pointer"
                            >
                              Injury Update
                              <ChevronDown className={`w-2.5 h-2.5 transition-transform ${isInjuryUpdateExpanded ? 'rotate-180' : ''}`} />
                            </button>
                          )}
                        </div>
                        <span
                          className={`block text-[16px] font-extrabold leading-tight truncate tabular-nums ${
                            hasPick ? 'text-white' : 'text-slate-400'
                          }`}
                        >
                          {hasPick
                            ? `${getLeagueTeamCode(pred.recommendedSide, gameSport)}${vegasOnPick !== null ? ` ${formatLine(vegasOnPick)}` : ''}`
                            : 'No Play'}
                        </span>
                        {isGuardrailHold && (
                          <span className="block text-[10px] font-medium text-orange-300/85 mt-0.5 leading-snug">
                            Held back: raw edge &gt; 8.5 pts vs. Vegas
                          </span>
                        )}
                        {pred.pickStage === 'early_look' &&
                          pred.hasQuestionableInjuries &&
                          Array.isArray(pred.questionablePlayers) &&
                          pred.questionablePlayers.length > 0 && (
                            <span className="block text-[10px] font-medium text-sky-300/85 mt-0.5 leading-snug">
                              Pending injury: {pred.questionablePlayers.slice(0, 2).join(', ')}
                            </span>
                          )}
                        {pred.pickChangedReason === 'injury_update' &&
                          isInjuryUpdateExpanded &&
                          pred.pickChangeNote && (
                            <span className="block text-[10px] font-medium text-amber-300/90 mt-1 rounded-md border border-amber-400/25 bg-amber-500/10 px-2 py-1 leading-snug">
                              {pred.pickChangeNote}
                            </span>
                          )}
                      </div>
                    </div>
                  </div>

                  {/* Vegas vs. Model Comparison */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-white/[0.07] bg-[#101822] px-3 py-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Vegas Line
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        {(pickLogo || item.game.homeTeam.logo) && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={pickLogo || item.game.homeTeam.logo}
                            alt=""
                            className="w-5 h-5 object-contain shrink-0"
                          />
                        )}
                        <span className="text-[15px] font-mono font-bold text-white tabular-nums">
                          {vegasOnPick !== null ? formatLine(vegasOnPick) : '—'}
                        </span>
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/[0.07] bg-[#101822] px-3 py-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Model Line
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        {(pickLogo || item.game.homeTeam.logo) && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={pickLogo || item.game.homeTeam.logo}
                            alt=""
                            className="w-5 h-5 object-contain shrink-0"
                          />
                        )}
                        <span className="text-[15px] font-mono font-bold text-teal-300 tabular-nums">
                          {projOnPick !== null ? formatLine(projOnPick, true) : '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Primary Action + Expand Details */}
                  <div className="flex items-center gap-2">
                    {hasPick && vegasOnPick !== null && !isLocked ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleAddToSlip(item, pred.recommendedSide, vegasOnPick, isHomePick)
                        }
                        className={`flex-1 h-11 rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.99] ${
                          isInSlip
                            ? 'bg-emerald-500/15 border border-emerald-400/50 text-emerald-300'
                            : isTopEdge
                              ? 'bg-gradient-to-r from-[#01BDC6] to-[#12d6c5] text-slate-950 shadow-[0_0_14px_rgba(1,189,198,0.28)]'
                              : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                        }`}
                      >
                        {isInSlip ? (
                          <>
                            <Check className="w-4 h-4 shrink-0" />
                            <span>Added to Slip</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-4 h-4 shrink-0" />
                            <span>
                              Add {getLeagueTeamCode(pred.recommendedSide, gameSport)} {formatLine(vegasOnPick)} to Slip
                            </span>
                          </>
                        )}
                      </button>
                    ) : (
                      <div className="flex-1 h-11 rounded-xl border border-white/[0.07] bg-white/[0.03] text-xs font-semibold text-slate-500 inline-flex items-center justify-center">
                        {isLocked ? 'Game Locked' : 'No Actionable Pick'}
                      </div>
                    )}

                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? 'Hide details' : 'Show details and injuries'}
                      onClick={() => setExpandedGameId(isExpanded ? null : item.game.id)}
                      className="h-11 px-3 rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 hover:text-white inline-flex items-center justify-center gap-1 text-xs font-semibold shrink-0 active:bg-white/[0.08]"
                    >
                      <span>Info</span>
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-150 ${
                          isExpanded ? 'rotate-180 text-teal-300' : ''
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Mobile Expanded Details */}
                {isExpanded && (
                  <div className="bg-[#080d14] border-t border-white/[0.07] px-4 py-3.5 space-y-3 text-xs">
                    <div className="space-y-2">
                      {hasProjScore && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-400">Projected Score</span>
                          <span className="font-mono font-semibold text-slate-100 tabular-nums">
                            {awayCode} {awayProjPts.toFixed(1)} – {homeProjPts.toFixed(1)} {homeCode}
                          </span>
                        </div>
                      )}
                      {hasWinProb && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-400">
                            Win Prob ({hasPick ? getLeagueTeamCode(pred.recommendedSide, gameSport) : homeCode})
                          </span>
                          <span className="font-mono font-semibold text-slate-100 tabular-nums">
                            {pickWinProb.toFixed(0)}%
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-400">Z-Score</span>
                        <span className="font-mono font-semibold text-slate-200 tabular-nums">
                          {hasZ ? `${zScoreNum > 0 ? '+' : ''}${zScoreNum.toFixed(2)}` : '—'}
                        </span>
                      </div>
                      {item.prediction?.trace && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setDetailItem(item);
                          }}
                          className="pt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-teal-300"
                        >
                          <Calculator className="w-3.5 h-3.5" />
                          <span>View full breakdown</span>
                        </button>
                      )}
                    </div>

                    <div className="border-t border-white/[0.06] pt-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Key Injuries ({allInjuries.length})
                        </span>
                        {(awayInjuries.length > 4 || homeInjuries.length > 4) && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              toggleShowAllInjuries(item.game.id);
                            }}
                            className="text-xs font-medium text-teal-300"
                          >
                            {showAllInjuries ? 'Show less' : 'View all'}
                          </button>
                        )}
                      </div>
                      {allInjuries.length === 0 ? (
                        <p className="text-xs text-slate-500">No key injuries reported.</p>
                      ) : (
                        <div className="grid grid-cols-2 gap-3">
                          {[
                            { team: item.game.awayTeam, code: awayCode, injuries: awayInjuries },
                            { team: item.game.homeTeam, code: homeCode, injuries: homeInjuries },
                          ].map(({ team, code, injuries }, sideIdx) => (
                            <div
                              key={`m-inj-col-${team.name}`}
                              className={`min-w-0 space-y-2 ${
                                sideIdx === 1 ? 'border-l border-white/[0.08] pl-3' : ''
                              }`}
                            >
                              <div className="flex flex-col items-center gap-1 pb-2 border-b border-white/[0.07]">
                                {team.logo && (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={team.logo}
                                    alt={team.name}
                                    className="w-7 h-7 object-contain"
                                  />
                                )}
                                <div className="flex items-center gap-1 text-[11px] font-bold text-slate-100">
                                  <span>{code}</span>
                                  <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                                    ({injuries.length})
                                  </span>
                                </div>
                              </div>
                              {injuries.length === 0 ? (
                                <p className="text-[11px] text-slate-500 text-center py-1">None</p>
                              ) : (
                                <div className="space-y-2">
                                  {injuries.slice(0, injuryLimit).map((inj, i) => (
                                    <div
                                      key={`m-inj-${team.name}-${inj.name}-${i}`}
                                      className="text-[11px] leading-snug"
                                    >
                                      <div className="text-slate-200 font-medium truncate">
                                        {inj.name}
                                      </div>
                                      <div className="text-[10px] text-rose-400/90 font-medium">
                                        {inj.status || inj.impact}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
              </Fragment>
            );
          })}
          {hiddenMobileCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAllMobilePicks(prev => !prev)}
              aria-expanded={showAllMobilePicks}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05] py-2.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
            >
              <span>
                {showAllMobilePicks
                  ? 'Show top picks only'
                  : `Show ${hiddenMobileCount} more ${hiddenMobileCount === 1 ? 'game' : 'games'}`}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showAllMobilePicks ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>

        {/* Desktop (md+): Tight 5-Column Plain-English Table */}
        <div className="hidden md:block rounded-xl border border-slate-800/90 bg-[#0f121b] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#121622] border-b border-slate-800/80 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pl-4 pr-3">Matchup</th>
                  <th className="py-2.5 px-3">Model Pick</th>
                  <th className="py-2.5 px-3">Vegas vs. Model</th>
                  <th className="py-2.5 px-3 text-right">Edge</th>
                  <th className="py-2.5 pl-3 pr-4 text-right w-36">
                    <div className="inline-flex items-center justify-end gap-2">
                      <span className="w-[72px] text-center">Action</span>
                      <span className="w-6 shrink-0" aria-hidden="true" />
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {desktopDisplayPredictions.length === 0 && !showAllDesktopPicks && (
                  <tr>
                    <td colSpan={5} className="py-10 px-4 text-center text-xs text-slate-400">
                      No top 30% plays meet the value threshold right now.
                    </td>
                  </tr>
                )}
                {desktopDisplayPredictions.map((item, idx) => {
                  const pred = item.prediction?.prediction || {};
                  const comps = item.prediction?.components;
                  const isHomePick = matchesTeamName(pred.recommendedSide, item.game.homeTeam.name);
                  const isAwayPick = !isHomePick && matchesTeamName(pred.recommendedSide, item.game.awayTeam.name);
                  const isLocked = Boolean(item.prediction?.isLocked);

                  const marketSpread = pred.marketSpread;
                  const projectedSpread = pred.projectedSpread;
                  const hasMarketSpread =
                    marketSpread !== null &&
                    marketSpread !== undefined &&
                    Number.isFinite(Number(marketSpread));
                  const vegasOnPick = hasMarketSpread
                    ? isAwayPick
                      ? -Number(marketSpread)
                      : Number(marketSpread)
                    : null;
                  const projOnPick = Number.isFinite(Number(projectedSpread))
                    ? isAwayPick
                      ? -Number(projectedSpread)
                      : Number(projectedSpread)
                    : null;

                  const pointsEdge =
                    hasMarketSpread && projOnPick !== null && vegasOnPick !== null
                      ? Math.abs(Number(marketSpread) - Number(projectedSpread))
                      : null;

                  const gameSport = (item.game.sport || 'NFL') as SupportedSport;
                  const rawSignalStr = String(pred.betSignal || '').trim();
                  const isNoPlaySignal = /^no play$/i.test(rawSignalStr);
                  const minPlayableEdge = gameSport === 'NBA' ? 0.7 : 0.25;
                  const meetsEdgeThreshold = pointsEdge === null || pointsEdge >= minPlayableEdge;
                  const hasPick = Boolean(
                    hasMarketSpread &&
                    pred.recommendedSide &&
                    (isHomePick || isAwayPick) &&
                    !isNoPlaySignal &&
                    meetsEdgeThreshold
                  );
                  const isGuardrailHold =
                    !hasPick &&
                    Boolean(
                      pred.guardrailTriggered ||
                      (gameSport === 'NBA' && pointsEdge !== null && pointsEdge >= 2.98)
                    );
                  const isInjuryUpdateExpanded = expandedInjuryUpdateIds.has(item.game.id);

                  const zScoreNum = Number(pred.zScore);
                  const hasZ = Number.isFinite(zScoreNum);
                  const isPositivePlay = hasPick && pointsEdge !== null && pointsEdge >= minPlayableEdge;

                  const isExpanded = expandedGameId === item.game.id;
                  const showAllInjuries = expandedInjuriesIds.has(item.game.id);
                  const {
                    away: awayInjuries,
                    home: homeInjuries,
                    all: allInjuries,
                  } = extractInjuriesByTeam(item, liveInjuriesMap);
                  const displayedInjuries = allInjuries.slice(0, 4);

                  const pickLogo = isHomePick
                    ? item.game.homeTeam.logo
                    : isAwayPick
                      ? item.game.awayTeam.logo
                      : '';
                  const marketId = `${item.game.oddsApiId || item.game.id}_spread`;
                  const isInSlip = picks.some(p => p.marketId === marketId);

                  // Deeper math fields for the expanded drawer only
                  const awayProjPts = Number(comps?.away?.finalTPR);
                  const homeProjPts = Number(comps?.home?.finalTPR);
                  const hasProjScore =
                    Number.isFinite(awayProjPts) &&
                    Number.isFinite(homeProjPts) &&
                    awayProjPts > 0 &&
                    homeProjPts > 0;

                  const pickWinProb = isHomePick
                    ? Number(pred.homeWinProb)
                    : isAwayPick
                      ? Number(pred.awayWinProb)
                      : Number(pred.homeWinProb);
                  const hasWinProb = Number.isFinite(pickWinProb) && pickWinProb > 0 && pickWinProb < 100;

                  const prevItem = idx > 0 ? visiblePredictions[idx - 1] : null;
                  const showLaterDayDivider = Boolean(
                    prevItem &&
                    !isLocked &&
                    !prevItem.prediction?.isLocked &&
                    isGameTodayNy(prevItem.game) &&
                    !isGameTodayNy(item.game)
                  );

                  return (
                    <Fragment key={item.game.id}>
                      {showLaterDayDivider && (
                        <tr className="bg-[#121622]/80">
                          <td
                            colSpan={5}
                            className="py-1.5 pl-4 pr-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400"
                          >
                            Upcoming · Later Days
                          </td>
                        </tr>
                      )}
                      <tr
                        onClick={() => setExpandedGameId(isExpanded ? null : item.game.id)}
                        className={`cursor-pointer transition-colors ${
                          isLocked ? 'opacity-55 hover:opacity-80' : ''
                        } ${isExpanded ? 'bg-slate-900/45' : 'hover:bg-slate-900/35'}`}
                      >
                        {/* Matchup */}
                        <td className="py-3 pl-4 pr-3 align-middle whitespace-nowrap">
                          <div className="flex items-center gap-1.5 text-sm font-medium text-slate-100">
                            {item.game.awayTeam.logo && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.game.awayTeam.logo}
                                alt=""
                                className="w-4 h-4 object-contain shrink-0"
                              />
                            )}
                            <span>{item.game.awayTeam.name}</span>
                            <span className="text-slate-600 text-xs mx-0.5">@</span>
                            {item.game.homeTeam.logo && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.game.homeTeam.logo}
                                alt=""
                                className="w-4 h-4 object-contain shrink-0"
                              />
                            )}
                            <span>{item.game.homeTeam.name}</span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                            {isLocked ? (
                              <span className="inline-flex items-center gap-1 text-slate-400">
                                <Lock className="w-2.5 h-2.5" />
                                Locked
                              </span>
                            ) : (
                              <span>{formatGameStart(item.game.startTime)}</span>
                            )}
                          </div>
                        </td>

                        {/* Model Pick */}
                        <td className="py-3 px-3 align-middle whitespace-nowrap">
                          {hasPick ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                                {pickLogo && (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={pickLogo} alt="" className="w-4 h-4 object-contain shrink-0" />
                                )}
                                <span>
                                  {pred.recommendedSide}
                                  {vegasOnPick !== null ? ` ${formatLine(vegasOnPick)}` : ''}
                                </span>
                                {pred.pickStage === 'early_look' && (
                                  <span
                                    title={
                                      pred.hasQuestionableInjuries && Array.isArray(pred.questionablePlayers) && pred.questionablePlayers.length > 0
                                        ? `Early lean — pending injury report: ${pred.questionablePlayers.join(', ')}`
                                        : 'Early lean — locks Official ~3h before tip-off'
                                    }
                                    className="inline-flex items-center rounded-full border border-sky-400/40 bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-sky-300"
                                  >
                                    Early Look
                                  </span>
                                )}
                                {pred.pickStage === 'official' &&
                                  pred.pickChangedReason !== 'injury_update' && (
                                    <span className="inline-flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-300">
                                      <Lock className="w-2.5 h-2.5" />
                                      Official
                                    </span>
                                  )}
                                {pred.pickChangedReason === 'injury_update' && (
                                  <button
                                    type="button"
                                    onClick={e => {
                                      e.stopPropagation();
                                      toggleInjuryUpdateNote(item.game.id);
                                    }}
                                    aria-expanded={isInjuryUpdateExpanded}
                                    title={isInjuryUpdateExpanded ? 'Hide injury update details' : 'Click to view injury update details'}
                                    className="inline-flex items-center gap-1 rounded-full border border-amber-400/45 bg-amber-500/15 hover:bg-amber-500/25 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-300 transition-colors cursor-pointer"
                                  >
                                    Injury Update
                                    <ChevronDown className={`w-2.5 h-2.5 transition-transform ${isInjuryUpdateExpanded ? 'rotate-180' : ''}`} />
                                  </button>
                                )}
                              </div>
                              {pred.pickChangedReason === 'injury_update' &&
                                isInjuryUpdateExpanded &&
                                pred.pickChangeNote && (
                                  <div className="text-[10px] text-amber-300/90 max-w-[260px] whitespace-normal rounded-md border border-amber-400/25 bg-amber-500/10 px-2 py-1 mt-1 leading-snug">
                                    {pred.pickChangeNote}
                                  </div>
                                )}
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-medium text-slate-500">No Play</span>
                              {isGuardrailHold && (
                                <span
                                  title={
                                    pred.guardrailReason ||
                                    'Outlier guardrail: raw model disagreement exceeded 8.5 pts vs. Vegas'
                                  }
                                  className="inline-flex items-center rounded-full border border-orange-400/40 bg-orange-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-orange-300"
                                >
                                  Guardrail
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Vegas vs. Model (clean stacked numbers with pick logo) */}
                        <td className="py-3 px-3 align-middle whitespace-nowrap">
                          <div className="text-xs tabular-nums leading-snug space-y-0.5">
                            <div className="flex items-center gap-1.5 text-slate-400">
                              <span className="w-9">Vegas</span>
                              {(pickLogo || item.game.homeTeam.logo) && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={pickLogo || item.game.homeTeam.logo}
                                  alt=""
                                  className="w-3.5 h-3.5 object-contain shrink-0"
                                />
                              )}
                              <span className="font-mono font-semibold text-slate-200">
                                {vegasOnPick !== null ? formatLine(vegasOnPick) : '—'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-slate-500">
                              <span className="w-9">Model</span>
                              {(pickLogo || item.game.homeTeam.logo) && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={pickLogo || item.game.homeTeam.logo}
                                  alt=""
                                  className="w-3.5 h-3.5 object-contain shrink-0"
                                />
                              )}
                              <span className="font-mono font-semibold text-indigo-300">
                                {projOnPick !== null ? formatLine(projOnPick, true) : '—'}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Edge */}
                        <td className="py-3 px-3 text-right align-middle whitespace-nowrap">
                          <span
                            className={`text-sm font-mono font-semibold tabular-nums ${
                              isPositivePlay ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          >
                            {pointsEdge !== null
                              ? `${isPositivePlay ? '+' : ''}${pointsEdge.toFixed(1)} pts`
                              : '—'}
                          </span>
                        </td>

                        {/* Action (+ Slip directly on row) + expand chevron */}
                        <td
                          className="py-3 pl-3 pr-4 text-right align-middle whitespace-nowrap"
                          onClick={e => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-2">
                            {hasPick && vegasOnPick !== null && !isLocked ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleAddToSlip(item, pred.recommendedSide, vegasOnPick, isHomePick)
                                }
                                className={`h-7 w-[72px] rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                                  isInSlip
                                    ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300'
                                    : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                }`}
                              >
                                {isInSlip ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    <span>Added</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus className="w-3 h-3" />
                                    <span>Slip</span>
                                  </>
                                )}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-600 w-[72px] h-7 inline-flex items-center justify-center">
                                —
                              </span>
                            )}

                            <button
                              type="button"
                              aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
                              onClick={() => setExpandedGameId(isExpanded ? null : item.game.id)}
                              className="w-6 h-6 inline-flex items-center justify-center text-slate-500 hover:text-slate-200 transition-colors shrink-0"
                            >
                              <ChevronDown
                                className={`w-4 h-4 transition-transform duration-150 ${
                                  isExpanded ? 'rotate-180 text-indigo-400' : ''
                                }`}
                              />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Minimal Expanded Drawer */}
                      {isExpanded && (
                        <tr className="bg-[#0b0e17]">
                          <td colSpan={5} className="px-4 sm:px-6 py-4">
                            <div
                              className={`grid gap-6 ${
                                showAllInjuries ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'
                              }`}
                            >
                              {/* Left / Top: Compact Model Summary */}
                              <div className="space-y-2">
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                  Model Summary
                                </div>
                                <dl
                                  className={
                                    showAllInjuries
                                      ? 'flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs'
                                      : 'space-y-1.5 text-xs'
                                  }
                                >
                                  {hasProjScore && (
                                    <div className="flex items-center justify-between gap-4">
                                      <dt className="text-slate-400">Projected Score</dt>
                                      <dd className="font-mono font-medium text-slate-100 tabular-nums">
                                        {getTeamAbbrShort(item.game.awayTeam.name)} {awayProjPts.toFixed(1)} –{' '}
                                        {homeProjPts.toFixed(1)} {getTeamAbbrShort(item.game.homeTeam.name)}
                                      </dd>
                                    </div>
                                  )}
                                  {hasWinProb && (
                                    <div className="flex items-center justify-between gap-4">
                                      <dt className="text-slate-400">
                                        Win Probability ({hasPick ? getTeamAbbrShort(pred.recommendedSide) : getTeamAbbrShort(item.game.homeTeam.name)})
                                      </dt>
                                      <dd className="font-mono font-medium text-slate-100 tabular-nums">
                                        {pickWinProb.toFixed(0)}%
                                      </dd>
                                    </div>
                                  )}
                                  <div className="flex items-center justify-between gap-4">
                                    <dt className="text-slate-400">Z-Score</dt>
                                    <dd className="font-mono font-medium text-slate-200 tabular-nums">
                                      {hasZ ? `${zScoreNum > 0 ? '+' : ''}${zScoreNum.toFixed(2)}` : '—'}
                                    </dd>
                                  </div>
                                </dl>

                                {item.prediction?.trace && (
                                  <button
                                    type="button"
                                    onClick={e => {
                                      e.stopPropagation();
                                      setDetailItem(item);
                                    }}
                                    className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-400 hover:text-indigo-300 transition-colors"
                                  >
                                    <Calculator className="w-3 h-3" />
                                    <span>View full breakdown</span>
                                  </button>
                                )}
                              </div>

                              {/* Right / Full-width when expanded: Key Injuries */}
                              <div
                                className={`space-y-2 ${
                                  showAllInjuries ? 'border-t border-slate-800/70 pt-4' : ''
                                }`}
                              >
                                <div className="flex items-center justify-between gap-3">
                                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                    Key Injuries{showAllInjuries ? ` (${allInjuries.length})` : ''}
                                  </div>
                                  {showAllInjuries && allInjuries.length > 4 && (
                                    <button
                                      type="button"
                                      onClick={e => {
                                        e.stopPropagation();
                                        toggleShowAllInjuries(item.game.id);
                                      }}
                                      className="text-[11px] font-medium text-indigo-400 hover:text-indigo-300 transition-colors"
                                    >
                                      Show less
                                    </button>
                                  )}
                                </div>
                                {allInjuries.length === 0 ? (
                                  <p className="text-xs text-slate-500">No key injuries reported.</p>
                                ) : showAllInjuries ? (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-1">
                                    {[
                                      { team: item.game.awayTeam, injuries: awayInjuries },
                                      { team: item.game.homeTeam, injuries: homeInjuries },
                                    ].map(({ team, injuries }, sideIdx) => (
                                      <div
                                        key={team.name}
                                        className={`space-y-2 min-w-0 ${
                                          sideIdx === 1
                                            ? 'sm:border-l sm:border-slate-800/70 sm:pl-6'
                                            : ''
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-800/70">
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            {team.logo && (
                                              // eslint-disable-next-line @next/next/no-img-element
                                              <img
                                                src={team.logo}
                                                alt=""
                                                className="w-4 h-4 object-contain shrink-0"
                                              />
                                            )}
                                            <span className="text-xs font-semibold text-slate-100 truncate">
                                              {team.name}
                                            </span>
                                          </div>
                                          <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                                            {injuries.length}
                                          </span>
                                        </div>
                                        {injuries.length === 0 ? (
                                          <p className="text-xs text-slate-500">No key injuries reported.</p>
                                        ) : (
                                          <div className="space-y-1.5">
                                            {injuries.map((inj, i) => (
                                              <div
                                                key={`${team.name}-${inj.name}-${i}`}
                                                className="flex items-center justify-between gap-3 text-xs"
                                              >
                                                <span className="min-w-0 truncate text-slate-200">
                                                  {inj.name}
                                                </span>
                                                <span className="text-[11px] text-rose-400/90 shrink-0">
                                                  {inj.status || inj.impact}
                                                </span>
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="space-y-1">
                                    {displayedInjuries.map((inj, i) => (
                                      <div
                                        key={`${inj.team}-${inj.name}-${i}`}
                                        className="flex items-center justify-between gap-3 text-xs"
                                      >
                                        <div className="min-w-0 truncate text-slate-200">
                                          <span className="font-mono text-[10px] text-slate-500 mr-2">
                                            {getTeamAbbrShort(inj.team)}
                                          </span>
                                          <span>{inj.name}</span>
                                        </div>
                                        <span className="text-[11px] text-rose-400/90 shrink-0">
                                          {inj.status || inj.impact}
                                        </span>
                                      </div>
                                    ))}
                                    {allInjuries.length > 4 && (
                                      <button
                                        type="button"
                                        onClick={e => {
                                          e.stopPropagation();
                                          toggleShowAllInjuries(item.game.id);
                                        }}
                                        className="pt-1 text-[11px] font-medium text-indigo-400 hover:text-indigo-300 transition-colors"
                                      >
                                        View all ({allInjuries.length})
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hiddenDesktopCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAllDesktopPicks(prev => !prev)}
              aria-expanded={showAllDesktopPicks}
              className="w-full flex items-center justify-center gap-1.5 border-t border-slate-800/80 bg-[#121622]/70 hover:bg-[#161b2a] py-2.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
            >
              <span>
                {showAllDesktopPicks
                  ? 'Show top 30% picks only'
                  : `Show ${hiddenDesktopCount} more ${hiddenDesktopCount === 1 ? 'game' : 'games'} (outside top 30%)`}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showAllDesktopPicks ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>
        </>
      )}

      {cachedDetailItem?.prediction?.trace && (
        <GameDetailSheet
          open={Boolean(detailItem?.prediction?.trace)}
          onOpenChange={open => {
            if (!open) setDetailItem(null);
          }}
          matchup={
            cachedDetailItem.prediction.matchup ||
            `${cachedDetailItem.game.awayTeam.name} @ ${cachedDetailItem.game.homeTeam.name}`
          }
          trace={cachedDetailItem.prediction.trace}
          homeLogo={cachedDetailItem.game.homeTeam.logo}
          awayLogo={cachedDetailItem.game.awayTeam.logo}
        />
      )}
    </div>
  );
}

export default function ModelPage() {
  const { isPro, isLoading } = useProAccess();

  if (isLoading) {
    return (
      <div className="container mx-auto p-4 md:p-6 max-w-5xl space-y-4 animate-pulse">
        <div className="h-9 w-56 bg-[#0f121b] border border-slate-800/80 rounded-lg" />
        <div className="h-64 bg-[#0f121b] border border-slate-800/80 rounded-xl" />
      </div>
    );
  }

  if (!isPro) {
    return (
      <ProLockGate
        title="Models Are a Pro Feature"
        description="Upgrade to Stat Elite to unlock every game model, projected spread, and edge rating across NBA, NFL, EPL, UCL, and MLB."
      />
    );
  }

  return (
    <Suspense
      fallback={
        <div className="container mx-auto p-4 md:p-6 max-w-5xl space-y-4 animate-pulse">
          <div className="h-9 w-56 bg-[#0f121b] border border-slate-800/80 rounded-lg" />
          <div className="h-64 bg-[#0f121b] border border-slate-800/80 rounded-xl" />
        </div>
      }
    >
      <ModelPageContent />
    </Suspense>
  );
}
