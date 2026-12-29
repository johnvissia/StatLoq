'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { TrendingUp, Clock, AlertTriangle, X } from 'lucide-react';
import { JerseyBadge } from '@/components/props/PropRowPrimitives';
import type { PlayerMeta } from '@/lib/prop-shared';
import {
  getRelevantTriggersForCategory,
  getSplitForMarket,
  marketKeyToOpportunityCategory,
  type BeneficiaryOpportunity,
  type OpportunityCategory,
  type StatSplit,
} from '@/lib/nba-opportunity';
import type { NbaPropMatchupEdge } from '@/lib/nba-matchup';
import { formatOrdinalRank, type NflPropMatchupEdge } from '@/lib/nfl-matchup';
import { cn } from '@/lib/utils';

export type ActiveInsightTab = 'boost' | 'matchup';

export interface ActiveInsightState {
  rowKey: string;
  playerId: string;
  playerName: string;
  marketKey: string;
  marketLabel: string;
  line: number | null;
  meta?: PlayerMeta;
  opp?: BeneficiaryOpportunity;
  nbaEdge?: NbaPropMatchupEdge | null;
  nflEdge?: NflPropMatchupEdge | null;
  tab: ActiveInsightTab;
}

function formatDelta(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)}`;
}

function formatOneDec(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(1);
}

function getShortPlayerName(fullName: string): string {
  const parts = (fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return fullName;
  const last = parts[parts.length - 1];
  if (/^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(last) && parts.length >= 2) {
    return `${parts[parts.length - 2]} ${last}`;
  }
  return last;
}

function buildAbsenceHeadline(
  opp: BeneficiaryOpportunity,
  focusCategory?: OpportunityCategory
): string {
  const triggers = getRelevantTriggersForCategory(opp, focusCategory);
  if (triggers.length === 0) return 'Key teammate is OUT';
  const statusVerb = opp.isWatchOnly ? 'questionable' : 'OUT';
  if (triggers.length === 1) return `${triggers[0].name} is ${statusVerb}`;
  if (triggers.length === 2) return `${triggers[0].name} & ${triggers[1].name} are ${statusVerb}`;
  return `${triggers[0].name}, ${triggers[1].name} +${triggers.length - 2} more are ${statusVerb}`;
}

function getNflPlainLine(edge: NflPropMatchupEdge): string {
  if (edge.plainLine) return edge.plainLine;
  const rank = Math.max(1, Math.min(32, Math.round(edge.defRank)));
  const rawLabel = (edge.defenseStatLabel || `${edge.unitLabel} defense`).toLowerCase();

  let statPhrase = 'yards per game';
  if (rawLabel.includes('pass td')) statPhrase = 'passing TDs per game';
  else if (rawLabel.includes('rush td')) statPhrase = 'rushing TDs per game';
  else if (rawLabel.includes('rec td')) statPhrase = 'receiving TDs per game';
  else if (rawLabel.includes('catches') || rawLabel.includes('rec')) statPhrase = 'catches per game';
  else if (rawLabel.includes('rush')) statPhrase = 'rushing yards per game';
  else if (rawLabel.includes('pass')) statPhrase = 'passing yards per game';
  else if (rawLabel.includes('scoring')) statPhrase = 'points per game';

  const rankPhrase =
    rank >= 17
      ? (() => {
          const mostRank = 33 - rank;
          return mostRank === 1 ? 'the most' : `the ${formatOrdinalRank(mostRank)}-most`;
        })()
      : rank === 1
        ? 'the fewest'
        : `the ${formatOrdinalRank(rank)}-fewest`;

  return `${edge.defenseAbbr} allows ${rankPhrase} ${statPhrase}`;
}

function getNflAllowedValue(edge: NflPropMatchupEdge): string {
  const cleaned = (edge.defValueLabel || '').replace(/\s*allowed$/i, '').trim();
  if (/td\/g|rec\/g|yds\/g|pts\/g/i.test(cleaned)) return cleaned.replace('/g', ' / g');
  const rawLabel = (edge.defenseStatLabel || `${edge.unitLabel}`).toLowerCase();
  if (rawLabel.includes('scoring')) return `${cleaned} pts / g`;
  return `${cleaned} yds / g`;
}

export function MobileInsightSheet({
  insight,
  onClose,
}: {
  insight: ActiveInsightState | null;
  onClose: () => void;
}) {
  const matchupRef = useRef<HTMLDivElement | null>(null);
  const boostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!insight) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    if (window.matchMedia('(max-width: 639px)').matches) {
      document.body.style.overflow = 'hidden';
    }
    window.addEventListener('keydown', onKeyDown);

    const targetRef = insight.tab === 'matchup' ? matchupRef : boostRef;
    const raf = window.requestAnimationFrame(() => {
      targetRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [insight, onClose]);

  if (!insight || typeof document === 'undefined') return null;

  const { opp, nbaEdge, nflEdge, meta, playerName, marketKey, marketLabel, line } = insight;
  const hasMatchup = Boolean(nbaEdge || nflEdge);
  const hasBoost = Boolean(opp);
  if (!hasMatchup && !hasBoost) return null;

  const subtitle = [meta?.position, meta?.teamAbbr, marketLabel].filter(Boolean).join(' · ');

  const focusCategory: OpportunityCategory | undefined = opp
    ? marketKeyToOpportunityCategory(marketKey) || opp.primaryCategory
    : undefined;
  const focusSplit: StatSplit | null = opp ? getSplitForMarket(opp, marketKey) : null;
  const absentShortName = opp ? getShortPlayerName(opp.splitSourceLabel) : '';
  const gamesOut = opp?.sampleGamesWithout ?? 0;
  const isSmallSample = gamesOut <= 2;

  const lineDiff =
    opp &&
    typeof line === 'number' &&
    focusSplit &&
    focusSplit.withoutAvg !== null &&
    focusSplit.gamesWithout >= 3
      ? Math.round((focusSplit.withoutAvg - line) * 10) / 10
      : null;

  const secondaryItems: Array<{
    key: string;
    label: string;
    withoutVal: number | null;
    baselineVal: number;
    delta: number | null;
  }> = opp
    ? [
        {
          key: 'MIN',
          label: 'MIN',
          withoutVal: opp.minutesSplit.withoutMpg,
          baselineVal: opp.minutesSplit.withMpg ?? opp.minutesSplit.seasonMpg,
          delta: opp.minutesSplit.delta,
        },
        ...opp.splits
          .filter(sp => sp.category !== focusCategory)
          .map(sp => ({
            key: sp.category,
            label: sp.category,
            withoutVal: sp.withoutAvg,
            baselineVal: sp.withAvg ?? sp.seasonAvg,
            delta: sp.delta,
          })),
      ]
    : [];

  const featuredBaseline = focusSplit ? focusSplit.withAvg ?? focusSplit.seasonAvg : 0;

  const deltaClass = (delta: number | null | undefined) => {
    if (delta === null || delta === undefined || delta === 0) return 'text-zinc-400';
    if (delta > 0) return 'text-emerald-400';
    return isSmallSample ? 'text-zinc-400' : 'text-rose-400';
  };

  const renderMatchupCard = () => {
    if (nbaEdge) {
      const isSmash = nbaEdge.badgeVariant === 'smash';
      return (
        <div
          ref={matchupRef}
          className={cn(
            'rounded-xl bg-white/[0.03] border p-3.5 space-y-2',
            insight.tab === 'matchup' ? 'border-teal-400/40' : 'border-white/[0.08]'
          )}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Matchup / DvP
          </div>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white leading-snug">
                {nbaEdge.plainLine}
              </div>
              <div className="text-xs text-zinc-400 mt-0.5">
                {nbaEdge.usedDvp && nbaEdge.position
                  ? `Allowed to ${nbaEdge.position}s`
                  : 'Average allowed'}
              </div>
            </div>
            <span
              className={cn(
                'tabular-nums font-bold text-base whitespace-nowrap shrink-0',
                isSmash ? 'text-emerald-400' : 'text-rose-400'
              )}
            >
              {nbaEdge.defValue.toFixed(1)} / g
            </span>
          </div>
        </div>
      );
    }

    if (nflEdge) {
      const isGood = nflEdge.score >= 0.18;
      const isTough = nflEdge.score <= -0.18;
      return (
        <div
          ref={matchupRef}
          className={cn(
            'rounded-xl bg-white/[0.03] border p-3.5 space-y-2',
            insight.tab === 'matchup' ? 'border-teal-400/40' : 'border-white/[0.08]'
          )}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Matchup / DvP
          </div>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white leading-snug">
                {getNflPlainLine(nflEdge)}
              </div>
              <div className="text-xs text-zinc-400 mt-0.5">
                {nflEdge.usedDvp && nflEdge.position
                  ? `Allowed to ${nflEdge.position}s`
                  : 'Average allowed'}
              </div>
            </div>
            <span
              className={cn(
                'tabular-nums font-bold text-sm whitespace-nowrap shrink-0',
                isGood ? 'text-emerald-400' : isTough ? 'text-rose-400' : 'text-white'
              )}
            >
              {getNflAllowedValue(nflEdge)}
            </span>
          </div>
          {nflEdge.playerShareLabel && (
            <div className="pt-2 border-t border-white/[0.06] text-xs text-zinc-400">
              {nflEdge.playerShareLabel}
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  const renderBoostCard = () => {
    if (!opp) return null;

    return (
      <div
        ref={boostRef}
        className={cn(
          'rounded-xl bg-white/[0.03] border p-3.5 space-y-3',
          insight.tab === 'boost' ? 'border-teal-400/40' : 'border-white/[0.08]'
        )}
      >
        <div className="flex items-start gap-2">
          {opp.isWatchOnly ? (
            <Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          ) : (
            <TrendingUp className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white leading-snug">
              {buildAbsenceHeadline(opp, focusCategory)}
            </div>
            <div className="text-xs text-zinc-400 mt-0.5 tabular-nums">
              {gamesOut === 0
                ? `No completed games without ${absentShortName} yet`
                : `Without ${absentShortName} · ${gamesOut} ${gamesOut === 1 ? 'game' : 'games'}`}
            </div>
          </div>
        </div>

        {gamesOut === 0 ? (
          <p className="text-xs text-zinc-400 leading-relaxed pt-2 border-t border-white/[0.06]">
            Boost is based on projected extra usage — {absentShortName} hasn&apos;t missed a completed game this season.
          </p>
        ) : (
          <div className="space-y-2.5">
            {focusSplit && (
              <div className="rounded-lg bg-white/[0.04] border border-white/[0.08] px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                      {focusSplit.category}:
                    </span>
                    <span className="text-xl font-bold font-mono text-white tabular-nums leading-none">
                      {formatOneDec(focusSplit.withoutAvg)}
                    </span>
                    <span
                      className={cn(
                        'text-xs font-mono font-semibold tabular-nums',
                        deltaClass(focusSplit.delta)
                      )}
                    >
                      {formatDelta(focusSplit.delta)}
                    </span>
                  </div>
                  <span className="text-xs text-zinc-400 tabular-nums whitespace-nowrap">
                    vs. {formatOneDec(featuredBaseline)} avg
                  </span>
                </div>
              </div>
            )}

            {secondaryItems.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {secondaryItems.map(item => (
                  <div
                    key={item.key}
                    className="rounded-lg bg-white/[0.02] border border-white/[0.06] px-2.5 py-2"
                  >
                    <div className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                      {item.label}
                    </div>
                    <div className="mt-1 text-base font-bold font-mono text-white tabular-nums leading-none">
                      {formatOneDec(item.withoutVal)}
                    </div>
                    <div
                      className={cn(
                        'mt-1 text-[11px] font-mono font-semibold tabular-nums leading-none',
                        deltaClass(item.delta)
                      )}
                    >
                      {formatDelta(item.delta)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {isSmallSample && (
              <p className="text-[11px] text-zinc-500 leading-snug">
                Small sample ({gamesOut} {gamesOut === 1 ? 'game' : 'games'}) — boost reflects projected extra usage.
              </p>
            )}

            {lineDiff !== null && typeof line === 'number' && focusSplit && focusSplit.withoutAvg !== null && (
              <div
                className={cn(
                  'flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium tabular-nums',
                  lineDiff >= 1.5
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                    : lineDiff <= -1.5
                      ? 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                      : 'border-white/10 bg-white/[0.03] text-zinc-300'
                )}
              >
                {lineDiff >= 1.5 ? (
                  <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>
                  Line {line} vs. {formatOneDec(focusSplit.withoutAvg)} w/o {absentShortName} ({formatDelta(lineDiff)})
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${playerName} insights`}
      onClick={onClose}
      className="sm:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-h-[80dvh] rounded-t-2xl bg-zinc-950 border-t border-white/10 p-4 pb-8 overflow-y-auto overscroll-contain shadow-2xl"
      >
        <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-3" />

        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <JerseyBadge meta={meta} />
            <div className="min-w-0">
              <div className="text-base font-semibold text-white leading-tight break-words">
                {playerName}
              </div>
              {subtitle && (
                <div className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                  {subtitle}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close insights"
            className="h-8 w-8 rounded-full bg-white/[0.06] text-zinc-300 hover:text-white hover:bg-white/10 inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 mt-4">
          {insight.tab === 'boost' ? (
            <>
              {renderBoostCard()}
              {renderMatchupCard()}
            </>
          ) : (
            <>
              {renderMatchupCard()}
              {renderBoostCard()}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
