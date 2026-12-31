'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  Info,
  Lightbulb,
  Loader2,
  Lock,
  RefreshCw,
  SlidersHorizontal,
  Unlock,
} from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { JerseyBadge, PlayerTrendPanel } from '@/components/props/PropRowPrimitives';
import {
  OpportunityBreakdownCard,
} from '@/components/shared/NbaOpportunityPanel';
import {
  NflMatchupMiniCard,
} from '@/components/shared/NflMatchupPanel';
import {
  NbaMatchupMiniLine,
} from '@/components/shared/NbaMatchupPanel';
import {
  getRelevantTriggersForMarket,
  type BeneficiaryOpportunity,
} from '@/lib/nba-opportunity';
import { getOutlierMatchupBadge } from '@/lib/nfl-matchup';
import type { PlayerInjuryWarning } from '@/lib/injury-status';
import {
  LEG_COUNT_OPTIONS,
  TARGET_MULTIPLIER_PRESETS,
  type ParlayCandidate,
  type ParlayMatchResult,
} from '@/lib/parlay-builder';

const WAGER_PRESETS = [5, 10, 20, 50, 100] as const;

export function MobileParlayHeader({
  trendsLoading,
  trendsProgress,
  unlockedCount,
  onReroll,
}: {
  trendsLoading: boolean;
  trendsProgress: { done: number; total: number };
  unlockedCount: number;
  onReroll: () => void;
}) {
  return (
    <div className="lg:hidden flex items-center justify-between gap-2 pb-2">
      <div className="flex items-center gap-2 min-w-0">
        <Link
          href="/player-props"
          aria-label="Back to Props"
          className="h-8 w-8 -ml-1 rounded-full inline-flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-[19px] font-bold tracking-tight text-white truncate">
          Parlay Builder
        </h1>
        <span className="hidden xs:inline-flex sm:inline-flex items-center rounded-full border border-white/15 bg-white/[0.05] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-300 shrink-0">
          Beta
        </span>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {trendsLoading && (
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums mr-1">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>
              {trendsProgress.done}/{trendsProgress.total}
            </span>
          </span>
        )}
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="How Parlay Builder works"
              className="h-8 w-8 rounded-full inline-flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <Info className="h-[18px] w-[18px]" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-72 max-w-[calc(100vw-2rem)] bg-[#0f171d] border-white/10 text-slate-200 p-3.5 text-xs space-y-1.5 shadow-2xl"
          >
            <div className="font-semibold text-white">How it works</div>
            <p className="text-slate-400 leading-relaxed">
              Pick a target payout multiplier and leg count. StatLoq matches qualifying player props to hit your goal. Lock legs you like, swap any leg, or tap a card for recent game trends.
            </p>
          </PopoverContent>
        </Popover>
        <button
          type="button"
          disabled={unlockedCount === 0}
          onClick={onReroll}
          aria-label="Reroll unlocked legs"
          className="h-8 w-8 rounded-full inline-flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors disabled:opacity-40 disabled:pointer-events-none"
        >
          <RefreshCw className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );
}

export function ParlayMultiplierGauge({
  combinedDecimal,
  combinedDecimalDisplay,
  combinedAmerican,
  formatOdds,
  targetMultiplier,
  legCount,
  targetLegCount,
  withinTolerance,
}: {
  combinedDecimal: number;
  combinedDecimalDisplay: string;
  combinedAmerican: number;
  formatOdds: (odds: number) => string;
  targetMultiplier: number;
  legCount: number;
  targetLegCount: number;
  withinTolerance: boolean;
}) {
  const safeTarget = Math.max(targetMultiplier, 1.01);
  const arcFraction = Math.max(0.06, Math.min(1, combinedDecimal / safeTarget));

  const size = 240;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 92;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - arcFraction);

  const oddsText = combinedAmerican !== 0 ? formatOdds(combinedAmerican) : '—';

  return (
    <div className="lg:hidden relative pt-1 pb-2">
      {/* Ambient radial glow behind gauge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-4 h-56 w-56 -translate-x-1/2 rounded-full bg-gradient-to-tr from-[#01BDC6]/20 via-emerald-400/15 to-transparent blur-3xl"
      />

      {/* Ring + Right Goal Callout */}
      <div className="relative mx-auto flex items-center justify-center">
        <div className="relative w-[228px] h-[228px]">
          <svg
            viewBox={`0 0 ${size} ${size}`}
            className="w-full h-full -rotate-90 overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="parlayGaugeGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#01BDC6" />
                <stop offset="55%" stopColor="#14e0b8" />
                <stop offset="100%" stopColor="#34f58f" />
              </linearGradient>
              <filter id="parlayGaugeGlow" x="-25%" y="-25%" width="150%" height="150%">
                <feGaussianBlur stdDeviation="5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Subtle outer halo ring */}
            <circle
              cx={cx}
              cy={cy}
              r={radius + 11}
              fill="none"
              stroke="rgba(45,212,191,0.12)"
              strokeWidth="1.5"
            />
            {/* Background track */}
            <circle
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke="rgba(255,255,255,0.07)"
              strokeWidth="11"
            />
            {/* Active glowing arc */}
            <circle
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke="url(#parlayGaugeGrad)"
              strokeWidth="11"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              filter="url(#parlayGaugeGlow)"
              className="transition-[stroke-dashoffset] duration-500 ease-out"
            />
          </svg>

          {/* Center Readout */}
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-5 pb-4">
            <span className="text-[44px] font-extrabold tracking-tight text-white tabular-nums leading-none">
              {combinedDecimalDisplay}x
            </span>
            <span
              className={`mt-1.5 text-[10px] font-bold uppercase tracking-[0.14em] tabular-nums ${
                withinTolerance ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {withinTolerance ? 'On Target' : 'Closest'} · {legCount}/{targetLegCount} Picks
            </span>
            <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0b1318]/90 px-2.5 py-1 text-[10px] font-medium text-slate-300 tabular-nums shadow-md">
              <span>
                Odds <strong className="text-white font-semibold">{oddsText}</strong>
              </span>
              <span className="text-slate-600">|</span>
              <span>
                Return <strong className="text-emerald-400 font-semibold">{combinedDecimalDisplay}x</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Right-side Goal callout */}
        <div className="hidden min-[380px]:flex flex-col items-start absolute right-0 top-[44%] -translate-y-1/2 pl-1.5 text-left">
          <div className="flex items-center gap-1 mb-0.5">
            <span className="h-[2px] w-3 bg-emerald-400/70 rounded-full" />
            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
              Goal
            </span>
          </div>
          <span className="text-sm font-bold text-white tabular-nums leading-tight">
            {targetMultiplier.toFixed(2)}x
          </span>
        </div>
      </div>

      {/* Compact inline Goal row for very narrow phones (<380px) */}
      <div className="min-[380px]:hidden flex items-center justify-center gap-2 text-[11px] text-slate-400 tabular-nums mb-1.5">
        <span>Goal {targetMultiplier.toFixed(2)}x</span>
      </div>
    </div>
  );
}

export function MobileParlayWagerBar({
  combinedDecimal,
  wager,
  onWagerChange,
}: {
  combinedDecimal: number;
  wager: number;
  onWagerChange: (value: number) => void;
}) {
  const potentialPayout = wager * combinedDecimal;
  const sliderMin = 5;
  const sliderMax = 250;
  const sliderPct = Math.max(0, Math.min(100, ((wager - sliderMin) / (sliderMax - sliderMin)) * 100));

  return (
    <div className="lg:hidden rounded-xl border border-white/10 bg-[#0d161d]/95 backdrop-blur-md px-3.5 py-2.5 shadow-xl space-y-2">
      <div className="flex items-center justify-between text-xs tabular-nums">
        <span className="text-slate-400">
          Wager: <strong className="text-white font-bold">${wager}</strong>
        </span>
        <span className="text-slate-400">
          Payout:{' '}
          <strong className="text-emerald-400 font-bold">
            ${potentialPayout.toFixed(2)}
          </strong>
        </span>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1 flex items-center h-6">
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              style={{ width: `${sliderPct}%` }}
              className="h-full rounded-full bg-gradient-to-r from-[#01BDC6] to-emerald-400"
            />
          </div>
          <input
            type="range"
            min={sliderMin}
            max={sliderMax}
            step={5}
            value={Math.min(sliderMax, Math.max(sliderMin, wager))}
            onChange={e => onWagerChange(Number(e.target.value))}
            aria-label="Parlay wager amount"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <span
            aria-hidden="true"
            style={{ left: `${sliderPct}%` }}
            className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-4 w-4 rounded-full bg-white border-2 border-[#0d161d] shadow-[0_0_8px_rgba(52,211,153,0.5)]"
          />
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {WAGER_PRESETS.map(amt => {
            const active = wager === amt;
            return (
              <button
                key={amt}
                type="button"
                onClick={() => onWagerChange(amt)}
                className={`h-7 px-1.5 min-[420px]:px-2 rounded-md text-[10px] min-[420px]:text-[11px] font-bold tabular-nums transition-colors ${
                  active
                    ? 'bg-emerald-400 text-slate-950 shadow-[0_0_10px_rgba(52,211,153,0.35)]'
                    : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]'
                }`}
              >
                ${amt}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function MobileParlayChain({
  currentLegs,
  matchResult,
  lockedIds,
  expandedLegId,
  isPro,
  trendBarCount,
  formatOdds,
  formatShortMatchup,
  getUnderTrapOpp,
  underTrapCount,
  getPlayerInjuryWarning,
  injuryWarningCount = 0,
  onToggleExpand,
  onToggleLock,
  onReplace,
  unlockedCount,
  lockedCount,
  onReroll,
}: {
  currentLegs: ParlayCandidate[];
  matchResult: ParlayMatchResult | null;
  lockedIds: Set<string>;
  expandedLegId: string | null;
  isPro: boolean;
  trendBarCount: number;
  formatOdds: (odds: number) => string;
  formatShortMatchup: (leg: ParlayCandidate) => string;
  getUnderTrapOpp: (leg: ParlayCandidate) => BeneficiaryOpportunity | undefined;
  underTrapCount: number;
  getPlayerInjuryWarning?: (leg: ParlayCandidate) => PlayerInjuryWarning | null;
  injuryWarningCount?: number;
  onToggleExpand: (legId: string) => void;
  onToggleLock: (legId: string) => void;
  onReplace: (idx: number) => void;
  unlockedCount: number;
  lockedCount: number;
  onReroll: () => void;
}) {
  return (
    <div className="lg:hidden space-y-2.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400 tabular-nums">
          {currentLegs.length}-Leg Parlay
        </span>
        <button
          type="button"
          disabled={unlockedCount === 0}
          onClick={onReroll}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-300 hover:text-teal-200 transition-colors disabled:opacity-40 disabled:pointer-events-none"
        >
          <RefreshCw className="h-3 w-3" />
          <span>{lockedCount > 0 ? 'Reroll Unlocked' : 'Reroll'}</span>
        </button>
      </div>

      {injuryWarningCount > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3 py-2 flex items-center gap-2 text-xs text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            {injuryWarningCount === 1
              ? '1 player in this parlay is listed as a game-time decision or out. Picks with 0 min are refunded.'
              : `${injuryWarningCount} players in this parlay are listed as game-time decisions or out. Picks with 0 min are refunded.`}
          </span>
        </div>
      )}

      {underTrapCount > 0 && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-3 py-2 flex items-center gap-2 text-xs text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            {underTrapCount === 1
              ? '1 Under leg has a teammate-injury usage boost tonight — tap it to review.'
              : `${underTrapCount} Under legs have teammate-injury usage boosts tonight — tap each to review.`}
          </span>
        </div>
      )}

      {/* Vertical Chain Rail + Leg Cards (No Add Leg controls) */}
      <div className="relative space-y-2.5">
        {currentLegs.length > 1 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-[22px] top-6 bottom-6 w-[2px] rounded-full bg-gradient-to-b from-[#01BDC6]/70 via-emerald-400/55 to-emerald-400/35"
          />
        )}

        {currentLegs.map((leg, idx) => {
          const isLocked = lockedIds.has(leg.id);
          const isExpanded = expandedLegId === leg.id;
          const underTrapOpp = getUnderTrapOpp(leg);
          const injuryWarning = getPlayerInjuryWarning?.(leg) ?? null;
          const trapShortNames = underTrapOpp
            ? getRelevantTriggersForMarket(underTrapOpp, leg.marketKey)
                .slice(0, 2)
                .map(t => t.name.trim().split(/\s+/).pop() || t.name)
                .join(' & ')
            : '';
          const oddsLabel = formatOdds(leg.odds);

          const nbaBadgeText = isPro ? leg.nbaMatchupEdge?.badgeText : undefined;
          const nflBadge = isPro ? getOutlierMatchupBadge(leg.nflMatchupEdge) : null;
          const insightText = nbaBadgeText || nflBadge?.label || null;

          return (
            <div key={leg.id} className="relative flex items-stretch gap-2.5">
              {/* Left LEG pill */}
              <div className="relative z-10 w-[46px] shrink-0 flex items-center justify-center">
                <span
                  className={`inline-flex items-center justify-center rounded-full border px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider whitespace-nowrap ${
                    isLocked
                      ? 'border-white/60 bg-slate-900 text-white'
                      : 'border-emerald-400/45 bg-[#0b1f1c] text-emerald-300'
                  }`}
                >
                  Leg {idx + 1}
                </span>
              </div>

              {/* Card */}
              <div
                className={`min-w-0 flex-1 rounded-xl border overflow-hidden transition-colors ${
                  isLocked
                    ? 'border-white/35 bg-[#121d24] shadow-[0_0_16px_rgba(255,255,255,0.05)]'
                    : isExpanded
                      ? 'border-teal-400/35 bg-[#101a21]'
                      : 'border-white/[0.09] bg-[#0e161d]/95'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onClick={() => onToggleExpand(leg.id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onToggleExpand(leg.id);
                    }
                  }}
                  className="p-3 flex items-start gap-2.5 cursor-pointer active:bg-white/[0.02]"
                >
                  {/* Jersey Avatar (instead of face photo) */}
                  <div className="shrink-0 mt-0.5">
                    <JerseyBadge meta={leg.meta} size="lg" />
                  </div>

                  {/* Center info */}
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-bold text-white leading-tight truncate">
                      {leg.playerName}
                    </div>
                    <div className="text-[11px] font-medium text-slate-400 uppercase tracking-wide mt-0.5 truncate">
                      {formatShortMatchup(leg)}
                    </div>
                    <div className="mt-2 inline-flex items-center rounded-lg border border-teal-400/35 bg-teal-400/10 px-2.5 py-1 text-[13px] font-bold tracking-tight text-teal-200 whitespace-nowrap max-w-full truncate">
                      {leg.displayProp}
                    </div>

                    {insightText && (
                      <div className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] font-medium text-slate-200 max-w-full">
                        <Lightbulb className="h-3 w-3 text-amber-300 shrink-0" />
                        <span className="truncate">{insightText}</span>
                      </div>
                    )}

                    {injuryWarning && (
                      <div
                        title={injuryWarning.detail || injuryWarning.label}
                        className={`mt-1.5 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold max-w-full ${
                          injuryWarning.level === 'out'
                            ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                            : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        <AlertTriangle
                          className={`h-3 w-3 shrink-0 ${
                            injuryWarning.level === 'out' ? 'text-rose-400' : 'text-amber-400'
                          }`}
                        />
                        <span className="truncate">{injuryWarning.badgeText}</span>
                      </div>
                    )}

                    {underTrapOpp && (
                      <div className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 max-w-full">
                        <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                        <span className="truncate">
                          {underTrapOpp.isWatchOnly
                            ? `Watch: ${trapShortNames} GTD`
                            : `Usage Trap: ${trapShortNames} OUT`}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Right actions + odds */}
                  <div className="shrink-0 flex flex-col items-end justify-between gap-2.5 self-stretch py-0.5">
                    <div className="flex items-center gap-0.5 -mt-0.5 -mr-0.5">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onToggleLock(leg.id);
                        }}
                        aria-pressed={isLocked}
                        aria-label={isLocked ? `Unlock ${leg.playerName}` : `Lock ${leg.playerName}`}
                        className={`h-7 w-7 rounded-md inline-flex items-center justify-center transition-colors ${
                          isLocked
                            ? 'text-white bg-white/[0.14]'
                            : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                        }`}
                      >
                        {isLocked ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          <Unlock className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onReplace(idx);
                        }}
                        aria-label={`Replace ${leg.playerName}`}
                        className="h-7 w-7 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <span className="text-[19px] font-extrabold text-white tabular-nums leading-none pb-0.5">
                      {oddsLabel}
                    </span>
                  </div>
                </div>

                {/* Expandable Trend Chart + Matchup / Usage Trap Details */}
                {isExpanded && (
                  <div className="border-t border-white/5 bg-white/[0.015]">
                    {injuryWarning && (
                      <div className="px-3 pt-3 pb-1">
                        <div
                          className={`rounded-lg border px-2.5 py-2 text-[11px] leading-snug flex items-start gap-2 ${
                            injuryWarning.level === 'out'
                              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                          }`}
                        >
                          <AlertTriangle
                            className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                              injuryWarning.level === 'out' ? 'text-rose-400' : 'text-amber-400'
                            }`}
                          />
                          <div className="min-w-0">
                            <span className="font-semibold">{injuryWarning.label}</span>
                            {injuryWarning.detail && (
                              <p className="text-slate-300 mt-0.5">{injuryWarning.detail}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                    {isPro && leg.nflMatchupEdge && (
                      <div className="px-3 pt-3 pb-1">
                        <NflMatchupMiniCard edge={leg.nflMatchupEdge} />
                      </div>
                    )}
                    {isPro && leg.nbaMatchupEdge && (
                      <div className="px-3 pt-3 pb-1">
                        <NbaMatchupMiniLine edge={leg.nbaMatchupEdge} />
                      </div>
                    )}
                    {underTrapOpp && (
                      <div className="px-3 pt-3 pb-1">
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
            </div>
          );
        })}
      </div>

      {!matchResult && currentLegs.length === 0 && null}
    </div>
  );
}

export function MobileParlayDock({
  targetMultiplier,
  isCustomMultiplierActive,
  customInput,
  onSelectPresetMultiplier,
  onCustomMultiplierChange,
  legCount,
  isCustomLegCountActive,
  customLegInput,
  onSelectLegCount,
  onCustomLegCountChange,
  filterSummary,
  filtersOpen,
  onToggleFilters,
}: {
  targetMultiplier: number;
  isCustomMultiplierActive: boolean;
  customInput: string;
  onSelectPresetMultiplier: (preset: number) => void;
  onCustomMultiplierChange: (raw: string) => void;
  legCount: number;
  isCustomLegCountActive: boolean;
  customLegInput: string;
  onSelectLegCount: (n: number) => void;
  onCustomLegCountChange: (raw: string) => void;
  filterSummary: string;
  filtersOpen: boolean;
  onToggleFilters: () => void;
}) {
  return (
    <div className="lg:hidden relative z-10 -mt-3 rounded-2xl border border-white/10 bg-[#0d161d]/95 backdrop-blur-md p-3 space-y-3 shadow-xl">
      {/* Row 1: Target Payout + Filters Toggle */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-slate-400">
            Target Payout
          </span>
          <button
            type="button"
            onClick={onToggleFilters}
            aria-expanded={filtersOpen}
            className="h-8 px-2.5 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-[11px] font-semibold text-slate-200 inline-flex items-center gap-1.5 transition-colors"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-teal-300 shrink-0" />
            <span>Filters · {filterSummary}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 ${
                filtersOpen ? 'rotate-180 text-white' : ''
              }`}
            />
          </button>
        </div>

        <div
          className="grid grid-cols-[repeat(4,minmax(0,1fr))_minmax(72px,1.35fr)] gap-1.5"
          role="group"
          aria-label="Target payout presets"
        >
          {TARGET_MULTIPLIER_PRESETS.map(preset => {
            const active =
              !isCustomMultiplierActive && Math.abs(targetMultiplier - preset) < 0.001;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onSelectPresetMultiplier(preset)}
                className={`h-10 rounded-xl text-sm font-bold tabular-nums transition-all active:scale-[0.97] ${
                  active
                    ? 'bg-gradient-to-r from-[#01BDC6] to-emerald-400 text-slate-950 shadow-[0_0_14px_rgba(16,185,129,0.35)]'
                    : 'bg-white/[0.04] border border-white/[0.08] text-slate-200 hover:bg-white/[0.08]'
                }`}
              >
                {preset}x
              </button>
            );
          })}
          <div className="relative">
            <input
              type="number"
              min="1.1"
              max="500"
              step="0.1"
              value={customInput}
              placeholder="Custom"
              onChange={e => onCustomMultiplierChange(e.target.value)}
              aria-label="Custom payout multiplier"
              className={`w-full h-10 rounded-xl text-xs font-semibold tabular-nums placeholder:font-sans placeholder:font-semibold placeholder:text-slate-400 focus:outline-none transition-all ${
                isCustomMultiplierActive
                  ? 'pl-2.5 pr-4 font-mono bg-emerald-400/20 text-emerald-300 border border-emerald-400/60'
                  : 'px-2 text-center bg-white/[0.04] border border-white/[0.08] text-slate-200 focus:border-teal-400/60'
              }`}
            />
            {isCustomMultiplierActive && (
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-mono text-emerald-300">
                x
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Pick Count */}
      <div className="space-y-2 pt-2.5 border-t border-white/[0.06]">
        <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-slate-400 block">
          Pick Count
        </span>
        <div
          className="grid grid-cols-[repeat(5,minmax(0,1fr))_minmax(68px,1.45fr)] gap-1.5"
          role="group"
          aria-label="Pick count"
        >
          {LEG_COUNT_OPTIONS.map(n => {
            const active = !isCustomLegCountActive && legCount === n;
            return (
              <button
                key={n}
                type="button"
                onClick={() => onSelectLegCount(n)}
                className={`h-10 rounded-xl text-sm font-bold tabular-nums transition-all active:scale-[0.97] ${
                  active
                    ? 'bg-gradient-to-r from-[#01BDC6] to-emerald-400 text-slate-950 shadow-[0_0_14px_rgba(16,185,129,0.35)]'
                    : 'bg-white/[0.04] border border-white/[0.08] text-slate-200 hover:bg-white/[0.08]'
                }`}
              >
                {n}
              </button>
            );
          })}
          <input
            type="number"
            min="2"
            max="25"
            step="1"
            value={customLegInput}
            placeholder="Custom"
            onChange={e => onCustomLegCountChange(e.target.value)}
            aria-label="Custom number of picks"
            className={`w-full h-10 rounded-xl px-2 text-center text-xs font-semibold tabular-nums placeholder:font-sans placeholder:font-semibold placeholder:text-slate-400 focus:outline-none transition-all ${
              isCustomLegCountActive
                ? 'font-mono bg-emerald-400/20 text-emerald-300 border border-emerald-400/60'
                : 'bg-white/[0.04] border border-white/[0.08] text-slate-200 focus:border-teal-400/60'
            }`}
          />
        </div>
      </div>
    </div>
  );
}

export function MobileParlayStickyCta({
  legCount,
  combinedDecimal,
  combinedDecimalDisplay,
  wager,
  onAddAll,
}: {
  legCount: number;
  combinedDecimal: number;
  combinedDecimalDisplay: string;
  wager: number;
  onAddAll: () => void;
}) {
  if (legCount === 0) return null;
  const potentialPayout = (wager * combinedDecimal).toFixed(2);

  return (
    <div className="lg:hidden sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-2.5 px-2.5 pt-2 pb-2 bg-gradient-to-t from-[#070b0d] via-[#070b0d]/95 to-transparent">
      <button
        type="button"
        onClick={onAddAll}
        className="w-full h-14 rounded-xl bg-gradient-to-r from-[#22d3ee] via-[#10e5b5] to-[#2ee680] active:scale-[0.985] transition-transform shadow-[0_0_24px_rgba(16,229,181,0.35)] flex flex-col items-center justify-center text-[#041513]"
      >
        <span className="inline-flex items-center gap-1.5 text-[14px] font-extrabold uppercase tracking-tight leading-none">
          <span>
            Add {legCount}-Leg Parlay to Slip · {combinedDecimalDisplay}x
          </span>
          <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.5} />
        </span>
        <span className="text-[11px] font-semibold text-[#041513]/75 tabular-nums mt-0.5">
          Potential Payout: ${potentialPayout}
        </span>
      </button>
    </div>
  );
}
