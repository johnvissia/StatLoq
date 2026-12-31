'use client';

import { useEffect, useState } from 'react';
import { Lock, ChevronDown } from 'lucide-react';
import {
  formatOrdinalRank,
  getOutlierMatchupBadge,
  type MatchupTier,
  type NflDvpByPos,
  type NflGameMatchupReport,
  type NflMatchupSideReport,
  type NflPropMatchupEdge,
  type NflTeamUnitStats,
  type NflUnitComparison,
} from '@/lib/nfl-matchup';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface NflClientBundle {
  byKey: Record<string, NflTeamUnitStats>;
  dvp: NflDvpByPos;
  hasDvp: boolean;
}

const GAME_CACHE = new Map<string, { expiresAt: number; report: NflGameMatchupReport }>();
let ALL_TEAMS_CACHE: { expiresAt: number; byKey: Record<string, NflTeamUnitStats>; dvp: NflDvpByPos; hasDvp: boolean; season: number } | null = null;
const CLIENT_TTL_MS = 30 * 60 * 1000;
const CACHE_VER = 'v5';

export async function fetchNflMatchup(
  awayTeam: string,
  homeTeam: string,
  idToken?: string | null
): Promise<NflGameMatchupReport | null> {
  if (!idToken) return null;
  const key = `${CACHE_VER}:${awayTeam.toLowerCase()}__${homeTeam.toLowerCase()}`;
  const now = Date.now();
  const cached = GAME_CACHE.get(key);
  if (cached && cached.expiresAt > now) return cached.report;

  const params = new URLSearchParams({ awayTeam, homeTeam, v: CACHE_VER });
  const res = await fetch(`/api/nfl-matchup?${params.toString()}`, {
    headers: { Authorization: `Bearer ${idToken}` },
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data?.report) return null;
  GAME_CACHE.set(key, { expiresAt: now + CLIENT_TTL_MS, report: data.report });
  return data.report;
}

export async function fetchAllNflBundle(
  idToken?: string | null
): Promise<NflClientBundle | null> {
  if (!idToken) return null;
  const now = Date.now();
  if (ALL_TEAMS_CACHE && ALL_TEAMS_CACHE.expiresAt > now) {
    return {
      byKey: ALL_TEAMS_CACHE.byKey,
      dvp: ALL_TEAMS_CACHE.dvp,
      hasDvp: ALL_TEAMS_CACHE.hasDvp,
    };
  }

  const res = await fetch(`/api/nfl-matchup?all=true&v=${CACHE_VER}`, {
    headers: { Authorization: `Bearer ${idToken}` },
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data?.byKey || typeof data.byKey !== 'object') return null;
  const dvp: NflDvpByPos = data.dvp || { QB: {}, RB: {}, WR: {}, TE: {} };
  const hasDvp = Boolean(data.hasDvp);
  ALL_TEAMS_CACHE = {
    expiresAt: now + CLIENT_TTL_MS,
    byKey: data.byKey,
    dvp,
    hasDvp,
    season: Number(data.season || new Date().getFullYear()),
  };
  return { byKey: ALL_TEAMS_CACHE.byKey, dvp, hasDvp };
}

export async function fetchAllNflTeamStats(
  idToken?: string | null
): Promise<Record<string, NflTeamUnitStats> | null> {
  const bundle = await fetchAllNflBundle(idToken);
  return bundle ? bundle.byKey : null;
}

function getVerdictStyle(tier: MatchupTier): { className: string; textClass: string } {
  switch (tier) {
    case 'elite_smash':
      return {
        className: 'rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400',
        textClass: 'text-emerald-400',
      };
    case 'lockdown':
      return {
        className: 'rounded-md bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-400',
        textClass: 'text-rose-400',
      };
    case 'favorable':
      return {
        className: 'text-xs text-slate-300',
        textClass: 'text-slate-300',
      };
    case 'tough':
      return {
        className: 'text-xs text-slate-400',
        textClass: 'text-slate-400',
      };
    default:
      return {
        className: 'text-xs text-slate-500',
        textClass: 'text-slate-500',
      };
  }
}

/**
 * Subtle inline outlier tag for Player Props & Parlay Builder rows.
 * Renders NOTHING unless the matchup meets the strict outlier threshold.
 * Plain text style matching StatLoq's palette (`Strong Edge · #4 vs #24`).
 */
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
  if (/td\/g|rec\/g|yds\/g|pts\/g/i.test(cleaned)) return cleaned;
  const rawLabel = (edge.defenseStatLabel || `${edge.unitLabel}`).toLowerCase();
  if (rawLabel.includes('scoring')) return `${cleaned} pts/g`;
  return `${cleaned} yds/g`;
}

export function NflMatchupBadge({
  edge,
  onMobileClick,
}: {
  edge?: NflPropMatchupEdge | null;
  compact?: boolean;
  onMobileClick?: (e: React.MouseEvent) => void;
}) {
  const outlier = getOutlierMatchupBadge(edge);
  if (!edge || !outlier) return null;

  const isSmash = outlier.variant === 'smash';
  const isPlayer = outlier.variant === 'player';
  const badgeClass = isPlayer
    ? 'bg-slate-800/80 text-slate-200 hover:bg-slate-700/80'
    : isSmash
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
          <span>{outlier.label}</span>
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
                <span>{outlier.label}</span>
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              onClick={e => e.stopPropagation()}
              className="w-64 max-w-[calc(100vw-2rem)] bg-[#0f121b] border-slate-800 text-slate-100 shadow-2xl p-3 space-y-1.5"
            >
              <div className="text-xs font-medium text-white leading-snug">
                {getNflPlainLine(edge)}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 tabular-nums">
                <span>{edge.usedDvp && edge.position ? `Allowed to ${edge.position}s` : 'Average allowed'}</span>
                <span className="text-slate-200">{getNflAllowedValue(edge)}</span>
              </div>
              {isPlayer && edge.playerShareLabel && (
                <div className="pt-1.5 border-t border-slate-800/80 text-[11px] text-slate-400">
                  {edge.playerShareLabel}
                </div>
              )}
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
          <span>{outlier.label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        onClick={e => e.stopPropagation()}
        className="w-64 max-w-[calc(100vw-2rem)] bg-[#0f121b] border-slate-800 text-slate-100 shadow-2xl p-3 space-y-1.5"
      >
        <div className="text-xs font-medium text-white leading-snug">
          {getNflPlainLine(edge)}
        </div>
        <div className="flex items-center justify-between text-xs text-slate-400 tabular-nums">
          <span>{edge.usedDvp && edge.position ? `Allowed to ${edge.position}s` : 'Average allowed'}</span>
          <span className="text-slate-200">{getNflAllowedValue(edge)}</span>
        </div>
        {isPlayer && edge.playerShareLabel && (
          <div className="pt-1.5 border-t border-slate-800/80 text-[11px] text-slate-400">
            {edge.playerShareLabel}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Simple single-line matchup note inside Parlay Builder leg expansion.
 * Translates defense rank (#1 = fewest allowed, #32 = most allowed) into plain English
 * so nobody has to mentally flip "29th-best" vs "4th-most allowed".
 */
export function NflMatchupMiniCard({ edge }: { edge: NflPropMatchupEdge }) {
  const rank = Math.max(1, Math.min(32, Math.round(edge.defRank)));
  const isGood = edge.score >= 0.18;
  const isTough = edge.score <= -0.18;
  const dotClass = isGood ? 'bg-emerald-400' : isTough ? 'bg-rose-400' : 'bg-slate-400';
  const accentText = isGood ? 'text-emerald-300' : isTough ? 'text-rose-300' : 'text-slate-100';

  if (edge.plainLine) {
    const marker = `${edge.defenseAbbr} allows `;
    const tail = edge.plainLine.startsWith(marker) ? edge.plainLine.slice(marker.length) : edge.plainLine;
    const compactTail = tail
      .replace(/\bper game\b/i, '/g')
      .replace(/\breceiving yards\b/i, 'rec yds')
      .replace(/\brushing yards\b/i, 'rush yds')
      .replace(/\bpassing yards\b/i, 'pass yds')
      .replace(/\bpassing TDs\b/i, 'pass TDs')
      .replace(/\brushing TDs\b/i, 'rush TDs')
      .replace(/\breceiving TDs\b/i, 'rec TDs');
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

  const rawLabel = (edge.defenseStatLabel || `${edge.unitLabel} defense`).toLowerCase();

  let statPhrase = 'yards per game';
  if (rawLabel.includes('pass td')) statPhrase = 'passing TDs per game';
  else if (rawLabel.includes('rush td')) statPhrase = 'rushing TDs per game';
  else if (rawLabel.includes('catches')) statPhrase = 'catches per game';
  else if (rawLabel.includes('rush')) statPhrase = 'rushing yards per game';
  else if (rawLabel.includes('pass')) statPhrase = 'passing yards per game';
  else if (rawLabel.includes('scoring')) statPhrase = 'points per game';

  const rankPhrase =
    rank >= 17
      ? (() => {
          const mostRank = 33 - rank; // #32 defense = 1st-most allowed, #29 = 4th-most allowed
          return mostRank === 1 ? 'the most' : `the ${formatOrdinalRank(mostRank)}-most`;
        })()
      : rank === 1
        ? 'the fewest'
        : `the ${formatOrdinalRank(rank)}-fewest`;

  return (
    <div className="inline-flex items-center gap-2 text-[13px] text-slate-200">
      <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotClass)} aria-hidden="true" />
      <span>
        {edge.defenseAbbr} allows{' '}
        <span className={cn('font-medium', accentText)}>
          {rankPhrase} {statPhrase}
        </span>
      </span>
    </div>
  );
}

function UnitRow({ unit }: { unit: NflUnitComparison }) {
  const verdict = getVerdictStyle(unit.tier);
  const offExtras = Array.isArray(unit.offExtraStats) ? unit.offExtraStats : [];
  const defExtras = Array.isArray(unit.defExtraStats) ? unit.defExtraStats : [];
  const dvpRows = Array.isArray(unit.dvpBreakdown) ? unit.dvpBreakdown : [];
  const hasExtras = offExtras.length > 0 || defExtras.length > 0 || dvpRows.length > 0;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="w-full py-3 first:pt-1 last:pb-1 grid grid-cols-[88px_1fr_auto] sm:grid-cols-[110px_1fr_110px] items-center gap-3 text-left hover:bg-white/[0.02] rounded-md px-2 -mx-2 transition-colors"
        >
          <span className="text-sm text-slate-200">
            {unit.label}
          </span>

          <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs tabular-nums">
            <span className="text-slate-300">
              {unit.offenseTeamAbbr} {formatOrdinalRank(unit.offRank)}
            </span>
            <span className="text-slate-500">{unit.offValueLabel}</span>
            <span className="text-slate-600">vs</span>
            <span className="text-slate-300">
              {unit.defenseTeamAbbr} {formatOrdinalRank(unit.defRank)}
            </span>
            <span className="text-slate-500">{unit.defValueLabel}</span>
          </div>

          <div className="flex justify-end shrink-0">
            <span className={cn('whitespace-nowrap', verdict.className)}>
              {unit.tierLabel}
            </span>
          </div>
        </button>
      </PopoverTrigger>
      {hasExtras && (
        <PopoverContent
          align="end"
          className="w-72 max-w-[calc(100vw-2rem)] bg-[#0f121b] border-slate-800 text-slate-100 shadow-2xl p-3.5 space-y-3"
        >
          <div className="text-xs font-medium text-white">
            {unit.defenseTeamAbbr} {unit.label.toLowerCase()} context
          </div>

          {dvpRows.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">
                Allowed by position
              </div>
              {dvpRows.map(row => (
                <div key={`dvp_${row.pos}_${row.metric}`} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400 font-medium shrink-0">
                    {row.pos} <span className="font-normal text-slate-500">{row.metric}</span>
                  </span>
                  <span
                    className={cn(
                      'tabular-nums text-right',
                      row.rank >= 25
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
          )}

          {offExtras.length > 0 && (
            <div className={cn('space-y-1.5', dvpRows.length > 0 && 'pt-2.5 border-t border-slate-800/80')}>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">
                {unit.offenseTeamAbbr} offense
              </div>
              {offExtras.map(stat => (
                <div key={`off_${stat.label}`} className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">{stat.label}</span>
                  <span className="text-slate-200 tabular-nums">{stat.value}</span>
                </div>
              ))}
            </div>
          )}

          {defExtras.length > 0 && (
            <div className="space-y-1.5 pt-2.5 border-t border-slate-800/80">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">
                {unit.defenseTeamAbbr} defense
              </div>
              {defExtras.map(stat => (
                <div key={`def_${stat.label}`} className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">{stat.label}</span>
                  <span className="text-slate-200 tabular-nums">{stat.value}</span>
                </div>
              ))}
            </div>
          )}
        </PopoverContent>
      )}
    </Popover>
  );
}

export function NflMatchupBreakdownPanel({
  report,
  isPro,
  loading,
  awayTeam,
  homeTeam,
  onUpgradeClick,
}: {
  report: NflGameMatchupReport | null;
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
    const awayBest = report.awayOffenseVsHomeDefense.biggestEdge.score;
    const homeBest = report.homeOffenseVsAwayDefense.biggestEdge.score;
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
              Compare {awayTeam} vs. {homeTeam} rush, pass, and scoring rankings and flag outlier props.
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
  const topMismatch = homeBest.score >= awayBest.score ? homeBest : awayBest;
  const currentSide: NflMatchupSideReport =
    activeSide === 'home' ? report.homeOffenseVsAwayDefense : report.awayOffenseVsHomeDefense;

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0f121b] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 bg-[#121622] hover:bg-[#151a28] transition-colors text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-white">
            Matchup Breakdown
          </div>
          <p className="text-xs text-slate-400 truncate mt-0.5">
            Top edge: {topMismatch.summary}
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
          {/* Segmented Offense Toggle matching site indigo/slate styling */}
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

          {/* 3 Clean Unit Rows (Rushing, Passing, Scoring) */}
          <div className="divide-y divide-slate-800/70">
            {currentSide.units.map(u => (
              <UnitRow key={`${currentSide.offenseAbbr}_${u.unit}`} unit={u} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
