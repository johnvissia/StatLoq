'use client';

import { useMemo, useState, useEffect, useRef } from 'react';
import { collection, query, where, orderBy, limit } from 'firebase/firestore';
import { useUser, useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { useAppMode } from '@/context/AppModeContext';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { UserBet } from '@/lib/types';
import { isRealMoneyBet, canDeleteSimBet } from '@/lib/bet-utils';
import { Ticket, ChevronLeft, ChevronRight, Loader, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { format, isSameDay, addDays, subDays, startOfDay, endOfDay, isBefore } from 'date-fns';
import {
  BetTicket,
  isGamePickLiveLost,
  type TicketLiveProgress,
  type TicketLiveGameScore,
  type TicketGameLogoInfo,
} from '@/components/bets/bet-ticket';
import type { Game, ParlayLeg } from '@/lib/types';
import type { PlayerMeta } from '@/lib/prop-shared';
import { normalizeLogoKey } from '@/lib/prop-shared';
import { normalizePlayerName } from '@/lib/prop-utils';
import { normalizeTeamName } from '@/lib/team-names';
import { fetchAllTeamLogos } from '@/lib/espn';
import { useToast } from '@/hooks/use-toast';

import { cn } from '@/lib/utils';
import { useRouter } from 'next/navigation';


function normMatchKey(name?: string): string {
  return normalizeTeamName(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function findMatchingDashboardGame(
  games: Game[],
  item: { gameId?: string; espnEventId?: string; sport?: string; matchup?: string }
): Game | undefined {
  let match = games.find(
    g =>
      (item.espnEventId && g.id === item.espnEventId) ||
      (item.gameId && (g.id === item.gameId || g.oddsApiId === item.gameId))
  );
  if (!match && item.matchup) {
    const parts = item.matchup.split(/\s+(?:@|vs\.?|v\.?)\s+/i);
    if (parts.length === 2) {
      const aKey = normMatchKey(parts[0]);
      const hKey = normMatchKey(parts[1]);
      match = games.find(g => {
        if (item.sport && g.sport.toUpperCase() !== item.sport.toUpperCase()) return false;
        const ga = normMatchKey(g.awayTeam?.name);
        const gh = normMatchKey(g.homeTeam?.name);
        return (
          (ga === aKey && gh === hKey) ||
          ((ga.includes(aKey) || aKey.includes(ga)) && (gh.includes(hKey) || hKey.includes(gh)))
        );
      });
    }
  }
  return match;
}

function getShortScoreTeamLabel(fullName: string): string {
  const cleaned = (fullName || '').trim();
  if (!cleaned) return '';
  if (/trail blazers/i.test(cleaned)) return 'Blazers';
  if (/white sox/i.test(cleaned)) return 'White Sox';
  if (/red sox/i.test(cleaned)) return 'Red Sox';
  if (/blue jays/i.test(cleaned)) return 'Blue Jays';
  if (/golden knights/i.test(cleaned)) return 'Knights';
  if (/timberwolves/i.test(cleaned)) return 'Wolves';
  if (/76ers/i.test(cleaned)) return '76ers';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  return parts[parts.length - 1] || cleaned;
}

export default function MyPicksPage() {
  const { user, isUserLoading } = useUser();
  const { isRealMoneyMode } = useAppMode();
  const firestore = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [selectedDate, setSelectedDate] = useState<Date>();
  const [deletingBetId, setDeletingBetId] = useState<string | null>(null);
  const [isCheckingResults, setIsCheckingResults] = useState(false);
  const [liveProgress, setLiveProgress] = useState<Record<string, TicketLiveProgress>>({});
  const [liveScores, setLiveScores] = useState<Record<string, TicketLiveGameScore>>({});
  const [gameLogos, setGameLogos] = useState<Record<string, TicketGameLogoInfo>>({});
  const [teamLogoIndex, setTeamLogoIndex] = useState<Map<string, string>>(() => new Map());
  const [playerJerseys, setPlayerJerseys] = useState<Record<string, PlayerMeta>>({});
  const [activeTab, setActiveTab] = useState<'active' | 'closed'>('active');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const earlyGradeSigRef = useRef<string>('');

  // Periodically refresh current time so the delete button disappears automatically at kickoff/tipoff
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const handleDeleteBet = async (bet: UserBet) => {
    if (!user) return;
    setDeletingBetId(bet.id);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/user/delete-bet', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ betId: bet.id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not delete pick.');
      }
      toast({
        title: bet.betType === 'parlay' ? 'Parlay Deleted' : 'Pick Deleted',
        description: `Refunded ${Number(data.refunded ?? bet.stake).toFixed(2)} coins to your simulation balance.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err?.message || 'Could not delete this pick.',
      });
    } finally {
      setDeletingBetId(null);
    }
  };

  const handleCheckResults = async (silent = false) => {
    if (!user || isCheckingResults) return;
    setIsCheckingResults(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/user/grade-my-bets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        if (!silent) {
          toast({
            variant: 'destructive',
            title: 'Check Failed',
            description: data?.error || 'Could not check finished game results right now.',
          });
        }
        return;
      }
      if (data.gradedBets > 0 || data.updatedParlayLegs > 0) {
        toast({
          title: 'Results Updated',
          description: `Graded ${data.gradedBets} settled bet${data.gradedBets === 1 ? '' : 's'}${data.updatedParlayLegs > 0 ? ` and ${data.updatedParlayLegs} parlay leg${data.updatedParlayLegs === 1 ? '' : 's'}` : ''}.`,
        });
      } else if (!silent) {
        toast({
          title: 'All Caught Up',
          description: 'No newly finished games to settle yet.',
        });
      }
    } catch {
      if (!silent) {
        toast({
          variant: 'destructive',
          title: 'Check Failed',
          description: 'Could not reach the grading service.',
        });
      }
    } finally {
      setIsCheckingResults(false);
    }
  };

  useEffect(() => {
    // Set the date only on the client-side to prevent hydration mismatch
    setSelectedDate(new Date());
  }, []);
  
  useEffect(() => {
    if (!isUserLoading && !user) {
        router.push('/login');
    }
  }, [user, isUserLoading, router]);

  // Scope Firestore listener strictly to the selected local day (avoids reading lifetime bet history)
  const selectedDayKey = selectedDate ? format(selectedDate, 'yyyy-MM-dd') : null;
  const betsQuery = useMemoFirebase(() => {
    if (!user || !firestore || !selectedDate) return null;
    const rangeStart = startOfDay(selectedDate).toISOString();
    const rangeEnd = endOfDay(selectedDate).toISOString();
    return query(
      collection(firestore, 'users', user.uid, 'bets'),
      where('placedAt', '>=', rangeStart),
      where('placedAt', '<=', rangeEnd),
      orderBy('placedAt', 'desc'),
      limit(100)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, firestore, selectedDayKey]);

  const { data: bets, isLoading: isLoadingBets } = useCollection<UserBet>(betsQuery);
  
  const loading = isUserLoading || isLoadingBets;

  const hasMaturePendingBet = useMemo(() => {
    if (!bets || bets.length === 0) return false;
    return bets.some(b => {
      if (b.status !== 'pending') return false;
      if (b.betType === 'parlay' && Array.isArray(b.legs)) {
        return b.legs.some(leg => {
          const st = leg.legStatus || leg.status || 'pending';
          if (st !== 'pending' || !leg.commenceTime) return false;
          const ms = new Date(leg.commenceTime).getTime();
          return Number.isFinite(ms) && nowMs >= ms;
        });
      }
      if (!b.commenceTime) return false;
      const ms = new Date(b.commenceTime).getTime();
      return Number.isFinite(ms) && nowMs >= ms;
    });
  }, [bets, nowMs]);

  // Auto-check finished games when opening My Picks with mature pending bets (throttled to once / 2 min)
  useEffect(() => {
    if (!user || !hasMaturePendingBet || isCheckingResults) return;
    const key = `statloq_self_grade_${user.uid}`;
    try {
      const last = Number(sessionStorage.getItem(key) || '0');
      if (Date.now() - last < 2 * 60 * 1000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
    handleCheckResults(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, hasMaturePendingBet]);



  const modeBets = useMemo(() => {
    if (!bets) return [];
    return bets.filter(bet => isRealMoneyBet(bet) === isRealMoneyMode);
  }, [bets, isRealMoneyMode]);

  const today = useMemo(() => startOfDay(new Date(nowMs)), [nowMs]);
  const isAtOrAfterToday = selectedDate ? !isBefore(startOfDay(selectedDate), today) : true;

  // Build request payload for any started player props on active (pending) bets on the visible day.
  // Include already-settled legs (won/lost/push) on active parlays so their final stat progress
  // bar and hit/miss checkmark remain visible while the rest of the slip is still live.
  const livePropItems = useMemo(() => {
    if (!bets || bets.length === 0) return [];
    const items: Array<{
      key: string;
      sport?: string;
      gameId?: string;
      espnEventId?: string;
      matchup?: string;
      commenceTime?: string;
      playerId?: string;
      playerName?: string;
      market?: string;
      line?: number;
      pick: string;
    }> = [];

    for (const bet of bets) {
      if (bet.status !== 'pending') continue;
      if (bet.betType === 'parlay' && Array.isArray(bet.legs)) {
        bet.legs.forEach((leg, idx) => {
          if (leg.betType !== 'player_prop' || !leg.commenceTime) return;
          const ms = new Date(leg.commenceTime).getTime();
          if (!Number.isFinite(ms) || nowMs < ms) return;
          items.push({
            key: `${bet.id}:${idx}`,
            sport: leg.sport || bet.sport,
            gameId: leg.gameId,
            espnEventId: leg.espnEventId,
            matchup: leg.matchup,
            commenceTime: leg.commenceTime,
            playerId: leg.playerId,
            playerName: leg.playerName,
            market: leg.market,
            line: leg.line,
            pick: leg.pick,
          });
        });
      } else if (bet.betType === 'player_prop' && bet.commenceTime) {
        const ms = new Date(bet.commenceTime).getTime();
        if (!Number.isFinite(ms) || nowMs < ms) continue;
        items.push({
          key: `${bet.id}:0`,
          sport: bet.sport,
          gameId: bet.gameId,
          espnEventId: bet.espnEventId,
          matchup: bet.matchup,
          commenceTime: bet.commenceTime,
          playerId: bet.playerId,
          playerName: bet.playerName,
          market: bet.market,
          line: bet.line,
          pick: bet.pick,
        });
      }
    }

    return items;
  }, [bets, nowMs]);

  const livePropKeysSig = useMemo(
    () => livePropItems.map(i => i.key).sort().join('|'),
    [livePropItems]
  );

  // Pending non-prop legs (moneyline / spread / total) whose games have started
  const liveGameItems = useMemo(() => {
    if (!bets || bets.length === 0) return [];
    const items: Array<{
      key: string;
      gameId?: string;
      espnEventId?: string;
      sport?: string;
      matchup?: string;
    }> = [];

    for (const bet of bets) {
      if (bet.status !== 'pending') continue;
      if (bet.betType === 'parlay' && Array.isArray(bet.legs)) {
        bet.legs.forEach((leg, idx) => {
          const st = leg.legStatus || leg.status || 'pending';
          if (st !== 'pending' || leg.betType === 'player_prop' || !leg.commenceTime) return;
          const ms = new Date(leg.commenceTime).getTime();
          if (!Number.isFinite(ms) || nowMs < ms) return;
          items.push({
            key: `${bet.id}:${idx}`,
            gameId: leg.gameId,
            espnEventId: leg.espnEventId,
            sport: leg.sport || bet.sport,
            matchup: leg.matchup,
          });
        });
      } else if (bet.betType !== 'player_prop' && bet.commenceTime) {
        const ms = new Date(bet.commenceTime).getTime();
        if (!Number.isFinite(ms) || nowMs < ms) continue;
        items.push({
          key: `${bet.id}:0`,
          gameId: bet.gameId,
          espnEventId: bet.espnEventId,
          sport: bet.sport,
          matchup: bet.matchup,
        });
      }
    }

    return items;
  }, [bets, nowMs]);

  const liveGameKeysSig = useMemo(
    () => liveGameItems.map(i => i.key).sort().join('|'),
    [liveGameItems]
  );

  // All non-prop legs on the visible day (for team logo lookup across pending, live, and settled bets)
  const nonPropGameItems = useMemo(() => {
    if (modeBets.length === 0) return [];
    const items: Array<{
      key: string;
      gameId?: string;
      espnEventId?: string;
      sport?: string;
      matchup?: string;
    }> = [];

    for (const bet of modeBets) {
      if (bet.betType === 'parlay' && Array.isArray(bet.legs)) {
        bet.legs.forEach((leg, idx) => {
          if (leg.betType === 'player_prop') return;
          items.push({
            key: `${bet.id}:${idx}`,
            gameId: leg.gameId,
            espnEventId: leg.espnEventId,
            sport: leg.sport || bet.sport,
            matchup: leg.matchup,
          });
        });
      } else if (bet.betType !== 'player_prop') {
        items.push({
          key: `${bet.id}:0`,
          gameId: bet.gameId,
          espnEventId: bet.espnEventId,
          sport: bet.sport,
          matchup: bet.matchup,
        });
      }
    }

    return items;
  }, [modeBets]);

  const nonPropGameKeysSig = useMemo(
    () => nonPropGameItems.map(i => i.key).sort().join('|'),
    [nonPropGameItems]
  );

  // Load league-wide team logo index once when any non-prop bet is visible (cached 24h in espn.ts)
  useEffect(() => {
    if (!nonPropGameKeysSig) return;
    let active = true;
    fetchAllTeamLogos()
      .then(logosMap => {
        if (!active || !logosMap) return;
        const idx = new Map<string, string>();
        for (const [name, url] of Object.entries(logosMap)) {
          if (url) idx.set(normalizeLogoKey(name), url);
        }
        setTeamLogoIndex(idx);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [nonPropGameKeysSig]);

  // Fetch /api/dashboard once when non-prop bets exist to get exact ESPN game logos (0 Firestore reads)
  useEffect(() => {
    if (!nonPropGameKeysSig || nonPropGameItems.length === 0) {
      setGameLogos({});
      return;
    }
    let active = true;
    fetch('/api/dashboard')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!active || !Array.isArray(d?.games)) return;
        const games: Game[] = d.games;
        const next: Record<string, TicketGameLogoInfo> = {};

        for (const item of nonPropGameItems) {
          const match = findMatchingDashboardGame(games, item);
          if (!match) continue;
          next[item.key] = {
            awayName: match.awayTeam?.name,
            homeName: match.homeTeam?.name,
            awayLogo: match.awayTeam?.logo || undefined,
            homeLogo: match.homeTeam?.logo || undefined,
          };
        }

        setGameLogos(next);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonPropGameKeysSig]);

  // Poll /api/dashboard every 30s for live scores on started pending game picks (0 Firestore reads)
  useEffect(() => {
    if (!liveGameKeysSig || liveGameItems.length === 0) {
      setLiveScores({});
      return;
    }

    let active = true;
    const loadScores = () => {
      if (!active || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) return;
      fetch('/api/dashboard', { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (!active || !Array.isArray(d?.games)) return;
          const games: Game[] = d.games;
          const next: Record<string, TicketLiveGameScore> = {};

          for (const item of liveGameItems) {
            const match = findMatchingDashboardGame(games, item);
            if (!match || !match.liveScore) continue;
            const isLive = match.statusState === 'in';
            const isFinal = match.statusState === 'post' || Boolean(match.completed);
            if (!isLive && !isFinal) continue;

            next[item.key] = {
              awayName: match.awayTeam.name,
              homeName: match.homeTeam.name,
              awayLogo: match.awayTeam.logo || undefined,
              homeLogo: match.homeTeam.logo || undefined,
              awayLabel: getShortScoreTeamLabel(match.awayTeam.name),
              homeLabel: getShortScoreTeamLabel(match.homeTeam.name),
              awayScore: match.liveScore.away,
              homeScore: match.liveScore.home,
              statusDetail: match.statusDetail || (isLive ? 'Live' : 'Final'),
              isLive,
              isFinal,
            };
          }

          setLiveScores(next);
        })
        .catch(() => {});
    };

    loadScores();
    const timer = setInterval(loadScores, 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveGameKeysSig]);

  // Poll live ESPN stat progress every 30s for started pending player props (0 Firestore reads)
  useEffect(() => {
    if (!livePropKeysSig || livePropItems.length === 0) {
      setLiveProgress({});
      return;
    }
    let active = true;
    const loadProgress = () => {
      fetch('/api/user/live-prop-progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: livePropItems }),
      })
        .then(r => r.json())
        .then(d => {
          if (active && d?.success && d.progress) {
            setLiveProgress(d.progress);
          }
        })
        .catch(() => {});
    };

    loadProgress();
    const timer = setInterval(loadProgress, 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [livePropKeysSig]);

  // Fetch team colors, jersey numbers, and logos for ALL player prop legs (including unstarted & settled)
  const jerseyLookupPayload = useMemo(() => {
    const gamesMap = new Map<string, { id?: string; sport: string; homeTeam: string; awayTeam: string }>();
    const playersMap = new Map<string, { sport: string; playerName: string; athleteId?: string; matchup?: string }>();

    const normalizePropSport = (raw?: string): string => {
      const s = (raw || '').toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      if (s === 'NBA' || s === 'BASKETBALL_NBA') return 'NBA';
      if (s === 'NFL' || s === 'AMERICANFOOTBALL_NFL') return 'NFL';
      if (s === 'EPL' || s === 'SOCCER_EPL') return 'EPL';
      return '';
    };

    const extractName = (playerName?: string, pick?: string, market?: string, playerId?: string): string => {
      if (playerName && playerName.trim()) return playerName.trim();
      if (playerId && !/^\d+$/.test(playerId)) return playerId.replace(/_/g, ' ').trim();
      const raw = (pick || '').trim();
      const beforeDash = raw.split(' - ')[0] || raw;
      let cleaned = beforeDash.replace(/\s+(over|under|\d+\+?|anytime).*$/i, '').trim();
      if (market && market.trim()) {
        const escaped = market.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        cleaned = cleaned.replace(new RegExp(`\\s+${escaped}$`, 'i'), '').trim() || cleaned;
      }
      // Fallback strip for known prop market suffixes when market field is absent
      cleaned = cleaned
        .replace(
          /\s+(points|rebounds|assists|3-pointers|threes|three pointers made|steals|blocks|turnovers|pts\s*\+\s*reb\s*\+\s*ast|pra|passing yards|rushing yards|receiving yards|receptions|passing tds|touchdowns|goalscorer|anytime goal scorer|shots on target|total shots|shots)$/i,
          ''
        )
        .trim();
      return cleaned;
    };

    const addLeg = (
      sportRaw: string | undefined,
      leg: { playerId?: string; playerName?: string; pick?: string; market?: string; matchup?: string; gameId?: string; betType?: string }
    ) => {
      if (leg.betType !== 'player_prop') return;
      const sport = normalizePropSport(sportRaw);
      if (!sport) return;
      const name = extractName(leg.playerName, leg.pick, leg.market, leg.playerId);
      const norm = normalizePlayerName(name);
      if (!norm && !leg.playerId) return;
      const pKey = `${sport}:${norm || leg.playerId}`;
      const existing = playersMap.get(pKey);
      if (!existing) {
        playersMap.set(pKey, {
          sport,
          playerName: name,
          athleteId: leg.playerId,
          matchup: leg.matchup,
        });
      } else if (!existing.athleteId && leg.playerId) {
        existing.athleteId = leg.playerId;
      }
      if (leg.matchup) {
        const parts = leg.matchup.split(/\s+@\s+|\s+vs\.?\s+/i);
        if (parts.length === 2) {
          const gKey = `${sport}:${parts[0].trim()}@${parts[1].trim()}`;
          if (!gamesMap.has(gKey)) {
            gamesMap.set(gKey, {
              id: leg.gameId,
              sport,
              awayTeam: parts[0].trim(),
              homeTeam: parts[1].trim(),
            });
          }
        }
      }
    };

    for (const bet of modeBets) {
      if (bet.betType === 'parlay' && Array.isArray(bet.legs)) {
        for (const leg of bet.legs) {
          addLeg(leg.sport || bet.sport, leg);
        }
      } else {
        addLeg(bet.sport, bet);
      }
    }

    return {
      games: Array.from(gamesMap.values()),
      players: Array.from(playersMap.values()),
      sig: Array.from(playersMap.keys()).sort().join('|'),
    };
  }, [modeBets]);

  useEffect(() => {
    if (!jerseyLookupPayload.sig || jerseyLookupPayload.players.length === 0) return;
    let active = true;
    fetch('/api/parlay-trends', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        games: jerseyLookupPayload.games,
        players: jerseyLookupPayload.players,
        rostersOnly: true,
      }),
    })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (active && d?.rosters && typeof d.rosters === 'object') {
          setPlayerJerseys(prev => ({ ...prev, ...d.rosters }));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jerseyLookupPayload.sig]);

  const dayBets = useMemo(() => {
    if (!selectedDate) return [];

    // Always group bets strictly under the day they were placed (never duplicate across game days)
    const betsToShow = modeBets.filter(bet => {
      if (!bet.placedAt) return false;
      const placedDate = new Date(bet.placedAt);
      return !isNaN(placedDate.getTime()) && isSameDay(placedDate, selectedDate);
    });

    betsToShow.sort((a, b) => {
      return new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime();
    });

    return betsToShow;
  }, [modeBets, selectedDate]);

  const { activeBets, closedBets } = useMemo(() => {
    const active: UserBet[] = [];
    const closed: UserBet[] = [];

    const isBetClosed = (bet: UserBet): boolean => {
      if (bet.status !== 'pending') return true;

      if (bet.betType === 'parlay' && Array.isArray(bet.legs)) {
        return bet.legs.some((leg, idx) => {
          const st = leg.legStatus || leg.status || 'pending';
          if (st === 'lost') return true;
          if (st !== 'pending') return false;
          const key = `${bet.id}:${idx}`;
          const prog = leg.betType === 'player_prop' ? liveProgress[key] : undefined;
          if (prog && !prog.dnp && (prog.busted || (prog.isFinal && !prog.hit))) return true;
          const score = leg.betType !== 'player_prop' ? liveScores[key] : undefined;
          if (score && isGamePickLiveLost(leg, score)) return true;
          return false;
        });
      }

      const key = `${bet.id}:0`;
      const prog = bet.betType === 'player_prop' ? liveProgress[key] : undefined;
      if (prog && !prog.dnp && (prog.busted || (prog.isFinal && !prog.hit))) return true;
      const score = bet.betType !== 'player_prop' ? liveScores[key] : undefined;
      if (score) {
        const syntheticLeg: ParlayLeg = {
          gameId: bet.gameId,
          matchup: bet.matchup || '',
          commenceTime: bet.commenceTime || '',
          pick: bet.pick,
          betType: bet.betType as ParlayLeg['betType'],
          odds: bet.odds,
          status: bet.status,
          sport: bet.sport,
          line: bet.line,
        };
        if (isGamePickLiveLost(syntheticLeg, score)) return true;
      }

      return false;
    };

    for (const bet of dayBets) {
      if (isBetClosed(bet)) closed.push(bet);
      else active.push(bet);
    }

    return { activeBets: active, closedBets: closed };
  }, [dayBets, liveProgress, liveScores]);

  // Detect any pending bet/parlay where EVERY leg has already hit live (or settled as won/push)
  // and immediately trigger server-side settlement + payout (once per signature).
  const earlySettleSig = useMemo(() => {
    if (!bets || bets.length === 0) return '';
    const isLiveTotalOverHit = (
      betType: string,
      pick: string,
      line: number | undefined,
      score: TicketLiveGameScore | undefined
    ): boolean => {
      if (!score) return false;
      const isTotal = betType === 'total' || /^\s*(over|under)\s+\d/i.test(pick || '');
      if (!isTotal) return false;
      const lower = (pick || '').toLowerCase();
      if (!lower.includes('over') && !/^o\s*\d/i.test((pick || '').trim())) return false;
      const match = (pick || '').match(/(\d+(?:\.\d+)?)/);
      const target =
        typeof line === 'number' && Number.isFinite(line)
          ? line
          : match
            ? parseFloat(match[1])
            : NaN;
      return Number.isFinite(target) && score.awayScore + score.homeScore > target;
    };

    const hits: string[] = [];
    for (const bet of bets) {
      if (bet.status !== 'pending') continue;
      if (bet.betType === 'parlay' && Array.isArray(bet.legs) && bet.legs.length > 0) {
        let hasLiveHit = false;
        const allWonOrPush = bet.legs.every((leg, idx) => {
          const st = leg.legStatus || leg.status || 'pending';
          if (st === 'won' || st === 'push' || st === 'void') return true;
          if (st === 'lost') return false;
          const key = `${bet.id}:${idx}`;
          const prog = leg.betType === 'player_prop' ? liveProgress[key] : undefined;
          if (prog && prog.dnp) {
            hasLiveHit = true;
            return true;
          }
          if (prog && prog.hit && !prog.isUnder) {
            hasLiveHit = true;
            return true;
          }
          if (leg.betType !== 'player_prop' && isLiveTotalOverHit(leg.betType, leg.pick, leg.line, liveScores[key])) {
            hasLiveHit = true;
            return true;
          }
          return false;
        });
        if (allWonOrPush && hasLiveHit) hits.push(bet.id);
      } else {
        const key = `${bet.id}:0`;
        const prog = bet.betType === 'player_prop' ? liveProgress[key] : undefined;
        const propHit = Boolean(prog && ((prog.hit && !prog.isUnder) || prog.dnp));
        const totalHit =
          bet.betType !== 'player_prop' &&
          isLiveTotalOverHit(bet.betType, bet.pick, bet.line, liveScores[key]);
        if (propHit || totalHit) hits.push(bet.id);
      }
    }
    return hits.sort().join('|');
  }, [bets, liveProgress, liveScores]);

  useEffect(() => {
    if (!user || !earlySettleSig || isCheckingResults) return;
    if (earlyGradeSigRef.current === earlySettleSig) return;
    earlyGradeSigRef.current = earlySettleSig;
    handleCheckResults(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, earlySettleSig, isCheckingResults]);

  const isPastDay = selectedDate
    ? isBefore(startOfDay(selectedDate), startOfDay(new Date(nowMs)))
    : false;
  const showStatusTabs = !isPastDay && activeBets.length > 0;
  const filteredBets = showStatusTabs
    ? activeTab === 'active'
      ? activeBets
      : closedBets
    : dayBets;

  const dailyNet = useMemo(() => {
    if (!selectedDate) return 0;
    const betsForDate = modeBets.filter(bet => isSameDay(new Date(bet.placedAt), selectedDate));
    
    return betsForDate.reduce((acc, bet) => {
      if (bet.status === 'won') {
        return acc + (bet.potentialWinnings - bet.stake);
      }
      if (bet.status === 'lost') {
        return acc - bet.stake;
      }
      return acc;
    }, 0);
  }, [modeBets, selectedDate]);


  if (isUserLoading || !user) {
    return (
        <div className="flex flex-col items-center justify-center gap-4 text-center h-64">
            <Loader className="h-12 w-12 animate-spin text-primary" />
            <h2 className="text-xl font-semibold text-foreground">
                Loading...
            </h2>
            <p className="text-muted-foreground">
                Authenticating and fetching your picks.
            </p>
        </div>
    );
  }
  
  if (loading || !selectedDate) {
    return (
      <div className="px-0 py-1 sm:p-4 md:p-8">
        <header className="mb-6">
          <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Ticket className="h-8 w-8 text-primary"/> My Picks
          </h1>
        </header>
        <div className="flex items-center justify-center gap-4 mb-8">
            <Skeleton className="h-10 w-10" />
            <div className="w-48 text-center">
              <Skeleton className="h-8 w-3/4 mx-auto" />
              <Skeleton className="h-4 w-1/2 mx-auto mt-2" />
            </div>
            <Skeleton className="h-10 w-10" />
        </div>
        <div className="space-y-4">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="px-2.5 py-2 sm:p-4 md:p-8">
      <header className="mb-4 sm:mb-6 flex items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground flex items-center gap-2">
          <Ticket className="h-6 w-6 sm:h-8 sm:w-8 text-primary" /> My Picks
        </h1>
        <div className="flex items-center gap-2 flex-wrap">
          {hasMaturePendingBet && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isCheckingResults}
              onClick={() => handleCheckResults(false)}
              className="h-8 gap-1.5 text-xs"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', isCheckingResults && 'animate-spin')} />
              {isCheckingResults ? 'Checking...' : 'Check Results'}
            </Button>
          )}
        </div>
      </header>

       <div className="flex items-center justify-center gap-4 mb-8">
        <Button variant="outline" size="icon" onClick={() => setSelectedDate(subDays(selectedDate, 1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div className="text-center w-48">
            <h2 className="text-xl font-semibold">
              {format(selectedDate, 'MMM d, yyyy')}
            </h2>
            <p className={cn(
                "font-semibold text-sm tabular-nums",
                dailyNet > 0 ? "text-green-500" : dailyNet < 0 ? "text-destructive" : "text-muted-foreground"
            )}>
                {dailyNet > 0 ? '+' : ''}
                {isRealMoneyMode
                  ? `${dailyNet < 0 ? '-' : ''}$${Math.abs(dailyNet).toFixed(2)}`
                  : `${dailyNet.toFixed(2)} Coins`}
            </p>
        </div>
        <Button
          variant="outline"
          size="icon"
          disabled={isAtOrAfterToday}
          onClick={() => {
            if (!isAtOrAfterToday) {
              setSelectedDate(addDays(selectedDate, 1));
            }
          }}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      {showStatusTabs && (
        <div className="flex items-center justify-center mb-5">
          <div
            className="inline-flex items-center rounded-xl bg-zinc-900/80 border border-white/[0.08] p-1 gap-1"
            role="tablist"
            aria-label="Filter picks by status"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'active'}
              onClick={() => setActiveTab('active')}
              className={cn(
                'px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors tabular-nums',
                activeTab === 'active'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              )}
            >
              Active ({activeBets.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'closed'}
              onClick={() => setActiveTab('closed')}
              className={cn(
                'px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors tabular-nums',
                activeTab === 'closed'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              )}
            >
              Closed ({closedBets.length})
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
        {filteredBets.length === 0 ? (
            <Card className="col-span-full bg-zinc-900/70 border-white/[0.08] rounded-2xl">
                <CardContent className="p-6 text-center text-sm text-zinc-400">
                    {!showStatusTabs
                      ? isRealMoneyMode
                        ? 'No live picks for this date.'
                        : 'No simulation picks for this date.'
                      : activeTab === 'active'
                        ? isRealMoneyMode
                          ? 'No active live picks for this date.'
                          : 'No active simulation picks for this date.'
                        : isRealMoneyMode
                          ? 'No closed live picks for this date.'
                          : 'No closed simulation picks for this date.'}
                </CardContent>
            </Card>
        ) : (
            filteredBets.map(bet => (
                <BetTicket
                  key={bet.id}
                  bet={bet}
                  isRealMoneyMode={isRealMoneyMode}
                  canDelete={!isRealMoneyMode && canDeleteSimBet(bet, nowMs)}
                  isDeleting={deletingBetId === bet.id}
                  liveProgress={liveProgress}
                  liveScores={liveScores}
                  playerJerseys={playerJerseys}
                  teamLogoIndex={teamLogoIndex}
                  gameLogos={gameLogos}
                  onDelete={handleDeleteBet}
                />
            ))
        )}
      </div>
    </div>
  );
}
