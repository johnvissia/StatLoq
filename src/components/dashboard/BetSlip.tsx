'use client';

import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useBetSlip } from '@/context/BetSlipContext';
import { useAppMode } from '@/context/AppModeContext';
import { useOddsFormat } from '@/context/OddsFormatContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { X, Ticket, BookOpen, TrendingUp, ChevronRight, ChevronLeft, ChevronUp, ChevronDown } from 'lucide-react';
import { calculateParlay } from '@/lib/parlay';
import { americanToDecimal } from '@/context/OddsFormatContext';
import { useToast } from '@/hooks/use-toast';
import { useFirestore, useUser, useDoc, useMemoFirebase } from '@/firebase';
import { doc } from 'firebase/firestore';
import type { UserProfile } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';

export function BetSlip() {
  const { picks, removePick, clearPicks, updatePickOdds } = useBetSlip();
  const { isRealMoneyMode } = useAppMode();
  const { formatOdds } = useOddsFormat();
  const isMobile = useIsMobile();
  const [stake, setStake] = useState('');
  const [sportsbook, setSportsbook] = useState('');
  const [profitBoost, setProfitBoost] = useState('');
  const [isPlacing, setIsPlacing] = useState(false);
  const { toast } = useToast();

  // Clear profit boost if user switches back to Simulation mode
  useEffect(() => {
    if (!isRealMoneyMode && profitBoost) {
      setProfitBoost('');
    }
  }, [isRealMoneyMode, profitBoost]);
  const firestore = useFirestore();
  const { user } = useUser();

  const userProfileRef = useMemoFirebase(
    () => (user && firestore ? doc(firestore, 'users', user.uid) : null),
    [user, firestore]
  );
  const { data: userProfile } = useDoc<UserProfile>(userProfileRef);

  const slipRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isMobileExpanded, setIsMobileExpanded] = useState(false);
  const [dockSide, setDockSide] = useState<'left' | 'right'>('right');
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const positionRef = useRef({ x: 0, y: 0 });
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [slipSize, setSlipSize] = useState<{ width: number; height: number | null }>({
    width: 348,
    height: null,
  });
  const resizeStateRef = useRef<{
    corner: 'nw' | 'ne' | 'sw' | 'se';
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
    startWidth: number;
    startHeight: number;
  } | null>(null);

  const hasPositionedRef = useRef(false);

  const updatePosition = useCallback((next: { x: number; y: number }) => {
    positionRef.current = next;
    setPosition(next);
  }, []);

  // Position the slip at the bottom-right corner whenever it first opens from empty (desktop only).
  useEffect(() => {
    if (picks.length === 0) {
      hasPositionedRef.current = false;
      setIsMinimized(false);
      setIsMobileExpanded(false);
      return;
    }

    if (!isMobile && !isMinimized && slipRef.current && !hasPositionedRef.current) {
      const { innerWidth, innerHeight } = window;
      const { offsetWidth, offsetHeight } = slipRef.current;
      updatePosition({
        x: Math.max(16, innerWidth - offsetWidth - 20),
        y: Math.max(16, innerHeight - offsetHeight - 20),
      });
      setDockSide('right');
      hasPositionedRef.current = true;
    }
  }, [picks.length, isMinimized, isMobile, updatePosition]);

  const handleMinimize = (side?: 'left' | 'right') => {
    const resolvedSide =
      side ??
      (typeof window !== 'undefined' && slipRef.current
        ? position.x + slipRef.current.offsetWidth / 2 < window.innerWidth / 2
          ? 'left'
          : 'right'
        : dockSide);
    setDockSide(resolvedSide);
    setIsMinimized(true);
  };

  const handleRestore = () => {
    setIsMinimized(false);
    if (typeof window !== 'undefined') {
      const width = slipSize.width || 348;
      const margin = 20;
      const nextX = dockSide === 'left' ? margin : Math.max(margin, window.innerWidth - width - margin);
      const nextY = Math.max(margin, Math.min(positionRef.current.y, window.innerHeight - 420));
      updatePosition({ x: nextX, y: nextY });
      hasPositionedRef.current = true;
    }
  };

  const handleResizeStart = (
    e: React.MouseEvent<HTMLDivElement>,
    corner: 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (!slipRef.current) return;
    const rect = slipRef.current.getBoundingClientRect();
    resizeStateRef.current = {
      corner,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: positionRef.current.x,
      startTop: positionRef.current.y,
      startWidth: rect.width,
      startHeight: rect.height,
    };
    setIsResizing(true);
    document.body.style.userSelect = 'none';
  };

  const handleResizeMove = useCallback(
    (e: MouseEvent) => {
      const rs = resizeStateRef.current;
      if (!rs) return;
      const dx = e.clientX - rs.startX;
      const dy = e.clientY - rs.startY;
      const minW = 320;
      const maxW = Math.min(640, window.innerWidth - 32);
      const minH = 260;
      const maxH = window.innerHeight - 32;

      let nextW = rs.startWidth;
      let nextH = rs.startHeight;
      let nextLeft = rs.startLeft;
      let nextTop = rs.startTop;

      if (rs.corner === 'ne' || rs.corner === 'se') {
        nextW = Math.max(minW, Math.min(maxW, rs.startWidth + dx));
      } else {
        const rightEdge = rs.startLeft + rs.startWidth;
        nextW = Math.max(minW, Math.min(maxW, rs.startWidth - dx));
        nextLeft = Math.max(16, rightEdge - nextW);
        nextW = rightEdge - nextLeft;
      }

      if (rs.corner === 'sw' || rs.corner === 'se') {
        nextH = Math.max(minH, Math.min(maxH, rs.startHeight + dy));
      } else {
        const bottomEdge = rs.startTop + rs.startHeight;
        nextH = Math.max(minH, Math.min(maxH, rs.startHeight - dy));
        nextTop = Math.max(16, bottomEdge - nextH);
        nextH = bottomEdge - nextTop;
      }

      // Keep inside right/bottom edges
      if (nextLeft + nextW > window.innerWidth - 16) {
        nextW = Math.max(minW, window.innerWidth - 16 - nextLeft);
      }
      if (nextTop + nextH > window.innerHeight - 16) {
        nextH = Math.max(minH, window.innerHeight - 16 - nextTop);
      }

      setSlipSize({ width: Math.round(nextW), height: Math.round(nextH) });
      updatePosition({ x: Math.round(nextLeft), y: Math.round(nextTop) });
    },
    [updatePosition]
  );

  const handleResizeEnd = useCallback(() => {
    setIsResizing(false);
    resizeStateRef.current = null;
    document.body.style.userSelect = '';
  }, []);

  useEffect(() => {
    if (isResizing) {
      window.addEventListener('mousemove', handleResizeMove);
      window.addEventListener('mouseup', handleResizeEnd, { once: true });
    }
    return () => {
      window.removeEventListener('mousemove', handleResizeMove);
      window.removeEventListener('mouseup', handleResizeEnd);
    };
  }, [isResizing, handleResizeMove, handleResizeEnd]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isMobile) return;
    // Only allow dragging from the header, not on buttons inside it
    if ((e.target as HTMLElement).closest('button')) {
      return;
    }

    if (slipRef.current) {
      setIsDragging(true);
      setDragStart({
        x: e.clientX - position.x,
        y: e.clientY - position.y,
      });
      document.body.style.userSelect = 'none';
      e.preventDefault();
    }
  };

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (isDragging && slipRef.current) {
      let newX = e.clientX - dragStart.x;
      let newY = e.clientY - dragStart.y;

      const { innerWidth, innerHeight } = window;
      const { offsetWidth, offsetHeight } = slipRef.current;

      // Allow pushing partway past the left/right screen edge to tuck/minimize the slip away
      const edgePull = Math.round(offsetWidth * 0.45);
      newX = Math.max(-edgePull, Math.min(newX, innerWidth - offsetWidth + edgePull));
      newY = Math.max(0, Math.min(newY, innerHeight - offsetHeight));

      updatePosition({ x: newX, y: newY });
    }
  }, [isDragging, dragStart, updatePosition]);


  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
    document.body.style.userSelect = '';
    if (slipRef.current) {
      const { innerWidth, innerHeight } = window;
      const { offsetWidth, offsetHeight } = slipRef.current;
      const margin = 20;
      const cur = positionRef.current;

      // Tuck into the screen edge if user pushed the slip past either side boundary
      if (cur.x <= -24) {
        setDockSide('left');
        updatePosition({ x: cur.x, y: Math.max(72, Math.min(cur.y, innerHeight - 140)) });
        setIsMinimized(true);
        return;
      }
      if (cur.x >= innerWidth - offsetWidth + 24) {
        setDockSide('right');
        updatePosition({ x: cur.x, y: Math.max(72, Math.min(cur.y, innerHeight - 140)) });
        setIsMinimized(true);
        return;
      }

      const corners = [
        { x: margin, y: margin, side: 'left' as const }, // Top-left
        { x: innerWidth - offsetWidth - margin, y: margin, side: 'right' as const }, // Top-right
        { x: margin, y: innerHeight - offsetHeight - margin, side: 'left' as const }, // Bottom-left
        { x: innerWidth - offsetWidth - margin, y: innerHeight - offsetHeight - margin, side: 'right' as const } // Bottom-right
      ];

      let closestCorner = corners[0];
      let minDistance = Infinity;

      corners.forEach(corner => {
        const distance = Math.sqrt(Math.pow(cur.x - corner.x, 2) + Math.pow(cur.y - corner.y, 2));
        if (distance < minDistance) {
          minDistance = distance;
          closestCorner = corner;
        }
      });

      setDockSide(closestCorner.side);
      updatePosition({ x: closestCorner.x, y: closestCorner.y });
    }
  }, [updatePosition]);

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp, { once: true });
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.userSelect = '';
    };
  }, [isDragging, handleMouseMove, handleMouseUp]);


  const activeBoostPercent = useMemo(() => {
    if (!isRealMoneyMode || !profitBoost) return 0;
    const parsed = parseFloat(profitBoost);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.min(parsed, 500);
  }, [isRealMoneyMode, profitBoost]);

  const { potentialPayout, combinedOdds, boostedOdds, boostedPayout } = useMemo(() => {
    if (picks.length === 0) {
      return { potentialPayout: 0, combinedOdds: 0, boostedOdds: 0, boostedPayout: 0 };
    }

    const baseDecimal = picks.reduce((acc, p) => acc * americanToDecimal(p.odds), 1);
    const toAmerican = (dec: number) =>
      dec <= 1.0001 ? 0 : dec >= 2 ? Math.round((dec - 1) * 100) : Math.round(-100 / (dec - 1));

    const baseAmerican = picks.length === 1 ? picks[0].odds : toAmerican(baseDecimal);
    const boostMult = 1 + activeBoostPercent / 100;
    const boostedDec = 1 + (baseDecimal - 1) * boostMult;
    const boostedAmerican = activeBoostPercent > 0 ? toAmerican(boostedDec) : baseAmerican;

    const stakeNum = parseFloat(stake || '0');
    if (!Number.isFinite(stakeNum) || stakeNum <= 0) {
      return {
        potentialPayout: 0,
        combinedOdds: baseAmerican,
        boostedOdds: boostedAmerican,
        boostedPayout: 0,
      };
    }

    const basePayout =
      picks.length === 1
        ? stakeNum * baseDecimal
        : calculateParlay(stakeNum, picks.map(p => p.odds)).potentialPayout;
    const baseProfit = basePayout - stakeNum;
    const finalPayout = activeBoostPercent > 0 ? stakeNum + baseProfit * boostMult : basePayout;

    return {
      potentialPayout: basePayout,
      combinedOdds: baseAmerican,
      boostedOdds: boostedAmerican,
      boostedPayout: finalPayout,
    };
  }, [picks, stake, activeBoostPercent]);

  const handlePlaceBet = async () => {
    if (isPlacing) return;
    if (!user || !stake) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'You must be logged in and enter a stake to place a bet.',
      });
      return;
    }

    const stakeNum = parseFloat(stake);
    if (!Number.isFinite(stakeNum) || stakeNum <= 0) {
      toast({
        variant: 'destructive',
        title: 'Invalid Stake',
        description: 'Please enter a wager amount greater than zero.',
      });
      return;
    }

    if (!isRealMoneyMode) {
      const currentBalance = userProfile?.balance ?? 0;
      if (stakeNum > currentBalance) {
        toast({
          variant: 'destructive',
          title: 'Insufficient Balance',
          description: `You only have ${currentBalance.toLocaleString(undefined, { maximumFractionDigits: 0 })} coins. Enter a smaller stake or collect daily coins in the Store.`,
        });
        return;
      }
    }

    if (picks.some(p =>
      (p.betType === 'player_prop' && !p.game.id) ||
      (p.betType !== 'player_prop' && !p.game.oddsApiId)
    )) {
      toast({
        variant: 'destructive',
        title: 'Bet Incomplete',
        description: 'One or more selections on your slip are missing a required game ID for grading. Try syncing game data.',
      });
      return;
    }

    setIsPlacing(true);
    try {
      const idToken = await user.getIdToken();
      const payload = {
        stake: stakeNum,
        isRealMoney: isRealMoneyMode,
        ...(isRealMoneyMode && sportsbook ? { sportsbook } : {}),
        ...(isRealMoneyMode && activeBoostPercent > 0 ? { profitBoostPercent: activeBoostPercent } : {}),
        picks: picks.map(p => ({
          gameId: p.betType === 'player_prop' ? p.game.id : (p.game.oddsApiId || p.game.id),
          sport: p.game.sport,
          betType: p.betType,
          pick: p.pick,
          matchup:
            p.game.homeTeam && p.game.awayTeam
              ? `${p.game.awayTeam.name} @ ${p.game.homeTeam.name}`
              : p.pick,
          commenceTime: p.game.startTime,
          odds: p.odds,
          homeTeamName: p.game.homeTeam?.name || '',
          awayTeamName: p.game.awayTeam?.name || '',
          homeConference: p.game.homeTeam?.conference || '',
          awayConference: p.game.awayTeam?.conference || '',
          ...(p.betType === 'player_prop'
            ? {
                playerId: p.playerId,
                market: p.market,
                line: p.line,
              }
            : {}),
        })),
      };

      const res = await fetch('/api/bets/place', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not place bet.');
      }

      toast({
        title: 'Bet Placed!',
        description: isRealMoneyMode
          ? `Logged $${stakeNum.toFixed(2)} live bet${sportsbook ? ` on ${sportsbook}` : ''}${activeBoostPercent > 0 ? ` (+${activeBoostPercent}% boost)` : ''}.`
          : `You wagered ${stakeNum.toFixed(2)} coins. Good luck!`,
      });
      setStake('');
      setSportsbook('');
      setProfitBoost('');
      clearPicks();
    } catch (error: any) {
      console.error('Failed to place bet:', error);
      toast({
        title: 'Bet Failed',
        description: error.message || 'Could not place bet. You may not have enough coins.',
        variant: 'destructive',
      });
    } finally {
      setIsPlacing(false);
    }
  };


  if (picks.length === 0) {
    return null; // Don't show the bet slip if it's empty
  }

  // On mobile, keep the slip collapsed into a compact bottom bar until the user taps it.
  if (isMobile && !isMobileExpanded) {
    return (
      <button
        type="button"
        onClick={() => setIsMobileExpanded(true)}
        aria-expanded={false}
        aria-label={`Open bet slip (${picks.length} ${picks.length === 1 ? 'pick' : 'picks'})`}
        className={cn(
          'md:hidden fixed z-[46] left-3 right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] h-12 px-4 rounded-xl border shadow-xl backdrop-blur-md flex items-center justify-between transition-colors active:scale-[0.99]',
          isRealMoneyMode
            ? 'bg-slate-950/95 border-emerald-500/40 text-white'
            : 'bg-slate-950/95 border-slate-700/80 text-white'
        )}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Ticket
            className={cn(
              'h-4 w-4 shrink-0',
              isRealMoneyMode ? 'text-emerald-400' : 'text-[#01BDC6]'
            )}
          />
          <span className="text-sm font-bold tracking-tight">Bet Slip</span>
          <span
            className={cn(
              'min-w-[22px] h-[22px] px-1.5 rounded-full text-xs font-bold font-mono tabular-nums flex items-center justify-center',
              isRealMoneyMode
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-[#01BDC6] text-slate-950'
            )}
          >
            {picks.length}
          </span>
        </div>
        <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
      </button>
    );
  }

  if (!isMobile && isMinimized) {
    const tabTop =
      typeof window !== 'undefined'
        ? Math.max(72, Math.min(position.y, window.innerHeight - 140))
        : 240;

    return (
      <button
        type="button"
        onClick={handleRestore}
        aria-label={`Open bet slip (${picks.length} ${picks.length === 1 ? 'pick' : 'picks'})`}
        title="Open Bet Slip"
        style={{ top: `${tabTop}px` }}
        className={cn(
          'fixed z-[90] flex flex-col items-center gap-1.5 px-2 py-3 shadow-xl border backdrop-blur-md transition-all duration-200 hover:px-2.5',
          dockSide === 'right'
            ? 'right-0 rounded-l-xl border-r-0'
            : 'left-0 rounded-r-xl border-l-0',
          isRealMoneyMode
            ? 'bg-slate-950/95 border-emerald-500/40 text-emerald-400 hover:bg-slate-900'
            : 'bg-slate-950/95 border-slate-700/80 text-white hover:bg-slate-900'
        )}
      >
        {dockSide === 'right' ? (
          <ChevronLeft className="h-3.5 w-3.5 text-slate-400" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
        )}
        <Ticket className="h-4 w-4" />
        <span
          className={cn(
            'min-w-[20px] h-5 px-1 rounded-full text-[11px] font-bold font-mono tabular-nums flex items-center justify-center',
            isRealMoneyMode
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'bg-white/10 text-white'
          )}
        >
          {picks.length}
        </span>
      </button>
    );
  }

  return (
    <>
      {isMobile && isMobileExpanded && (
        <div
          className="md:hidden fixed inset-0 z-[89] bg-black/50 backdrop-blur-[1px]"
          onClick={() => setIsMobileExpanded(false)}
          aria-hidden="true"
        />
      )}
      <Card
        ref={slipRef}
        className={cn(
          "fixed z-[90] flex flex-col max-md:!w-auto max-md:!h-auto max-md:!left-3 max-md:!right-3 max-md:!top-auto max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-md:max-h-[72dvh] max-md:overflow-y-auto",
          isDragging || isResizing ? 'shadow-2xl' : 'shadow-lg',
          isDragging && 'cursor-grabbing'
        )}
      style={{
        top: `${position.y}px`,
        left: `${position.x}px`,
        width: `${slipSize.width}px`,
        height: slipSize.height ? `${slipSize.height}px` : undefined,
        maxHeight: 'calc(100vh - 32px)',
        transition:
          isDragging || isResizing
            ? 'none'
            : 'top 0.3s ease-out, left 0.3s ease-out, opacity 0.2s ease-out',
        opacity:
          isDragging &&
          typeof window !== 'undefined' &&
          slipRef.current &&
          (position.x <= -24 || position.x >= window.innerWidth - slipRef.current.offsetWidth + 24)
            ? 0.65
            : 1,
      }}
    >
      {/* Corner Resize Handles (Desktop md+) */}
      <div
        onMouseDown={e => handleResizeStart(e, 'nw')}
        title="Drag corner to resize"
        className="hidden md:flex items-start justify-start absolute -top-0.5 -left-0.5 w-4 h-4 cursor-nwse-resize z-20 group"
      >
        <span className="mt-1 ml-1 w-2 h-2 border-t-2 border-l-2 border-slate-500/70 group-hover:border-[#01BDC6] rounded-tl-[2px] transition-colors" />
      </div>
      <div
        onMouseDown={e => handleResizeStart(e, 'ne')}
        title="Drag corner to resize"
        className="hidden md:flex items-start justify-end absolute -top-0.5 -right-0.5 w-4 h-4 cursor-nesw-resize z-20 group"
      >
        <span className="mt-1 mr-1 w-2 h-2 border-t-2 border-r-2 border-transparent group-hover:border-[#01BDC6] rounded-tr-[2px] transition-colors" />
      </div>
      <div
        onMouseDown={e => handleResizeStart(e, 'sw')}
        title="Drag corner to resize"
        className="hidden md:flex items-end justify-start absolute -bottom-0.5 -left-0.5 w-4 h-4 cursor-nesw-resize z-20 group"
      >
        <span className="mb-1 ml-1 w-2 h-2 border-b-2 border-l-2 border-transparent group-hover:border-[#01BDC6] rounded-bl-[2px] transition-colors" />
      </div>
      <div
        onMouseDown={e => handleResizeStart(e, 'se')}
        title="Drag corner to resize"
        className="hidden md:flex items-end justify-end absolute -bottom-0.5 -right-0.5 w-4 h-4 cursor-nwse-resize z-20 group"
      >
        <span className="mb-1 mr-1 w-2 h-2 border-b-2 border-r-2 border-slate-500/70 group-hover:border-[#01BDC6] rounded-br-[2px] transition-colors" />
      </div>

      <CardHeader
        className={cn(
          "flex flex-row items-center justify-between p-4 pb-3 shrink-0",
          isMobile ? "cursor-pointer" : "cursor-grab"
        )}
        onMouseDown={handleMouseDown}
        onClick={(e) => {
          if (isMobile && !(e.target as HTMLElement).closest('button')) {
            setIsMobileExpanded(false);
          }
        }}
      >
        <CardTitle className="text-base font-bold flex items-center gap-2">
          <Ticket className="h-4 w-4" />
          Bet Slip
          <span className="text-xs font-mono font-semibold text-muted-foreground tabular-nums">
            ({picks.length})
          </span>
        </CardTitle>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={clearPicks} className="h-7 px-2 text-xs text-slate-400 hover:text-white">
            Clear All
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            onClick={() => (isMobile ? setIsMobileExpanded(false) : handleMinimize())}
            title={isMobile ? "Collapse bet slip" : "Minimize bet slip to edge"}
            aria-label={isMobile ? "Collapse bet slip" : "Minimize bet slip to edge"}
          >
            {isMobile ? (
              <ChevronDown className="h-4 w-4" />
            ) : dockSide === 'left' ? (
              <ChevronLeft className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-4 pt-0 flex-1 min-h-0 flex flex-col">
        <div
          className={cn(
            'space-y-2.5 overflow-y-auto pr-1 min-h-0',
            slipSize.height ? 'flex-1' : 'max-h-60'
          )}
        >
          {picks.map(pick => (
            <div
              key={pick.id}
              className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-white leading-snug break-words">
                    {pick.pick}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400 truncate">
                    {pick.game.awayTeam?.name} @ {pick.game.homeTeam?.name}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                  {isRealMoneyMode ? (
                    <Input
                      type="number"
                      className="h-7 w-[72px] px-2 py-0 text-right font-bold text-xs font-mono bg-slate-900 border-slate-700/50 focus-visible:ring-1 focus-visible:ring-emerald-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      defaultValue={pick.odds}
                      onBlur={(e) => {
                        const val = parseInt(e.target.value);
                        if (!isNaN(val) && val !== 0) {
                          updatePickOdds(pick.id, val);
                        } else {
                          e.target.value = pick.odds.toString();
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const val = parseInt((e.target as HTMLInputElement).value);
                          if (!isNaN(val) && val !== 0) {
                            updatePickOdds(pick.id, val);
                            (e.target as HTMLInputElement).blur();
                          }
                        }
                      }}
                    />
                  ) : (
                    <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums whitespace-nowrap">
                      {formatOdds(pick.odds)}
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 text-slate-400 hover:text-white hover:bg-white/[0.08]"
                    onClick={() => removePick(pick.id)}
                    aria-label={`Remove ${pick.pick}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <Separator className="my-3.5 shrink-0" />

        <div className="space-y-3.5 shrink-0">
          {picks.length > 1 && (
            <div className="flex justify-between items-center text-sm">
              <span className="text-muted-foreground">{picks.length}-Leg Parlay</span>
              <div className="flex items-center gap-1.5 font-mono tabular-nums">
                {activeBoostPercent > 0 ? (
                  <>
                    <span className="text-xs text-slate-500 line-through">
                      {formatOdds(combinedOdds)}
                    </span>
                    <span className="font-bold text-emerald-400">
                      {formatOdds(boostedOdds)}
                    </span>
                  </>
                ) : (
                  <span className="font-bold">{formatOdds(combinedOdds)}</span>
                )}
              </div>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="stake">Wager</Label>
            <Input
              id="stake"
              type="number"
              placeholder="0.00"
              value={stake}
              onChange={(e) => setStake(e.target.value)}
            />
          </div>
          {isRealMoneyMode && (
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5 text-emerald-400" />
                Sportsbook
              </Label>
              <Select value={sportsbook} onValueChange={setSportsbook}>
                <SelectTrigger id="sportsbook" className="bg-slate-900 border-slate-700/50 focus:ring-1 focus:ring-emerald-500 text-sm">
                  <SelectValue placeholder="Select a sportsbook…" />
                </SelectTrigger>
                <SelectContent 
                  position="popper" 
                  sideOffset={4} 
                  className="bg-slate-900 border-slate-700 max-h-[200px] overflow-y-auto z-[100]"
                >
                  {[
                    'bet365',
                    'BetMGM',
                    'BetRivers',
                    'Bovada',
                    'Caesars Sportsbook',
                    'DraftKings',
                    'ESPN Bet',
                    'Fanatics Sportsbook',
                    'FanDuel',
                    'Hard Rock Bet',
                    'MyBookie',
                    'PointsBet',
                  ].map(book => (
                    <SelectItem key={book} value={book} className="text-sm cursor-pointer hover:bg-slate-800">
                      {book}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {isRealMoneyMode && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="profit-boost" className="flex items-center gap-1.5">
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
                  Profit Boost
                </Label>
                {activeBoostPercent > 0 && picks.length === 1 && (
                  <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums">
                    <span className="text-slate-500 line-through">{formatOdds(combinedOdds)}</span>
                    <span className="font-semibold text-emerald-400">{formatOdds(boostedOdds)}</span>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <div className="inline-flex items-center bg-slate-900 border border-slate-700/50 rounded-md p-0.5 flex-1">
                  {[
                    { label: 'Off', value: '' },
                    { label: '25%', value: '25' },
                    { label: '30%', value: '30' },
                    { label: '50%', value: '50' },
                  ].map(opt => {
                    const active = (opt.value === '' && !profitBoost) || profitBoost === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setProfitBoost(opt.value)}
                        className={cn(
                          'flex-1 px-1.5 py-1 rounded text-[11px] font-semibold tabular-nums transition-colors',
                          active
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <div className="relative w-16 shrink-0">
                  <Input
                    id="profit-boost"
                    type="number"
                    min="0"
                    max="500"
                    step="1"
                    placeholder="0"
                    value={profitBoost}
                    onChange={e => setProfitBoost(e.target.value)}
                    className="h-8 pl-2 pr-5 text-right text-xs font-mono tabular-nums bg-slate-900 border-slate-700/50 focus-visible:ring-1 focus-visible:ring-emerald-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-500">
                    %
                  </span>
                </div>
              </div>
            </div>
          )}
          <div className="flex justify-between items-center text-sm font-semibold">
            <span className="text-muted-foreground">To Win</span>
            <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
              {activeBoostPercent > 0 && potentialPayout > 0 && (
                <span className="text-xs font-normal text-slate-500 line-through">
                  ${potentialPayout.toFixed(2)}
                </span>
              )}
              <span className={cn('font-bold', activeBoostPercent > 0 ? 'text-emerald-400' : 'text-brand-400')}>
                {isRealMoneyMode
                  ? `$${(activeBoostPercent > 0 ? boostedPayout : potentialPayout).toFixed(2)}`
                  : `${potentialPayout.toFixed(2)} coins`}
              </span>
            </div>
          </div>
          <Button
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
            disabled={!stake || parseFloat(stake) <= 0 || !user || isPlacing}
            onClick={handlePlaceBet}
          >
            {isPlacing ? 'Placing Bet...' : 'Place Bet'}
          </Button>
        </div>
      </CardContent>
      </Card>
    </>
  );
}
