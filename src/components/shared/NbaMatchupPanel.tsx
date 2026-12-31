'use client';

import { useEffect, useState } from 'react';
import { Lock, ChevronDown } from 'lucide-react';
import {
  formatAllowedRankPhrase,
  isNbaDefRankOutlier,
  type NbaDvpByPos,
  type NbaGameMatchupReport,
  type NbaMatchupTier,
  type NbaPropMatchupEdge,
  type NbaSideReport,
  type NbaTeamStats,
  type NbaUnitRow,
} from '@/lib/nba-matchup';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface NbaClientBundle {
  byKey: Record<string, NbaTeamStats>;
  dvp: NbaDvpByPos;
  hasDvp: boolean;
}

const GAME_CACHE = new Map<string, { expiresAt: number; report: NbaGameMatchupReport }>();
let ALL_CACHE: { expiresAt: number; bundle: NbaClientBundle } | null = null;
const CLIENT_TTL_MS = 30 * 60 * 1000;

export async function fetchNbaMatchup(
  awayTeam: string,
  homeTeam: string,
  idToken?: string | null
): Promise<NbaGameMatchupReport | null> {
  if (!idToken) return null;
  const key = `${awayTeam.toLowerCase()}__${homeTeam.toLowerCase()}`;
  const now = Date.now();
  const cached = GAME_CACHE.get(key);
  if (cached && cached.expiresAt > now) return cached.report;

  const params = new URLSearchParams({ awayTeam, homeTeam });
  const res = await fetch(`/api/nba-matchup?${params.toString()}`, {
    headers: { Authorization: `Bearer ${idToken}` },
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data?.report) return null;
  GAME_CACHE.set(key, { expiresAt: now + CLIENT_TTL_MS, report: data.report });
  return data.report;
}

export async function fetchAllNbaTeamStats(
  idToken?: string | null
): Promise<NbaClientBundle | null> {
  if (!idToken) return null;
  const now = Date.now();
  if (ALL_CACHE && ALL_CACHE.expiresAt > now) return ALL_CACHE.bundle;

  const res = await fetch('/api/nba-matchup?all=true', {
    headers: { Authorization: `Bearer ${idToken}` },
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data?.byKey || typeof data.byKey !== 'object') return null;
  const bundle: NbaClientBundle = {
    byKey: data.byKey,
    dvp: data.dvp || { PG: {}, SG: {}, SF: {}, PF: {}, C: {} },
    hasDvp: Boolean(data.hasDvp),
  };
  ALL_CACHE = { expiresAt: now + CLIENT_TTL_MS, bundle };
  return bundle;
}

function getVerdictStyle(tier: NbaMatchupTier): { className: string; textClass: string } {
  switch (tier) {
    case 'strong_edge':
      return {
        className: 'rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400',
        textClass: 'text-emerald-400',
      };
    case 'tough_matchup':
      return {
        className: 'rounded-md bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-400',
        textClass: 'text-rose-400',
      };
    case 'favorable':
      return { className: 'text-xs text-slate-300', textClass: 'text-slate-300' };
    case 'tough':
      return { className: 'text-xs text-slate-400', textClass: 'text-slate-400' };
    default:
      return { className: 'text-xs text-slate-500', textClass: 'text-slate-500' };
  }
}

export function NbaMatchupBadge({
  edge,
  onMobileClick,
}: {
  edge?: NbaPropMatchupEdge | null;
  onMobileClick?: (e: React.MouseEvent) => void;
}) {
  if (!edge || !edge.badgeText || !edge.badgeVariant) return null;

  const isSmash = edge.badgeVariant === 'smash';
  const badgeClass = isSmash
    ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/15'
    : 'bg-rose-500/10 text-rose-400 hover:bg-rose-500/15';

  if (onMobileClick) {
    return (
      <>
        {/* Mobile (< 640px): Plain button opens unified Bottom Sheet (no floating tooltip) */}
        <button
          type="button"
          onClick={onMobileClick}
          className={cn(
            'sm:hidden inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight whitespace-nowrap transition-colors',
            badgeClass
          )}
        >
          <span>{edge.badgeText}</span>
        </button>

        {/* Desktop (sm+): Existing floating Popover */}
        <span className="hidden sm:inline-flex">
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                onClick={e => e.stopPropagation()}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium leading-none whitespace-nowrap transition-colors',
                  badgeClass
                )}
              >
                <span>{edge.badgeText}</span>
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              onClick={e => e.stopPropagation()}
              className="w-64 max-w-[calc(100vw-2rem)] bg-[#0f121b] border-slate-800 text-slate-100 shadow-2xl p-3 space-y-1.5"
            >
              <div className="text-xs font-medium text-white leading-snug">
                {edge.plainLine}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 tabular-nums">
                <span>{edge.usedDvp && edge.position ? `Allowed to ${edge.position}s` : 'Average allowed'}</span>
                <span className="text-slate-200">{edge.defValue.toFixed(1)}/g</span>
              </div>
            </PopoverContent>
          </Popover>
        </span>
      </>
    );
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={e => e.stopPropagation()}
          className={cn(
            'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium leading-none whitespace-nowrap transition-colors',
            badgeClass
          )}
        >
          <span>{edge.badgeText}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        onClick={e => e.stopPropagation()}
        className="w-64 max-w-[calc(100vw-2rem)] bg-[#0f121b] border-slate-800 text-slate-100 shadow-2xl p-3 space-y-1.5"
      >
        <div className="text-xs font-medium text-white leading-snug">
          {edge.plainLine}
        </div>
        <div className="flex items-center justify-between text-xs text-slate-400 tabular-nums">
          <span>{edge.usedDvp && edge.position ? `Allowed to ${edge.position}s` : 'Average allowed'}</span>
          <span className="text-slate-200">{edge.defValue.toFixed(1)}/g</span>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Crisp high-contrast single-line note inside Parlay Builder leg expansion.
 * Hidden for middle-of-the-pack defenses (only top-8 fewest or bottom-8 most allowed).
 */
export function NbaMatchupMiniLine({ edge }: { edge: NbaPropMatchupEdge }) {
  if (!isNbaDefRankOutlier(edge.defRank)) return null;
  const isSoft = edge.defRank >= 23;
  const isGoodForSide = edge.side === 'over' ? isSoft : !isSoft;
  const dotClass = isGoodForSide ? 'bg-emerald-400' : 'bg-rose-400';
  const accentText = isGoodForSide ? 'text-emerald-300' : 'text-rose-300';

  const marker = `${edge.defenseAbbr} allows `;
  const tail = edge.plainLine.startsWith(marker) ? edge.plainLine.slice(marker.length) : edge.plainLine;
  const compactTail = tail
    .replace(/\bper game\b/i, '/g')
    .replace(/\b3-pointers\b/i, '3PM')
    .replace(/\brebounds\b/i, 'reb')
    .replace(/\bassists\b/i, 'ast')
    .replace(/\bpoints\b/i, 'pts');

  return (
    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 text-[11px] sm:text-[13px] tracking-[-0.01em] sm:tracking-normal text-slate-200 leading-tight">
      <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotClass)} aria-hidden="true" />
      <span className="whitespace-nowrap truncate">
        {edge.plainLine.startsWith(marker) ? (
          <>
            {edge.defenseAbbr} allows{' '}
            <span className={cn('font-medium sm:hidden', accentText)}>{compactTail}</span>
            <span className={cn('font-medium hidden sm:inline', accentText)}>{tail}</span>
          </>
        ) : (
          edge.plainLine
        )}
      </span>
    </div>
  );
}

function NbaRow({ unit }: { unit: NbaUnitRow }) {
  const verdict = getVerdictStyle(unit.tier);
  const hasDvp = unit.dvpBreakdown.length > 0;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="w-full py-3 first:pt-1 last:pb-1 grid grid-cols-[88px_1fr_auto] sm:grid-cols-[110px_1fr_110px] items-center gap-3 text-left hover:bg-white/[0.02] rounded-md px-2 -mx-2 transition-colors"
        >
          <span className="text-sm text-slate-200">{unit.label}</span>
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs tabular-nums">
            <span className="text-slate-300">{unit.plainSummary}</span>
            <span className="text-slate-500">({unit.defValueLabel})</span>
          </div>
          <div className="flex justify-end shrink-0">
            <span className={cn('whitespace-nowrap', verdict.className)}>{unit.tierLabel}</span>
          </div>
        </button>
      </PopoverTrigger>
      {hasDvp && (
        <PopoverContent
          align="end"
          className="w-72 max-w-[calc(100vw-2rem)] bg-[#0f121b] border-slate-800 text-slate-100 shadow-2xl p-3.5 space-y-2.5"
        >
          <div className="text-xs font-medium text-white">
            {unit.defenseAbbr} {unit.label.toLowerCase()} allowed by position
          </div>
          <div className="space-y-1.5 text-xs">
            {unit.dvpBreakdown.map(row => (
              <div key={row.pos} className="flex items-center justify-between gap-2">
                <span className="text-slate-400 font-medium w-8">{row.pos}</span>
                <span
                  className={cn(
                    'tabular-nums',
                    row.rank >= 23
                      ? 'text-emerald-400'
                      : row.rank <= 8
                        ? 'text-rose-400'
                        : 'text-slate-200'
                  )}
                >
                  {row.label}
                </span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-slate-800/80 text-[11px] text-slate-500 tabular-nums">
            {unit.offenseAbbr} offense: {unit.offValueLabel} ({formatAllowedRankPhrase(31 - unit.offRank).replace('the ', '').replace('-most', '')} best)
          </div>
        </PopoverContent>
      )}
    </Popover>
  );
}

export function NbaMatchupBreakdownPanel({
  report,
  isPro,
  loading,
  awayTeam,
  homeTeam,
  onUpgradeClick,
}: {
  report: NbaGameMatchupReport | null;
  isPro: boolean;
  loading?: boolean;
  awayTeam: string;
  homeTeam: string;
  onUpgradeClick: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [activeSide, setActiveSide] = useState<'away' | 'home'>('home');

  useEffect(() => {
    if (!report) return;
    const awayBest = report.awayOffenseVsHomeDefense.biggestEdge.defRank;
    const homeBest = report.homeOffenseVsAwayDefense.biggestEdge.defRank;
    setActiveSide(homeBest >= awayBest ? 'home' : 'away');
  }, [report]);

  if (!isPro) {
    return (
      <div className="rounded-xl border border-slate-800/90 bg-[#0f121b] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center shrink-0">
            <Lock className="w-3.5 h-3.5 text-indigo-400" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-white">Matchup Breakdown</div>
            <p className="text-xs text-slate-400 mt-0.5">
              See what {awayTeam} and {homeTeam} allow to guards, wings, and centers for points, 3-pointers, rebounds, and assists.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onUpgradeClick}
          className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors shrink-0"
        >
          Unlock with Pro
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-800/80 bg-[#0f121b] px-4 py-3 text-xs text-slate-400">
        Loading matchup rankings...
      </div>
    );
  }

  if (!report) return null;

  const awayBest = report.awayOffenseVsHomeDefense.biggestEdge;
  const homeBest = report.homeOffenseVsAwayDefense.biggestEdge;
  const topEdge = homeBest.defRank >= awayBest.defRank ? homeBest : awayBest;
  const currentSide: NbaSideReport =
    activeSide === 'home' ? report.homeOffenseVsAwayDefense : report.awayOffenseVsHomeDefense;

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0f121b] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 bg-[#121622] hover:bg-[#151a28] transition-colors text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-white">Matchup Breakdown</div>
          <p className="text-xs text-slate-400 truncate mt-0.5">
            Top edge: {topEdge.plainSummary}
          </p>
        </div>
        <ChevronDown
          className={cn(
            'w-4 h-4 text-slate-500 shrink-0 transition-transform',
            expanded && 'rotate-180'
          )}
        />
      </button>

      {expanded && (
        <div className="px-4 py-3.5 border-t border-slate-800/80 space-y-3">
          <div className="inline-flex items-center rounded-lg bg-[#0a0d14] border border-slate-800/80 p-0.5 gap-0.5">
            <button
              type="button"
              onClick={() => setActiveSide('home')}
              className={cn(
                'px-3 py-1 rounded-md text-xs font-medium transition-colors',
                activeSide === 'home'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              )}
            >
              {report.homeAbbr} offense
            </button>
            <button
              type="button"
              onClick={() => setActiveSide('away')}
              className={cn(
                'px-3 py-1 rounded-md text-xs font-medium transition-colors',
                activeSide === 'away'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              )}
            >
              {report.awayAbbr} offense
            </button>
          </div>

          <div className="divide-y divide-slate-800/70">
            {currentSide.units.map(u => (
              <NbaRow key={`${currentSide.offenseAbbr}_${u.unit}`} unit={u} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
