'use client';

import type { UserBet, ParlayLeg } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { CheckCircle2, XCircle, Clock, MinusCircle, Trash2, Loader2 } from 'lucide-react';
import { useMemo } from 'react';
import { JerseyBadge } from '@/components/props/PropRowPrimitives';

const SHORT_MARKET_MAP: Record<string, string> = {
  'passing yards': 'Pass Yds',
  pass_yds: 'Pass Yds',
  'rushing yards': 'Rush Yds',
  rush_yds: 'Rush Yds',
  'receiving yards': 'Rec Yds',
  reception_yds: 'Rec Yds',
  receptions: 'Rec',
  'passing tds': 'Pass TDs',
  pass_tds: 'Pass TDs',
  touchdowns: 'TD',
  anytime_td: 'TD',
  'anytime td': 'TD',
  goalscorer: 'Goal',
  goal_scorer_anytime: 'Goal',
  'anytime goal scorer': 'Goal',
  'shots on target': 'SOT',
  shots_on_target: 'SOT',
  'total shots': 'Shots',
  shots: 'Shots',
  points: 'Pts',
  rebounds: 'Reb',
  assists: 'Ast',
  '3-pointers': '3PT',
  threes: '3PT',
  'pts + reb + ast': 'PRA',
  points_rebounds_assists: 'PRA',
  blocks: 'Blk',
  steals: 'Stl',
  turnovers: 'TO',
};

function abbreviatePlayerName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return fullName.trim();
  const firstInitial = parts[0].replace(/[^A-Za-z]/g, '')[0];
  if (!firstInitial) return fullName.trim();
  return `${firstInitial.toUpperCase()}. ${parts.slice(1).join(' ')}`;
}

function shortenMarketLabel(rawMarket: string): string {
  const cleaned = rawMarket.toLowerCase().trim().replace(/^player_/, '').replace(/_alternate$/, '');
  return SHORT_MARKET_MAP[cleaned] || rawMarket.trim();
}

function formatCompactTicketPick(leg: ParlayLeg): string {
  if (leg.betType !== 'player_prop') return leg.pick;

  const rawPick = (leg.pick || '').trim();
  const lower = rawPick.toLowerCase();

  // Derive player name cleanly from leg metadata or pick string
  let playerName = leg.playerName || '';
  if (!playerName && leg.playerId && !/^\d+$/.test(leg.playerId)) {
    playerName = leg.playerId.replace(/_/g, ' ');
  }
  if (!playerName) {
    const beforeDash = rawPick.split(' - ')[0] || rawPick;
    const beforeOU = beforeDash.replace(/\s+(over|under)\s+.*$/i, '').trim();
    if (leg.market) {
      playerName = beforeOU
        .replace(new RegExp(`\\s+${leg.market.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), '')
        .trim();
    } else {
      playerName = beforeOU;
    }
  }

  const fullName = playerName.trim();
  const shortName = abbreviatePlayerName(fullName);
  const shortMarket = leg.market ? shortenMarketLabel(leg.market) : '';

  const pickDisplayName = (suffix: string) => {
    const fullCandidate = `${fullName}${suffix ? ` ${suffix}` : ''}`.trim();
    // Show full first + last name when it comfortably fits the ticket bar; shorten otherwise
    if (fullName && fullCandidate.length <= 24) return fullCandidate;
    return `${shortName}${suffix ? ` ${suffix}` : ''}`.trim();
  };

  // Extract line value from leg.line or pick string
  let line = typeof leg.line === 'number' && Number.isFinite(leg.line) ? leg.line : NaN;
  if (!Number.isFinite(line)) {
    const m = rawPick.match(/(\d+(?:\.\d+)?)/);
    if (m) line = parseFloat(m[1]);
  }

  // One-sided TD / Goalscorer markets
  if (lower.includes('anytime') || lower.includes('(yes)') || shortMarket === 'TD' || shortMarket === 'Goal') {
    const multiTdMatch = rawPick.match(/(\d+)\+\s*tds?/i);
    if (multiTdMatch) return pickDisplayName(`${multiTdMatch[1]}+ TDs`);
    if (shortMarket === 'Goal' || lower.includes('goal')) return pickDisplayName('Anytime Goal');
    return pickDisplayName('Anytime TD');
  }

  // Under picks
  if (lower.includes('under') && Number.isFinite(line)) {
    return pickDisplayName(`U ${line}${shortMarket ? ` ${shortMarket}` : ''}`);
  }

  // Over / milestone picks -> crisp fan-friendly "Cam Spencer 17+ Pts" / "2+ Shots"
  if (Number.isFinite(line)) {
    const threshold = Number.isInteger(line) ? line : Math.ceil(line);
    const lineDisplay = lower.includes('over') && Number.isInteger(line) ? `O ${line}` : `${threshold}+`;
    return pickDisplayName(`${lineDisplay}${shortMarket ? ` ${shortMarket}` : ''}`);
  }

  return pickDisplayName(shortMarket) || rawPick;
}

const getBetStatusBadge = (status: UserBet['status']) => {
  if (status === 'pending') return <Badge variant="secondary">Pending</Badge>;
  if (status === 'won') return <Badge className="bg-green-500 text-white hover:bg-green-500/90">Won</Badge>;
  if (status === 'lost') return <Badge variant="destructive">Lost</Badge>;
  if (status === 'push') return <Badge>Push</Badge>;
  return <Badge variant="outline">{status}</Badge>;
};

const LegProgressBadge = ({ legs }: { legs: ParlayLeg[] }) => {
  const totalLegs = legs.length;
  const wonLegs = legs.filter(leg => leg.status === 'won').length;

  const isPerfect = wonLegs === totalLegs;
  const isHeartbreaker = wonLegs === totalLegs - 1 && totalLegs > 1;

  let badgeClass = "bg-secondary text-secondary-foreground hover:bg-secondary/80"; // Gray/Neutral

  if (isPerfect && totalLegs > 0) {
    badgeClass = "bg-yellow-400 text-black hover:bg-yellow-400/80"; // Gold
  } else if (isHeartbreaker) {
    badgeClass = "bg-orange-500 text-white hover:bg-orange-500/80"; // Orange
  }

  return (
    <Badge className={cn("border-transparent", badgeClass)}>
      {wonLegs}/{totalLegs} Hit
    </Badge>
  );
};


export interface TicketLiveGameScore {
  awayName?: string;
  homeName?: string;
  awayLabel: string;
  homeLabel: string;
  awayScore: number;
  homeScore: number;
  statusDetail: string;
  isLive: boolean;
  isFinal: boolean;
}

function formatCompactStatus(detail: string, isLive: boolean): string {
  const raw = (detail || '').trim();
  if (!raw) return isLive ? 'Live' : 'Final';
  return raw
    .replace(/\s*-\s*1st\s+Quarter/i, ' · 1Q')
    .replace(/\s*-\s*2nd\s+Quarter/i, ' · 2Q')
    .replace(/\s*-\s*3rd\s+Quarter/i, ' · 3Q')
    .replace(/\s*-\s*4th\s+Quarter/i, ' · 4Q')
    .replace(/\s*-\s*Overtime/i, ' · OT')
    .replace(/\s*-\s*(\d+)\s*OT/i, ' · $1OT')
    .replace(/\bHalftime\b/i, 'HT');
}

function evaluatePickStanding(
  leg: ParlayLeg,
  score: TicketLiveGameScore
): { pickedSide: 'away' | 'home' | null; state: 'leading' | 'trailing' | 'neutral'; totalNote?: string } {
  const norm = (s?: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const pickLower = (leg.pick || '').toLowerCase();
  const pickNorm = norm(leg.pick);
  const awayNorm = norm(score.awayName);
  const homeNorm = norm(score.homeName);
  const awayLabelNorm = norm(score.awayLabel);
  const homeLabelNorm = norm(score.homeLabel);

  // Total (Over / Under)
  if (leg.betType === 'total' || /^\s*(over|under)\s+\d/i.test(leg.pick || '')) {
    const total = score.awayScore + score.homeScore;
    const lineMatch = (leg.pick || '').match(/(\d+(?:\.\d+)?)/);
    const line = typeof leg.line === 'number' && Number.isFinite(leg.line)
      ? leg.line
      : lineMatch ? parseFloat(lineMatch[1]) : NaN;
    const isOver = pickLower.includes('over');
    const isUnder = pickLower.includes('under');
    if (Number.isFinite(line) && isOver) {
      return { pickedSide: null, state: total > line ? 'leading' : 'neutral', totalNote: `${total} / ${line}` };
    }
    if (Number.isFinite(line) && isUnder) {
      return { pickedSide: null, state: total > line ? 'trailing' : 'neutral', totalNote: `${total} / ${line}` };
    }
    return { pickedSide: null, state: 'neutral', totalNote: `${total} pts` };
  }

  // Match which side the user bet on (away vs home)
  let pickedSide: 'away' | 'home' | null = null;
  if (awayNorm && pickNorm.includes(awayNorm)) pickedSide = 'away';
  else if (homeNorm && pickNorm.includes(homeNorm)) pickedSide = 'home';
  else if (awayLabelNorm && pickNorm.includes(awayLabelNorm)) pickedSide = 'away';
  else if (homeLabelNorm && pickNorm.includes(homeLabelNorm)) pickedSide = 'home';

  if (!pickedSide) return { pickedSide: null, state: 'neutral' };

  const pickedScore = pickedSide === 'away' ? score.awayScore : score.homeScore;
  const oppScore = pickedSide === 'away' ? score.homeScore : score.awayScore;

  // Spread adjustment if present (e.g. "Detroit Pistons -6.5" or "LA Clippers +9.5")
  const spreadMatch = (leg.pick || '').match(/([-+]\d+(?:\.\d+)?)\s*$/);
  const spreadPts = leg.betType === 'spread'
    ? spreadMatch ? parseFloat(spreadMatch[1]) : (typeof leg.line === 'number' ? leg.line : 0)
    : 0;

  const margin = pickedScore + spreadPts - oppScore;
  const state = margin > 0 ? 'leading' : margin < 0 ? 'trailing' : 'neutral';
  return { pickedSide, state };
}

export interface TicketLiveProgress {
  current: number;
  target: number;
  displayTarget: string;
  isUnder: boolean;
  isLive: boolean;
  isFinal: boolean;
  statusDetail: string;
  hit: boolean;
  busted: boolean;
  teamColor?: string;
  teamAltColor?: string;
  jersey?: string;
  teamLogo?: string;
  teamAbbr?: string;
  teamName?: string;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function pickVisibleJerseyBarColor(primary?: string, alt?: string): string {
  const pClean = (primary || '').replace('#', '');
  const aClean = (alt || '').replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(pClean) && hexLuminance(pClean) >= 0.08) {
    return `#${pClean}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(aClean) && hexLuminance(aClean) >= 0.12) {
    return `#${aClean}`;
  }
  return '#cbd5e1'; // crisp neutral slate fallback if jersey is pure black/navy
}

export function BetTicket({
  bet,
  canDelete = false,
  isDeleting = false,
  isRealMoneyMode = false,
  liveProgress,
  liveScores,
  onDelete,
}: {
  bet: UserBet;
  canDelete?: boolean;
  isDeleting?: boolean;
  isRealMoneyMode?: boolean;
  liveProgress?: Record<string, TicketLiveProgress>;
  liveScores?: Record<string, TicketLiveGameScore>;
  onDelete?: (bet: UserBet) => void;
}) {
  const isParlay = bet.betType === 'parlay';

  // The odds for the ticket are locked in when the bet is placed and stored in the `bet` object.
  // This `useMemo` ensures we are always using the original odds from the database.
  const ticketOdds = useMemo(() => bet.odds, [bet.odds]);

  // Create a unified list of legs to render. For single bets, this creates a synthetic leg.
  // The odds for each leg are the ones snapshotted at placement time.
  const legs = useMemo((): ParlayLeg[] => {
    if (isParlay && bet.legs) {
      return bet.legs;
    }
    // For single bets, create a synthetic leg using the locked-in bet data.
    return [
      {
        gameId: bet.gameId,
        matchup: bet.matchup || 'N/A',
        commenceTime: bet.commenceTime || new Date().toISOString(),
        pick: bet.pick,
        betType: bet.betType as 'moneyline' | 'spread' | 'total' | 'player_prop',
        odds: bet.odds, // The odds for this single leg are the overall ticket odds.
        status: bet.status,
        sport: bet.sport,
        playerId: bet.playerId,
        playerName: bet.playerName,
        market: bet.market,
        line: bet.line,
      },
    ];
  }, [bet, isParlay]);

  const ticketLabel = isParlay ? bet.pick : 'Single Bet';

  const toWinLabel = useMemo(() => {
    switch (bet.status) {
      case 'won':
        return 'Payout';
      case 'lost':
        return 'Payout';
      case 'push':
        return 'Refund';
      case 'pending':
      default:
        return 'To Win';
    }
  }, [bet.status]);

  const toWinAmount = useMemo(() => {
    switch (bet.status) {
      case 'won':
        return bet.potentialWinnings;
      case 'lost':
        return 0;
      case 'push':
        return bet.stake;
      case 'pending':
        return bet.potentialWinnings;
      default:
        return 0;
    }
  }, [bet.status, bet.potentialWinnings, bet.stake]);

  return (
    <Card className={cn(
      "relative overflow-hidden transition-colors border-slate-800 bg-slate-900/90 shadow-xl rounded-2xl",
      { 'bg-green-500/10 border-green-500/30': bet.status === 'won' },
      { 'bg-red-500/10 border-red-500/30': bet.status === 'lost' }
    )}>
      <CardContent className="!p-0">
        <div className="p-2.5 sm:p-5 space-y-2.5 sm:space-y-3">
          {legs.map((leg, index) => {
            const getLegIconDetails = (status: ParlayLeg['status']) => {
              switch (status) {
                case 'won':
                  return { Icon: CheckCircle2, color: 'text-green-500' };
                case 'lost':
                  return { Icon: XCircle, color: 'text-red-500' };
                case 'push':
                  return { Icon: MinusCircle, color: 'text-gray-500' };
                default: // pending
                  return { Icon: Clock, color: 'text-muted-foreground' };
              }
            };

            const { Icon, color: iconColor } = getLegIconDetails(leg.status);
            const gameDate = new Date(leg.commenceTime);
            const gameTime = gameDate.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
            const progressKey = isParlay ? `${bet.id}:${index}` : `${bet.id}:0`;
            const prog =
              leg.betType === 'player_prop' && leg.status === 'pending'
                ? liveProgress?.[progressKey]
                : undefined;
            const gameScore =
              leg.betType !== 'player_prop' && leg.status === 'pending'
                ? liveScores?.[progressKey]
                : undefined;
            const pct = prog
              ? Math.min(100, Math.max(0, (prog.current / Math.max(0.01, prog.target)) * 100))
              : 0;
            const jerseyFill = prog
              ? pickVisibleJerseyBarColor(prog.teamColor, prog.teamAltColor)
              : '#cbd5e1';
            const barClass = prog
              ? prog.isUnder
                ? prog.busted
                  ? 'bg-rose-500/80'
                  : pct >= 75
                    ? 'bg-amber-400/90'
                    : 'bg-emerald-500'
                : prog.hit
                  ? 'bg-emerald-500'
                  : ''
              : '';
            const useJerseyStyle = Boolean(prog && !prog.isUnder && !prog.hit);

            return (
              <div key={index}>
                <div className="flex items-start gap-2 sm:gap-3">
                  {leg.betType === 'player_prop' && prog && (prog.teamColor || prog.jersey || prog.teamLogo) ? (
                    <div className="shrink-0 mt-0.5 scale-[0.8] -mr-2 -mb-2 sm:scale-100 sm:m-0 origin-top-left">
                      <JerseyBadge
                        meta={{
                          athleteId: leg.playerId || '',
                          jersey: prog.jersey || '',
                          position: '',
                          teamAbbr: prog.teamAbbr || '',
                          teamName: prog.teamName || '',
                          teamColor: prog.teamColor,
                          teamAltColor: prog.teamAltColor,
                          teamLogo: prog.teamLogo || null,
                        }}
                        fallbackLogo={prog.teamLogo || null}
                      />
                    </div>
                  ) : (
                    <Icon className={cn("h-4 w-4 sm:h-5 sm:w-5 flex-shrink-0 mt-0.5", iconColor)} />
                  )}
                  <div className="flex-grow min-w-0">
                    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-0.5 sm:gap-0">
                      <p
                        title={leg.pick}
                        className="text-[12px] sm:text-base font-black line-clamp-2 sm:truncate sm:pr-2 leading-tight uppercase tracking-tight text-white"
                      >
                        {formatCompactTicketPick(leg)}
                      </p>
                      <p className="font-mono tabular-nums text-[11px] sm:text-sm font-black text-indigo-300 sm:text-white sm:pl-2 shrink-0">
                        {leg.odds > 0 ? `+${leg.odds}` : leg.odds}
                      </p>
                    </div>
                    <div className="flex items-center gap-x-1 gap-y-0.5 flex-wrap text-[9px] sm:text-[10px] text-slate-500 font-bold uppercase tracking-wider mt-0.5">
                      <span className="truncate max-w-full sm:max-w-[140px]">{leg.matchup}</span>
                      <span className="hidden sm:inline text-slate-700">•</span>
                      <span className="whitespace-nowrap">{gameTime}</span>
                    </div>

                    {gameScore && (() => {
                      const standing = evaluatePickStanding(leg, gameScore);
                      const isAwayPicked = standing.pickedSide === 'away';
                      const isHomePicked = standing.pickedSide === 'home';
                      const dotClass =
                        standing.state === 'leading'
                          ? 'bg-emerald-400'
                          : standing.state === 'trailing'
                            ? 'bg-rose-400'
                            : 'bg-slate-400';
                      const pickedScoreClass =
                        standing.state === 'leading'
                          ? 'text-emerald-400'
                          : standing.state === 'trailing'
                            ? 'text-rose-400'
                            : 'text-white';
                      const statusText = formatCompactStatus(gameScore.statusDetail, gameScore.isLive);

                      // Always show the team you bet on highlighted first in a simple, borderless line
                      const pickedLabel = isAwayPicked ? gameScore.awayLabel : isHomePicked ? gameScore.homeLabel : null;
                      const pickedPts = isAwayPicked ? gameScore.awayScore : isHomePicked ? gameScore.homeScore : null;
                      const oppLabel = isAwayPicked ? gameScore.homeLabel : isHomePicked ? gameScore.awayLabel : null;
                      const oppPts = isAwayPicked ? gameScore.homeScore : isHomePicked ? gameScore.awayScore : null;

                      return (
                        <div className="mt-1.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2 text-[10px] sm:text-[11px] tabular-nums">
                          <span className="inline-flex items-center gap-1.5 text-slate-400 font-medium whitespace-nowrap">
                            {gameScore.isLive && (
                              <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', dotClass)} />
                            )}
                            <span>{statusText}</span>
                          </span>

                          {pickedLabel !== null && oppLabel !== null ? (
                            <span className="font-mono text-[10px] sm:text-xs whitespace-nowrap">
                              <span className="font-sans text-[10px] sm:text-[11px] font-semibold text-white mr-1">
                                {pickedLabel}
                              </span>
                              <span className={cn('font-bold', pickedScoreClass)}>{pickedPts}</span>
                              <span className="text-slate-600 mx-1 sm:mx-1.5">–</span>
                              <span className="text-slate-400 font-medium">{oppPts}</span>
                              <span className="font-sans text-[10px] sm:text-[11px] text-slate-500 ml-1">
                                {oppLabel}
                              </span>
                            </span>
                          ) : (
                            <span className="font-mono text-[10px] sm:text-xs whitespace-nowrap">
                              <span className="text-slate-400">
                                {gameScore.awayLabel} {gameScore.awayScore} – {gameScore.homeScore} {gameScore.homeLabel}
                              </span>
                              {standing.totalNote && (
                                <span className={cn('ml-1.5 sm:ml-2 font-semibold', pickedScoreClass)}>
                                  {standing.totalNote}
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                      );
                    })()}

                    {prog && (
                      <div className="mt-2 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[10px] font-semibold tabular-nums">
                          <span className="inline-flex items-center gap-1.5 text-slate-400 uppercase tracking-wider">
                            {prog.isLive ? (
                              <>
                                <span
                                  className="h-1.5 w-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: jerseyFill }}
                                />
                                <span>{prog.statusDetail || 'Live'}</span>
                              </>
                            ) : (
                              <span>Final</span>
                            )}
                          </span>
                          <span
                            className={cn(
                              'font-mono font-bold',
                              prog.hit
                                ? 'text-emerald-400'
                                : prog.busted
                                  ? 'text-rose-400'
                                  : 'text-slate-200'
                            )}
                          >
                            {prog.current} / {prog.displayTarget}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
                          <div
                            className={cn('h-full rounded-full transition-all duration-500', barClass)}
                            style={{
                              width: `${pct}%`,
                              ...(useJerseyStyle ? { backgroundColor: jerseyFill } : {}),
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                {index < legs.length - 1 && <Separator className="my-3 bg-slate-800/50" />}
              </div>
            );
          })}
        </div>

        {/* Ticket Perforation & Notch Circles */}
        <div className="relative py-1">
          <div className="border-t border-dashed border-slate-700/60 mx-4 sm:mx-6" />
          <div className="absolute -left-2 sm:-left-3 top-1/2 -translate-y-1/2 w-4 h-4 sm:w-6 sm:h-6 rounded-full bg-slate-950 border-r border-slate-800/40" />
          <div className="absolute -right-2 sm:-right-3 top-1/2 -translate-y-1/2 w-4 h-4 sm:w-6 sm:h-6 rounded-full bg-slate-950 border-l border-slate-800/40" />
        </div>

        <div className="p-2.5 sm:p-5 bg-slate-950/40">
          <div className="flex flex-col gap-1.5 sm:flex-row sm:justify-between sm:items-center font-black text-[11px] sm:text-sm uppercase tracking-wider text-slate-400">
            <div className="flex items-center justify-between sm:justify-start gap-1.5 sm:gap-2 min-w-0">
              <p className="truncate">{ticketLabel}</p>
              <div className="sm:hidden shrink-0 scale-90 origin-right">
                {getBetStatusBadge(bet.status)}
              </div>
              {isRealMoneyMode && bet.sportsbook && (
                <span className="hidden sm:inline text-[9px] font-bold px-1.5 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 normal-case tracking-normal shrink-0">
                  {bet.sportsbook}
                </span>
              )}
              {isRealMoneyMode && bet.profitBoostPercent && bet.profitBoostPercent > 0 && (
                <span className="hidden sm:inline text-[9px] font-bold px-1.5 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/15 text-emerald-300 normal-case tracking-normal tabular-nums shrink-0">
                  +{bet.profitBoostPercent}% Boost
                </span>
              )}
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3 shrink-0">
              <p className="font-black font-mono tabular-nums text-xs sm:text-sm text-slate-200">{ticketOdds > 0 ? `+${ticketOdds}` : ticketOdds}</p>
              <div className="flex items-center gap-1.5 sm:gap-2">
                {isParlay && bet.status !== 'pending' && <LegProgressBadge legs={legs} />}
                <div className="hidden sm:block">{getBetStatusBadge(bet.status)}</div>
                {canDelete && onDelete && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button
                        type="button"
                        disabled={isDeleting}
                        aria-label={`Delete ${isParlay ? 'parlay' : 'pick'} and refund ${bet.stake.toFixed(2)} coins`}
                        title="Delete pick & refund coins"
                        className="h-6 w-6 rounded-md border border-slate-700/70 bg-slate-900/90 text-slate-400 hover:text-rose-400 hover:border-rose-500/50 hover:bg-rose-500/10 inline-flex items-center justify-center transition-colors disabled:opacity-50"
                      >
                        {isDeleting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="bg-[#0f121b] border-slate-800 text-slate-200">
                      <AlertDialogHeader>
                        <AlertDialogTitle className="text-white">
                          Delete this {isParlay ? 'parlay' : 'pick'}?
                        </AlertDialogTitle>
                        <AlertDialogDescription className="text-slate-400">
                          {isParlay ? 'None of the games have started yet.' : 'This game has not started yet.'}{' '}
                          Deleting this ticket will refund{' '}
                          <span className="font-mono font-semibold text-white tabular-nums">
                            {bet.stake.toFixed(2)} coins
                          </span>{' '}
                          back to your simulation balance.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel className="bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white">
                          Keep {isParlay ? 'Parlay' : 'Pick'}
                        </AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => onDelete(bet)}
                          className="bg-rose-600 hover:bg-rose-500 text-white"
                        >
                          Delete &amp; Refund {bet.stake.toFixed(2)}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            </div>
          </div>
          <div className="flex justify-between items-end gap-1.5 mt-2.5 pt-2.5 sm:mt-4 sm:pt-4 border-t border-slate-800/50">
            <div className="flex flex-col min-w-0">
              <span className="text-[9px] sm:text-[10px] text-slate-500 uppercase font-black tracking-[0.12em] sm:tracking-[0.2em]">Risk</span>
              <span className="text-xs sm:text-base font-black text-white font-mono tabular-nums drop-shadow-sm truncate">
                {isRealMoneyMode ? `$${bet.stake.toFixed(2)}` : (
                  <>
                    {bet.stake.toFixed(2)}
                    <span className="hidden sm:inline"> coins</span>
                  </>
                )}
              </span>
            </div>

            <div className="text-right flex flex-col min-w-0">
              <span className="text-[9px] sm:text-[10px] text-slate-500 uppercase font-black tracking-[0.12em] sm:tracking-[0.2em]">{toWinLabel}</span>
              <span className="text-sm sm:text-xl font-black text-emerald-400 drop-shadow-[0_0_10px_rgba(52,211,153,0.2)] font-mono tabular-nums italic truncate">
                {isRealMoneyMode ? `$${toWinAmount.toFixed(2)}` : (
                  <>
                    {toWinAmount.toFixed(2)}
                    <span className="hidden sm:inline"> coins</span>
                  </>
                )}
              </span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
