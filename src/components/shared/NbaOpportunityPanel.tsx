'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  TrendingUp,
  Clock,
  ChevronDown,
  AlertTriangle,
  ArrowUpRight,
  Users,
  X,
} from 'lucide-react';
import {
  confidenceLabel,
  getRelevantTriggersForCategory,
  getSplitForMarket,
  marketKeyToOpportunityCategory,
  type BeneficiaryOpportunity,
  type OpportunityCategory,
  type StatSplit,
  type TeamOpportunityReport,
} from '@/lib/nba-opportunity';
import { cn } from '@/lib/utils';

const CLIENT_OPPORTUNITY_CACHE = new Map<
  string,
  {
    expiresAt: number;
    teamReports: TeamOpportunityReport[];
    byPlayerName: Record<string, BeneficiaryOpportunity>;
  }
>();
const CLIENT_TTL_MS = 10 * 60 * 1000;

export async function fetchNbaOpportunity(awayTeam: string, homeTeam: string) {
  const key = `${awayTeam.toLowerCase()}__${homeTeam.toLowerCase()}`;
  const now = Date.now();
  const cached = CLIENT_OPPORTUNITY_CACHE.get(key);
  if (cached && cached.expiresAt > now) {
    return cached;
  }

  const params = new URLSearchParams({ awayTeam, homeTeam });
  const res = await fetch(`/api/nba-opportunity?${params.toString()}`);
  if (!res.ok) {
    return { expiresAt: now + 60_000, teamReports: [], byPlayerName: {} };
  }
  const data = await res.json();
  const entry = {
    expiresAt: now + CLIENT_TTL_MS,
    teamReports: Array.isArray(data?.teamReports) ? data.teamReports : [],
    byPlayerName: (data?.byPlayerName || {}) as Record<string, BeneficiaryOpportunity>,
  };
  CLIENT_OPPORTUNITY_CACHE.set(key, entry);
  return entry;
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
  // Handle suffixes like Jr., III, II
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
  if (triggers.length === 1) {
    return `${triggers[0].name} is ${statusVerb}`;
  }
  if (triggers.length === 2) {
    return `${triggers[0].name} & ${triggers[1].name} are ${statusVerb}`;
  }
  return `${triggers[0].name}, ${triggers[1].name} +${triggers.length - 2} more are ${statusVerb}`;
}

function resolveDisplayTier(
  opp: BeneficiaryOpportunity,
  marketKey?: string,
  line?: number
): { tier: 'big_boost' | 'possible_boost' | 'boost' | 'watch'; label: string } {
  if (opp.isWatchOnly) {
    return { tier: 'watch', label: 'Watch' };
  }

  const split = getSplitForMarket(opp, marketKey);
  const hasLine = typeof line === 'number' && Number.isFinite(line) && line > 0;

  if (hasLine && split && split.gamesWithout >= 1 && split.withoutAvg !== null) {
    // If historical average without the star is already BELOW or RIGHT AT the line, don't oversell it
    if (split.withoutAvg < line + 0.5) {
      return { tier: 'possible_boost', label: 'Possible Boost' };
    }
    if (split.gamesWithout >= 2 && split.withoutAvg >= line + 1.5) {
      return { tier: 'big_boost', label: 'Big Boost' };
    }
    return { tier: 'boost', label: 'Boost' };
  }

  // Without enough real split games to verify, stay honest with "Possible Boost"
  if (opp.sampleGamesWithout <= 2) {
    return { tier: 'possible_boost', label: 'Possible Boost' };
  }

  // If historical split over a real sample shows no boost for this stat, don't oversell it
  if (split && split.gamesWithout >= 3 && split.delta !== null && split.delta <= 0) {
    return { tier: 'possible_boost', label: 'Possible Boost' };
  }

  if (opp.tier === 'big_boost') {
    return { tier: 'big_boost', label: 'Big Boost' };
  }
  return { tier: 'boost', label: 'Boost' };
}

function getTierStyles(tier: 'big_boost' | 'possible_boost' | 'boost' | 'watch') {
  if (tier === 'big_boost') {
    return {
      pill: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25',
      border: 'border-emerald-500/30',
      label: 'Big Boost',
      accent: 'text-emerald-400',
    };
  }
  if (tier === 'watch') {
    return {
      pill: 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25',
      border: 'border-amber-500/30',
      label: 'Watch',
      accent: 'text-amber-400',
    };
  }
  if (tier === 'possible_boost') {
    return {
      pill: 'bg-slate-800/80 border-slate-600/70 text-slate-200 hover:bg-slate-700/70',
      border: 'border-white/15',
      label: 'Possible Boost',
      accent: 'text-slate-300',
    };
  }
  return {
    pill: 'bg-sky-500/15 border-sky-500/40 text-sky-300 hover:bg-sky-500/25',
    border: 'border-sky-500/30',
    label: 'Boost',
    accent: 'text-sky-400',
  };
}

function getReasonPill(
  opp: BeneficiaryOpportunity,
  focusSplit: StatSplit | null
): { label: string; className: string } {
  if (opp.isWatchOnly) {
    return {
      label: 'Game-Time Watch',
      className: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
    };
  }
  const gamesOut = focusSplit?.gamesWithout ?? opp.sampleGamesWithout;
  const delta = focusSplit?.delta ?? null;

  if (gamesOut >= 4) {
    if (delta !== null && delta <= 0) {
      return {
        label: 'No Proven Boost',
        className: 'bg-white/[0.06] text-slate-300 border-white/10',
      };
    }
    if (delta !== null && delta > 0) {
      return {
        label: 'Proven Role Bump',
        className: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
      };
    }
    return {
      label: 'Usage Opportunity',
      className: 'bg-white/[0.06] text-slate-300 border-white/10',
    };
  }
  if (gamesOut >= 3) {
    if (delta !== null && delta <= 0) {
      return {
        label: 'No Proven Boost',
        className: 'bg-white/[0.06] text-slate-300 border-white/10',
      };
    }
    return {
      label: 'Early Split Trend',
      className: 'bg-sky-500/10 text-sky-300 border-sky-500/25',
    };
  }
  return {
    label: 'Usage Opportunity',
    className: 'bg-white/[0.06] text-slate-300 border-white/10',
  };
}

export function OpportunityBreakdownCard({
  opp,
  marketKey,
  line,
  onClose,
}: {
  opp: BeneficiaryOpportunity;
  marketKey?: string;
  line?: number;
  onClose?: () => void;
}) {
  const focusCategory: OpportunityCategory =
    marketKeyToOpportunityCategory(marketKey) || opp.primaryCategory;
  const resolved = resolveDisplayTier(opp, marketKey, line);
  const styles = getTierStyles(resolved.tier);
  const focusSplit: StatSplit | null = getSplitForMarket(opp, marketKey);
  const reasonPill = getReasonPill(opp, focusSplit);

  const gamesOut = opp.sampleGamesWithout;
  const isSmallSample = gamesOut <= 2;
  const [showHistory, setShowHistory] = useState(!isSmallSample);

  const absentShortName = getShortPlayerName(opp.splitSourceLabel);
  const gamesPlayedText =
    gamesOut === 1 ? 'Only 1 game played' : isSmallSample ? `Only ${gamesOut} games played` : `${gamesOut} games played`;

  const lineDiff =
    typeof line === 'number' &&
    focusSplit &&
    focusSplit.withoutAvg !== null &&
    focusSplit.gamesWithout >= 3
      ? Math.round((focusSplit.withoutAvg - line) * 10) / 10
      : null;

  const deltaColor = (delta: number | null | undefined) => {
    if (delta === null || delta === undefined || delta === 0) return 'text-slate-500';
    if (delta > 0) return isSmallSample ? 'text-emerald-400/80' : 'text-emerald-400';
    // Mute negative deltas when sample size is tiny so a 1–2 game fluke doesn't scream downgrade
    return isSmallSample ? 'text-slate-400' : 'text-rose-400';
  };

  const secondaryItems: Array<{
    key: string;
    label: string;
    withoutVal: number | null;
    baselineVal: number;
    delta: number | null;
  }> = [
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
  ];

  const featuredBaseline = focusSplit ? focusSplit.withAvg ?? focusSplit.seasonAvg : 0;

  return (
    <div
      className={cn(
        'rounded-xl border bg-[#0b101b] p-3.5 sm:p-4 text-xs text-slate-200 space-y-3',
        styles.border
      )}
    >
      {/* 1. Plain-English Summary Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {opp.isWatchOnly ? (
              <Clock className={cn('h-4 w-4 shrink-0', styles.accent)} />
            ) : (
              <TrendingUp className={cn('h-4 w-4 shrink-0', styles.accent)} />
            )}
            <span className="text-sm font-semibold text-white leading-tight">
              {buildAbsenceHeadline(opp, focusCategory)}
            </span>
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap',
                reasonPill.className
              )}
            >
              {reasonPill.label}
            </span>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close opportunity details"
            className="p-1 rounded-md text-slate-500 hover:text-white hover:bg-white/[0.06] shrink-0 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* 2. Small Sample Note + Optional History Toggle */}
      {gamesOut === 0 ? (
        <p className="text-[11px] text-slate-400 leading-relaxed pt-1 border-t border-white/[0.06]">
          Boost is based on projected extra usage — {absentShortName} hasn&apos;t missed a completed game yet this season.
        </p>
      ) : (
        <div className="space-y-2.5 pt-2.5 border-t border-white/[0.06]">
          {/* Section Title Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-slate-300">
              <span className="font-semibold text-white">
                {opp.name} without {absentShortName}
              </span>{' '}
              <span className="text-slate-400">({gamesPlayedText})</span>
            </div>
            {isSmallSample && (
              <button
                type="button"
                onClick={() => setShowHistory(prev => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
              >
                <span>
                  {showHistory
                    ? `Hide ${gamesOut}-game history`
                    : `View ${gamesOut}-game history`}
                </span>
                <ChevronDown
                  className={cn(
                    'h-3.5 w-3.5 transition-transform duration-150',
                    showHistory && 'rotate-180'
                  )}
                />
              </button>
            )}
          </div>

          {/* Inline Small-Sample Explanation */}
          {isSmallSample && (
            <p className="text-[11px] text-slate-400 leading-snug">
              Small sample size ({gamesOut} {gamesOut === 1 ? 'game' : 'games'}) — boost is based on projected extra usage, not past splits.
            </p>
          )}

          {/* 3. Stat Comparison (Featured Market Stat + Compact Secondary Stats) */}
          {showHistory && focusSplit && (
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)] gap-2.5 items-stretch">
              {/* Featured Primary Stat (e.g. PTS) */}
              <div className="rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2.5 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-white">
                    {focusSplit.category}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    w/o {absentShortName}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-bold font-mono text-white tabular-nums leading-none">
                    {formatOneDec(focusSplit.withoutAvg)}
                  </span>
                  <span
                    className={cn(
                      'text-xs font-mono font-semibold tabular-nums',
                      deltaColor(focusSplit.delta)
                    )}
                  >
                    {formatDelta(focusSplit.delta)}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                  vs. {formatOneDec(featuredBaseline)} avg
                </div>
              </div>

              {/* Compact Secondary Stats (MIN, AST, REB) */}
              <div className="grid grid-cols-3 gap-2">
                {secondaryItems.map(item => (
                  <div
                    key={item.key}
                    className="rounded-lg bg-white/[0.02] px-2.5 py-2 flex flex-col justify-between"
                  >
                    <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      {item.label}
                    </span>
                    <div className="mt-1 text-base font-semibold font-mono text-slate-200 tabular-nums leading-none">
                      {formatOneDec(item.withoutVal)}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-500 tabular-nums leading-tight">
                      <span>vs. {formatOneDec(item.baselineVal)}</span>{' '}
                      <span className={cn('font-mono', deltaColor(item.delta))}>
                        ({formatDelta(item.delta)})
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. Line Comparison Reality Check (Only shown once sample >= 3 games) */}
      {lineDiff !== null && typeof line === 'number' && focusSplit && focusSplit.withoutAvg !== null && (
        <div
          className={cn(
            'flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium tabular-nums',
            lineDiff >= 1.5
              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
              : lineDiff <= -1.5
                ? 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                : 'border-white/10 bg-white/[0.03] text-slate-300'
          )}
        >
          {lineDiff >= 1.5 ? (
            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>
            Line {line} vs. {formatOneDec(focusSplit.withoutAvg)} without {absentShortName} ({formatDelta(lineDiff)}){' '}
            {lineDiff >= 1.5
              ? '— line may still be soft'
              : lineDiff <= -1.5
                ? '— book may have already adjusted'
                : '— right near average'}
          </span>
        </div>
      )}
    </div>
  );
}

export function OpportunityBadge({
  opp,
  marketKey,
  line,
  isOpen,
  onToggle,
}: {
  opp: BeneficiaryOpportunity;
  marketKey?: string;
  line?: number;
  isOpen: boolean;
  onToggle: (e: React.MouseEvent) => void;
}) {
  const resolved = resolveDisplayTier(opp, marketKey, line);
  const styles = getTierStyles(resolved.tier);
  const relevantCat = marketKeyToOpportunityCategory(marketKey);
  const catLabel = relevantCat && opp.categories.includes(relevantCat)
    ? relevantCat
    : opp.categories.join('/');

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      title={`${resolved.label}: ${buildAbsenceHeadline(opp, relevantCat || opp.primaryCategory)}`}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] sm:text-[10px] font-medium sm:font-semibold leading-tight whitespace-nowrap transition-colors shrink-0',
        styles.pill,
        isOpen && 'ring-1 ring-white/30'
      )}
    >
      {opp.isWatchOnly ? (
        <Clock className="h-2.5 w-2.5 shrink-0" />
      ) : (
        <TrendingUp className="h-2.5 w-2.5 shrink-0" />
      )}
      <span>
        {resolved.label}: {catLabel}
      </span>
    </button>
  );
}

function formatAbsenceListSentence(opp: BeneficiaryOpportunity): string {
  const names = opp.triggers.map(t => t.name);
  if (names.length === 0) return 'Key teammates are out.';
  const verb = opp.isWatchOnly
    ? names.length === 1 ? 'is questionable' : 'are questionable'
    : names.length === 1 ? 'is out' : 'are out';
  if (names.length === 1) return `Because ${names[0]} ${verb}.`;
  if (names.length === 2) return `Because ${names[0]} and ${names[1]} ${verb}.`;
  const last = names[names.length - 1];
  return `Because ${names.slice(0, -1).join(', ')}, and ${last} ${verb}.`;
}

export function TeamOpportunityStrip({
  gameId,
  awayTeam,
  homeTeam,
  awayLogo,
  homeLogo,
}: {
  gameId?: string;
  awayTeam: string;
  homeTeam: string;
  awayLogo?: string;
  homeLogo?: string;
}) {
  const [reports, setReports] = useState<TeamOpportunityReport[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [activeTeamId, setActiveTeamId] = useState<string | null>(null);
  const [selectedOpp, setSelectedOpp] = useState<string | null>(null);
  const [showAllByTeam, setShowAllByTeam] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    setLoaded(false);
    setSelectedOpp(null);
    setActiveTeamId(null);
    setShowAllByTeam({});
    fetchNbaOpportunity(awayTeam, homeTeam)
      .then(res => {
        if (!active) return;
        const meaningful = (res.teamReports as TeamOpportunityReport[]).filter(
          (r: TeamOpportunityReport) => r.keyAbsences.length > 0 || r.watchlistAbsences.length > 0
        );
        setReports(meaningful);
        setActiveTeamId(meaningful[0]?.teamId || null);
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [awayTeam, homeTeam]);

  if (!loaded || reports.length === 0) return null;

  const getTeamLogoForReport = (report: TeamOpportunityReport): string | undefined => {
    const rName = report.teamName.toLowerCase().replace(/[^a-z0-9]/g, '');
    const aName = awayTeam.toLowerCase().replace(/[^a-z0-9]/g, '');
    const hName = homeTeam.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (awayLogo && (rName === aName || rName.includes(aName) || aName.includes(rName))) return awayLogo;
    if (homeLogo && (rName === hName || rName.includes(hName) || hName.includes(rName))) return homeLogo;
    return undefined;
  };

  const getTeamShortLabel = (teamName: string): string => {
    const parts = teamName.trim().split(/\s+/);
    return parts.length > 1 ? parts[parts.length - 1] : teamName;
  };

  const headerSubtext = reports
    .map(r => {
      const outCount = r.keyAbsences.length;
      const gtdCount = r.watchlistAbsences.length;
      const parts: string[] = [];
      if (outCount > 0) parts.push(`${outCount} out`);
      if (gtdCount > 0) parts.push(`${gtdCount} GTD`);
      return `${r.teamName} · ${parts.join(', ')}`;
    })
    .join('  /  ');

  const activeReport =
    reports.find(r => r.teamId === activeTeamId) || reports[0];

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(prev => !prev)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.03] transition-colors"
      >
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white">Injuries</div>
          <p className="text-xs text-slate-400 tabular-nums truncate">
            {headerSubtext}
          </p>
        </div>
        <ChevronDown
          className={cn(
            'h-4 w-4 text-slate-400 transition-transform duration-150 shrink-0',
            expanded && 'rotate-180'
          )}
        />
      </button>

      {expanded && activeReport && (
        <div className="border-t border-white/10">
          {/* One tab per team with logo */}
          <div className="flex items-center gap-1 border-b border-white/[0.06] px-4 py-2 overflow-x-auto no-scrollbar">
            {reports.map(r => {
              const isSelected = r.teamId === activeReport.teamId;
              const logo = getTeamLogoForReport(r);
              const outCount = r.keyAbsences.length;
              const gtdCount = r.watchlistAbsences.length;
              const countText = [
                outCount > 0 ? `${outCount} out` : '',
                gtdCount > 0 ? `${gtdCount} GTD` : '',
              ]
                .filter(Boolean)
                .join(', ');

              return (
                <button
                  key={r.teamId}
                  type="button"
                  onClick={() => {
                    setActiveTeamId(r.teamId);
                    setSelectedOpp(null);
                  }}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors shrink-0',
                    isSelected
                      ? 'bg-white/[0.08] text-white'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                  )}
                >
                  {logo && (
                    <img
                      src={logo}
                      alt=""
                      className="h-4 w-4 object-contain shrink-0"
                    />
                  )}
                  <span>{getTeamShortLabel(r.teamName)}</span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {countText}
                  </span>
                </button>
              );
            })}
          </div>

          {[activeReport].map(report => {
            const allAbsences = [...report.keyAbsences, ...report.watchlistAbsences];

            // Real historical minutes deltas first (biggest first); null values stay unranked after
            const sortedBeneficiaries = [...report.beneficiaries].sort((a, b) => {
              const aHas =
                a.minutesSplit.gamesWithout >= 1 &&
                a.minutesSplit.delta !== null &&
                Number.isFinite(a.minutesSplit.delta);
              const bHas =
                b.minutesSplit.gamesWithout >= 1 &&
                b.minutesSplit.delta !== null &&
                Number.isFinite(b.minutesSplit.delta);
              if (aHas && !bHas) return -1;
              if (!aHas && bHas) return 1;
              if (aHas && bHas) {
                return (b.minutesSplit.delta as number) - (a.minutesSplit.delta as number);
              }
              return 0;
            });

            const showAll = Boolean(showAllByTeam[report.teamId]);
            const visibleBeneficiaries = showAll
              ? sortedBeneficiaries
              : sortedBeneficiaries.slice(0, 4);
            const hiddenCount = sortedBeneficiaries.length - visibleBeneficiaries.length;

            return (
              <div key={report.teamId} className="px-4 py-4">

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-0 md:divide-x md:divide-white/[0.06]">
                  {/* Left: Out */}
                  <section className="md:pr-5 min-w-0">
                    <h4 className="text-[11px] font-medium uppercase tracking-wider text-slate-500 pb-2">
                      Out
                    </h4>
                    <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                      {allAbsences.map(abs => (
                        <div
                          key={abs.athleteId}
                          className="py-2.5 flex items-baseline justify-between gap-2"
                        >
                          <div className="min-w-0 text-sm text-white truncate">
                            <span className="font-medium">{abs.name}</span>
                            {abs.position && (
                              <span className="ml-2 text-xs text-slate-500">{abs.position}</span>
                            )}
                          </div>
                          {!abs.isConfirmedOut && (
                            <span className="text-xs text-slate-400 shrink-0">GTD</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Right: Expected boost */}
                  <section className="md:pl-5 min-w-0">
                    <h4 className="text-[11px] font-medium uppercase tracking-wider text-slate-500 pb-2">
                      Expected boost
                    </h4>
                    {sortedBeneficiaries.length === 0 ? (
                      <div className="border-t border-white/[0.06] py-2.5 text-xs text-slate-500">
                        No qualifying players
                      </div>
                    ) : (
                      <>
                        <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                          {visibleBeneficiaries.map(b => {
                            const rowKey = `${report.teamId}-${b.athleteId}`;
                            const isOpen = selectedOpp === rowKey;
                            const hasMinDelta =
                              b.minutesSplit.gamesWithout >= 1 &&
                              b.minutesSplit.delta !== null &&
                              Number.isFinite(b.minutesSplit.delta);
                            const minDelta = hasMinDelta ? (b.minutesSplit.delta as number) : null;
                            const shortSource = getShortPlayerName(b.splitSourceLabel);
                            const propsHref = `/player-props?${new URLSearchParams({
                              sport: 'NBA',
                              ...(gameId ? { gameId } : {}),
                              awayTeam,
                              homeTeam,
                              player: b.name,
                            }).toString()}`;

                            const compRows = [
                              {
                                label: 'Minutes',
                                inVal: b.minutesSplit.withMpg ?? b.minutesSplit.seasonMpg,
                                outVal: b.minutesSplit.withoutMpg,
                                delta: b.minutesSplit.delta,
                              },
                              ...b.splits.map(sp => ({
                                label:
                                  sp.category === 'PTS'
                                    ? 'Points'
                                    : sp.category === 'AST'
                                      ? 'Assists'
                                      : 'Rebounds',
                                inVal: sp.withAvg ?? sp.seasonAvg,
                                outVal: sp.withoutAvg,
                                delta: sp.delta,
                              })),
                            ];

                            return (
                              <div key={b.athleteId}>
                                <div className="group/opp-row w-full py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors">
                                  <div className="min-w-0 flex items-center gap-2 text-sm text-white">
                                    <Link
                                      href={propsHref}
                                      title={`View ${b.name} props for this game`}
                                      className="inline-flex items-center gap-1 min-w-0 font-medium text-white hover:text-indigo-300 hover:underline underline-offset-2 decoration-indigo-400/70 transition-colors"
                                    >
                                      <span className="truncate">{b.name}</span>
                                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-500 group-hover/opp-row:text-indigo-400 transition-colors" />
                                    </Link>
                                    {b.position && (
                                      <span className="text-xs text-slate-500 shrink-0">
                                        {b.position}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedOpp(isOpen ? null : rowKey)}
                                    aria-expanded={isOpen}
                                    aria-label={`Toggle split chart for ${b.name}`}
                                    className="flex-1 flex items-center justify-end gap-2 text-right min-w-[60px] py-0.5"
                                  >
                                    {minDelta !== null && (
                                      <span
                                        className={cn(
                                          'text-sm font-mono font-medium tabular-nums shrink-0',
                                          minDelta > 0 ? 'text-emerald-400' : 'text-slate-400'
                                        )}
                                      >
                                        {formatDelta(minDelta)} min
                                      </span>
                                    )}
                                    <ChevronDown
                                      className={cn(
                                        'h-3.5 w-3.5 text-slate-500 transition-transform duration-150 shrink-0',
                                        isOpen && 'rotate-180 text-slate-300'
                                      )}
                                    />
                                  </button>
                                </div>

                                {/* Inline In vs. Out Comparison Chart directly under this row */}
                                {isOpen && (
                                  <div className="pb-3.5 pt-1 space-y-2.5 text-xs text-slate-400 leading-relaxed">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <p className="text-slate-300">
                                        {formatAbsenceListSentence(b)}
                                      </p>
                                      <Link
                                        href={propsHref}
                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-400 hover:text-indigo-300 hover:underline underline-offset-2 shrink-0 transition-colors"
                                      >
                                        <span>View props</span>
                                        <ArrowUpRight className="h-3 w-3" />
                                      </Link>
                                    </div>

                                    {b.sampleGamesWithout === 0 ? (
                                      <p>
                                        This is a projection. There are no past completed games without {shortSource} this season to compare against.
                                      </p>
                                    ) : (
                                      <div className="space-y-2">
                                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                                          <span>
                                            With vs. without {shortSource} ({b.sampleGamesWithout}{' '}
                                            {b.sampleGamesWithout === 1 ? 'game' : 'games'} out)
                                          </span>
                                          <span className="flex items-center gap-3 shrink-0">
                                            <span className="inline-flex items-center gap-1">
                                              <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                                              In
                                            </span>
                                            <span className="inline-flex items-center gap-1">
                                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                              Out
                                            </span>
                                          </span>
                                        </div>

                                        <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                                          {compRows.map(row => {
                                            const maxVal = Math.max(
                                              0.1,
                                              row.inVal || 0,
                                              row.outVal || 0
                                            );
                                            const inPct = Math.max(
                                              4,
                                              ((row.inVal || 0) / maxVal) * 100
                                            );
                                            const outPct = Math.max(
                                              4,
                                              ((row.outVal || 0) / maxVal) * 100
                                            );
                                            const diff = row.delta ?? 0;
                                            const isPos = diff > 0;
                                            const isNeg = diff < 0;

                                            return (
                                              <div key={row.label} className="py-2 space-y-1.5">
                                                <div className="flex items-baseline justify-between gap-2 tabular-nums">
                                                  <span className="text-slate-300 font-medium">
                                                    {row.label}
                                                  </span>
                                                  <div className="flex items-baseline gap-2 font-mono">
                                                    <span className="text-slate-400">
                                                      {formatOneDec(row.inVal)}
                                                    </span>
                                                    <span className="text-slate-600">→</span>
                                                    <span className="text-white font-semibold">
                                                      {formatOneDec(row.outVal)}
                                                    </span>
                                                    <span
                                                      className={cn(
                                                        'min-w-[40px] text-right font-semibold',
                                                        isPos
                                                          ? 'text-emerald-400'
                                                          : isNeg
                                                            ? 'text-rose-400'
                                                            : 'text-slate-500'
                                                      )}
                                                    >
                                                      {formatDelta(row.delta)}
                                                    </span>
                                                  </div>
                                                </div>

                                                {/* Side-by-side comparison bars */}
                                                <div className="space-y-1">
                                                  <div className="h-1 w-full rounded-full bg-white/[0.04] overflow-hidden">
                                                    <div
                                                      className="h-full rounded-full bg-slate-500/80"
                                                      style={{ width: `${inPct}%` }}
                                                    />
                                                  </div>
                                                  <div className="h-1 w-full rounded-full bg-white/[0.04] overflow-hidden">
                                                    <div
                                                      className={cn(
                                                        'h-full rounded-full',
                                                        isPos
                                                          ? 'bg-emerald-400'
                                                          : isNeg
                                                            ? 'bg-rose-400/80'
                                                            : 'bg-slate-400'
                                                      )}
                                                      style={{ width: `${outPct}%` }}
                                                    />
                                                  </div>
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {sortedBeneficiaries.length > 4 && (
                          <button
                            type="button"
                            onClick={() =>
                              setShowAllByTeam(prev => ({
                                ...prev,
                                [report.teamId]: !showAll,
                              }))
                            }
                            className="mt-2.5 text-xs font-medium text-slate-400 hover:text-white transition-colors"
                          >
                            {showAll ? 'Show less' : `Show all (${hiddenCount} more)`}
                          </button>
                        )}
                      </>
                    )}
                  </section>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
