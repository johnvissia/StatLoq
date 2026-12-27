'use client';

import { useMemo, useState, useEffect } from 'react';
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
import { BetTicket, type TicketLiveProgress } from '@/components/bets/bet-ticket';
import { useToast } from '@/hooks/use-toast';

import { cn } from '@/lib/utils';
import { useRouter } from 'next/navigation';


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
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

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
    const sixtyMinMs = 60 * 60 * 1000;
    return bets.some(b => {
      if (b.status !== 'pending') return false;
      if (b.betType === 'parlay' && Array.isArray(b.legs)) {
        return b.legs.some(leg => {
          const st = leg.legStatus || leg.status || 'pending';
          if (st !== 'pending' || !leg.commenceTime) return false;
          const ms = new Date(leg.commenceTime).getTime();
          return Number.isFinite(ms) && nowMs - ms >= sixtyMinMs;
        });
      }
      if (!b.commenceTime) return false;
      const ms = new Date(b.commenceTime).getTime();
      return Number.isFinite(ms) && nowMs - ms >= sixtyMinMs;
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

  // Build request payload for any started pending player props on the visible day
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
          const st = leg.legStatus || leg.status || 'pending';
          if (st !== 'pending' || leg.betType !== 'player_prop' || !leg.commenceTime) return;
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

  const filteredBets = useMemo(() => {
    if (!selectedDate) return [];

    // Always group bets strictly under the day they were placed (never duplicate across game days)
    const betsToShow = modeBets.filter(bet => {
      if (!bet.placedAt) return false;
      const placedDate = new Date(bet.placedAt);
      return !isNaN(placedDate.getTime()) && isSameDay(placedDate, selectedDate);
    });

    // Sort pending bets to the top, then most recent placedAt first
    betsToShow.sort((a, b) => {
        const aIsPending = a.status === 'pending';
        const bIsPending = b.status === 'pending';

        if (aIsPending && !bIsPending) return -1;
        if (!aIsPending && bIsPending) return 1;

        return new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime();
    });

    return betsToShow;
  }, [modeBets, selectedDate]);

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
      <div className="p-4 md:p-8">
        <header className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Ticket className="h-8 w-8 text-primary"/> My Picks
          </h1>
          <p className="text-muted-foreground">
            Track your active and settled bets here.
          </p>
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
    <div className="p-4 md:p-8">
      <header className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <Ticket className="h-8 w-8 text-primary"/> My Picks
          </h1>
          <p className="text-muted-foreground">
            Track your active and settled bets here. Picks settle automatically after games finish.
          </p>
        </div>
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
          <span
            className={cn(
              "text-xs inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium",
              isRealMoneyMode
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                : "bg-indigo-500/10 border-indigo-500/30 text-indigo-300"
            )}
          >
            <span
              className={cn(
                "w-2 h-2 rounded-full",
                isRealMoneyMode ? "bg-emerald-400" : "bg-indigo-400"
              )}
            />
            {isRealMoneyMode ? 'Live Mode' : 'Simulation Mode'}
          </span>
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

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredBets.length === 0 ? (
            <Card className="col-span-full">
                <CardContent className="p-6 text-center text-muted-foreground">
                    {isRealMoneyMode
                      ? 'No live real-money picks logged for this date.'
                      : 'No simulation picks or slips for this date.'}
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
                  onDelete={handleDeleteBet}
                />
            ))
        )}
      </div>
    </div>
  );
}
