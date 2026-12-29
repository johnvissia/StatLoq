'use client';

import { useEffect, useState, useMemo } from 'react';
import {
    Loader2,
    Check,
    X,
    Calendar as CalendarIcon,
    Lock,
    Search,
    LayoutGrid,
    ListFilter,
    Clock,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { fetchAllTeamLogos } from '@/lib/espn';
import { findTeamLogo, normalizeLogoKey } from '@/lib/prop-shared';
import { useRetroLogos } from '@/context/RetroLogosContext';
import { nbaTeamNameToAbbreviation } from '@/lib/nba-data';
import type { DateRange } from 'react-day-picker';

interface GradedPrediction {
    id: string;
    gameId: string;
    sport: string;
    homeTeam: string;
    awayTeam: string;
    startTime: string;
    marketSpread: number;
    spreadSource?: string;
    projectedSpread: number;
    recommendedSide: string;
    betSignal: string;
    actualScore: { home: number; away: number };
    actualSpread: number;
    correct: boolean;
    status: string;
    isFrozen?: boolean;
    frozenAt?: string;
    snapshotTime?: string;
    updatedAt?: string;
}

const SPORTS_ORDER = ['ALL', 'NFL', 'NBA', 'MLB', 'UCL', 'EPL', 'NCAAM'] as const;

const NFL_TEAM_ABBR: Record<string, string> = {
    'arizona cardinals': 'ARI', 'atlanta falcons': 'ATL', 'baltimore ravens': 'BAL',
    'buffalo bills': 'BUF', 'carolina panthers': 'CAR', 'chicago bears': 'CHI',
    'cincinnati bengals': 'CIN', 'cleveland browns': 'CLE', 'dallas cowboys': 'DAL',
    'denver broncos': 'DEN', 'detroit lions': 'DET', 'green bay packers': 'GB',
    'houston texans': 'HOU', 'indianapolis colts': 'IND', 'jacksonville jaguars': 'JAX',
    'kansas city chiefs': 'KC', 'las vegas raiders': 'LV', 'los angeles chargers': 'LAC',
    'los angeles rams': 'LAR', 'miami dolphins': 'MIA', 'minnesota vikings': 'MIN',
    'new england patriots': 'NE', 'new orleans saints': 'NO', 'new york giants': 'NYG',
    'new york jets': 'NYJ', 'philadelphia eagles': 'PHI', 'pittsburgh steelers': 'PIT',
    'san francisco 49ers': 'SF', 'seattle seahawks': 'SEA', 'tampa bay buccaneers': 'TB',
    'tennessee titans': 'TEN', 'washington commanders': 'WAS',
};

const getDateString = (d: Date) => d.toLocaleDateString('en-CA');
const getTodayDateStr = () => getDateString(new Date());
const getYesterdayDateStr = () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return getDateString(d);
};

function getShortAbbr(teamName: string, sport: string): string {
    const key = (teamName || '').trim().toLowerCase();
    const s = (sport || '').toUpperCase();
    if (s === 'NBA') {
        const mapped = (nbaTeamNameToAbbreviation as Record<string, string>)[teamName] ||
            Object.entries(nbaTeamNameToAbbreviation).find(([k]) => k.toLowerCase() === key)?.[1];
        if (mapped) return mapped;
    }
    if (s === 'NFL' && NFL_TEAM_ABBR[key]) return NFL_TEAM_ABBR[key];
    const parts = (teamName || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '';
    if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
    return parts[parts.length - 1].slice(0, 3).toUpperCase();
}

function formatSpreadNum(val: number): string {
    if (!Number.isFinite(val)) return '—';
    if (val === 0) return 'EVEN';
    const num = Number.isInteger(val) ? String(val) : val.toFixed(1);
    return val > 0 ? `+${num}` : num;
}

function isNoPlayPrediction(p: GradedPrediction): boolean {
    const sig = (p.betSignal || '').trim().toUpperCase();
    const rec = (p.recommendedSide || '').trim().toUpperCase();
    return (
        !rec ||
        rec === 'NO PLAY' ||
        rec === 'PASS' ||
        sig === '' ||
        sig.includes('NO PLAY') ||
        sig.includes('PASS') ||
        sig === 'NONE'
    );
}

export default function AccuracyPage() {
    const { getTeamLogo } = useRetroLogos();
    const [logoIndex, setLogoIndex] = useState<Map<string, string>>(new Map());
    const [predictions, setPredictions] = useState<GradedPrediction[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedSport, setSelectedSport] = useState<string>('ALL');
    const [activeTab, setActiveTab] = useState('ALL');
    const [searchQuery, setSearchQuery] = useState('');
    const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');

    const [selectedDateFilter, setSelectedDateFilter] = useState<'LAST_5_DAYS' | 'TODAY' | 'YESTERDAY' | 'RANGE' | 'ALL'>('LAST_5_DAYS');
    const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
    const [isCalendarOpen, setIsCalendarOpen] = useState(false);

    useEffect(() => {
        fetchAllTeamLogos()
            .then(logosMap => {
                const idx = new Map<string, string>();
                for (const [name, url] of Object.entries(logosMap || {})) {
                    if (url) idx.set(normalizeLogoKey(name), url);
                }
                setLogoIndex(idx);
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        fetch('/api/accuracy-data?limit=500')
            .then(res => {
                if (!res.ok) throw new Error('Failed to fetch predictions');
                return res.json();
            })
            .then(({ predictions: data }) => {
                if (!cancelled) setPredictions((data || []) as GradedPrediction[]);
            })
            .catch(e => {
                console.error('[AccuracyPage] fetch error:', e);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const dateFilteredPredictions = useMemo(() => {
        const now = Date.now();
        const fiveDaysAgo = now - 5 * 24 * 60 * 60 * 1000;

        return predictions.filter(p => {
            if (p.status === 'pending' && p.startTime) {
                const timeUntil = new Date(p.startTime).getTime() - now;
                if (timeUntil > 36 * 3600 * 1000) return false;
            }

            const timeVal = p.startTime || p.snapshotTime || p.updatedAt;
            if (!timeVal) return true;
            const pTime = new Date(timeVal).getTime();

            if (selectedDateFilter === 'LAST_5_DAYS') return pTime >= fiveDaysAgo;
            if (selectedDateFilter === 'TODAY') return new Date(timeVal).toLocaleDateString('en-CA') === getTodayDateStr();
            if (selectedDateFilter === 'YESTERDAY') return new Date(timeVal).toLocaleDateString('en-CA') === getYesterdayDateStr();
            if (selectedDateFilter === 'RANGE' && dateRange?.from) {
                const fromTime = new Date(dateRange.from).setHours(0, 0, 0, 0);
                const toTime = dateRange.to
                    ? new Date(dateRange.to).setHours(23, 59, 59, 999)
                    : new Date(dateRange.from).setHours(23, 59, 59, 999);
                return pTime >= fromTime && pTime <= toTime;
            }
            return true;
        });
    }, [predictions, selectedDateFilter, dateRange]);

    const sportFilteredPredictions = useMemo(
        () =>
            selectedSport === 'ALL'
                ? dateFilteredPredictions
                : dateFilteredPredictions.filter(p => (p.sport || '').toUpperCase() === selectedSport),
        [dateFilteredPredictions, selectedSport]
    );

    const filteredPredictions = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return sportFilteredPredictions.filter(p => {
            const matchesSignal =
                activeTab === 'ALL'
                    ? true
                    : activeTab === 'NO PLAY'
                      ? isNoPlayPrediction(p)
                      : !isNoPlayPrediction(p) &&
                        (p.betSignal?.toUpperCase() || '').includes(activeTab.replace(' VALUE', ''));
            if (!matchesSignal) return false;
            if (!q) return true;
            return (
                (p.homeTeam?.toLowerCase().includes(q) ?? false) ||
                (p.awayTeam?.toLowerCase().includes(q) ?? false) ||
                (p.recommendedSide?.toLowerCase().includes(q) ?? false) ||
                (p.sport?.toLowerCase().includes(q) ?? false)
            );
        });
    }, [sportFilteredPredictions, activeTab, searchQuery]);

    const stats = useMemo(() => {
        const graded = filteredPredictions.filter(
            p =>
                p.status === 'graded' &&
                !isNoPlayPrediction(p) &&
                typeof p.correct === 'boolean'
        );
        const wins = graded.filter(p => p.correct === true).length;
        const losses = graded.length - wins;
        const winRate = graded.length > 0 ? (wins / graded.length) * 100 : 0;

        const bySport = new Map<string, number>();
        for (const p of graded) {
            const s = (p.sport || '').toUpperCase();
            if (!s) continue;
            bySport.set(s, (bySport.get(s) || 0) + 1);
        }
        const breakdown = Array.from(bySport.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([s, n]) => `${n} ${s}`)
            .join(' · ');

        return {
            total: graded.length,
            wins,
            losses,
            winRate,
            winPct: graded.length > 0 ? (wins / graded.length) * 100 : 0,
            lossPct: graded.length > 0 ? (losses / graded.length) * 100 : 0,
            breakdown,
        };
    }, [filteredPredictions]);

    const getMascot = (fullName: string) => {
        if (!fullName) return '';
        if (fullName.includes('Red Sox')) return 'Red Sox';
        if (fullName.includes('White Sox')) return 'White Sox';
        if (fullName.includes('Blue Jays')) return 'Blue Jays';
        if (fullName.includes('Trail Blazers')) return 'Trail Blazers';
        if (fullName.includes('Golden Knights')) return 'Golden Knights';
        if (fullName.includes('Diamondbacks')) return 'D-Backs';
        if (fullName.includes('Real Madrid')) return 'Real Madrid';
        if (fullName.includes('Manchester City')) return 'Man City';
        if (fullName.includes('Paris Saint-Germain')) return 'PSG';
        if (fullName.includes('Borussia Dortmund')) return 'Dortmund';
        if (fullName.includes('Aston Villa')) return 'Aston Villa';
        const parts = fullName.trim().split(' ');
        return parts[parts.length - 1];
    };

    const getEdgeInfo = (p: GradedPrediction) => {
        const isMlb = p.sport?.toUpperCase() === 'MLB';
        const isSoccer = p.sport?.toUpperCase() === 'UCL' || p.sport?.toUpperCase() === 'EPL';
        const unit = isMlb ? 'runs' : isSoccer ? 'goals' : 'pts';
        const diff = Math.abs((p.projectedSpread ?? 0) - (p.marketSpread ?? 0));
        return { diff, unit };
    };

    const formatGameDate = (timeStr: string) => {
        try {
            const d = new Date(timeStr);
            const now = new Date();
            if (d.toLocaleDateString('en-CA') === now.toLocaleDateString('en-CA')) return 'Today';
            return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        } catch {
            return '';
        }
    };

    const resolveLogo = (teamName: string, sport: string): string => {
        const found = findTeamLogo(teamName, logoIndex);
        return getTeamLogo(teamName, sport, found);
    };

    const renderSignalPill = (signal: string) => {
        const s = signal?.toUpperCase() || 'NO PLAY';
        if (s.includes('ELITE')) {
            return (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-indigo-500/15 border border-indigo-400/30 text-indigo-300">
                    Elite Value
                </span>
            );
        }
        if (s.includes('STRONG')) {
            return (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
                    Strong Value
                </span>
            );
        }
        if (s.includes('PLAYABLE')) {
            return (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-amber-500/15 border border-amber-400/30 text-amber-300">
                    Playable
                </span>
            );
        }
        return (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-slate-800/70 border border-slate-700/60 text-slate-400">
                No Play
            </span>
        );
    };

    const renderResultPill = (p: GradedPrediction, isNoPlay: boolean, isLocked: boolean) => {
        if (p.status === 'graded') {
            if (isNoPlay || typeof p.correct !== 'boolean') {
                return (
                    <span className="inline-flex items-center justify-center min-w-[74px] gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold uppercase tracking-wide bg-slate-800/60 border border-slate-700/60 text-slate-400">
                        Final
                    </span>
                );
            }
            return p.correct ? (
                <span className="inline-flex items-center justify-center min-w-[74px] gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold uppercase tracking-wide bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                    <Check className="w-3 h-3" strokeWidth={2.5} />
                    Win
                </span>
            ) : (
                <span className="inline-flex items-center justify-center min-w-[74px] gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold uppercase tracking-wide bg-rose-500/15 border border-rose-500/30 text-rose-300">
                    <X className="w-3 h-3" strokeWidth={2.5} />
                    Loss
                </span>
            );
        }
        if (isLocked) {
            return (
                <span className="inline-flex items-center justify-center min-w-[74px] gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold uppercase tracking-wide bg-slate-800/70 border border-slate-700/60 text-slate-300">
                    <Lock className="w-3 h-3" />
                    Live
                </span>
            );
        }
        return (
            <span className="inline-flex items-center justify-center min-w-[74px] gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold uppercase tracking-wide bg-slate-800/50 border border-slate-700/50 text-slate-400">
                <Clock className="w-3 h-3" />
                Pending
            </span>
        );
    };

    const formatFinalScore = (p: GradedPrediction) => {
        if (p.status !== 'graded' || !p.actualScore) return null;
        const { away, home } = p.actualScore;
        const winnerName = away > home ? p.awayTeam : home > away ? p.homeTeam : '';
        const winnerAbbr = winnerName ? getShortAbbr(winnerName, p.sport) : '';
        return `${away} – ${home}${winnerAbbr ? ` ${winnerAbbr}` : ''}`;
    };

    const activePillClass =
        'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300';
    const inactivePillClass =
        'bg-[#0f161f] border border-slate-800/90 text-slate-400 hover:text-slate-100 hover:border-slate-700';

    return (
        <div className="w-full max-w-7xl mx-auto px-2.5 py-3 sm:px-6 sm:py-6 md:py-8 space-y-4 sm:space-y-6">
            {/* Top Row: Title on Left | 3 KPI Cards on Right */}
            <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6 pb-4 sm:pb-6 border-b border-slate-800/70">
                <div className="space-y-1 min-w-0">
                    <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white">
                        Track Record
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-400">
                        Model accuracy &amp; tracked picks graded against closing lines and final scores.
                    </p>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:gap-3 w-full lg:w-auto lg:min-w-[540px]">
                    {/* Card 1: Settled Games */}
                    <div className="rounded-xl border border-slate-800/80 bg-[#0f161f] px-2.5 py-2.5 sm:px-4 sm:py-4 flex flex-col justify-between min-w-0 sm:min-h-[112px]">
                        <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                            Settled
                            <span className="hidden sm:inline"> Games</span>
                        </div>
                        <div className="mt-1 min-w-0">
                            <div className="text-lg sm:text-3xl font-bold text-white tabular-nums leading-tight">
                                {stats.total}
                            </div>
                            <div className="text-[10px] sm:text-[11px] text-slate-400 tabular-nums mt-1 truncate">
                                {stats.breakdown || 'No picks'}
                            </div>
                        </div>
                    </div>

                    {/* Card 2: Record (W-L) */}
                    <div className="rounded-xl border border-slate-800/80 bg-[#0f161f] px-2.5 py-2.5 sm:px-4 sm:py-4 flex flex-col justify-between min-w-0 sm:min-h-[112px]">
                        <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                            Record
                            <span className="hidden sm:inline"> (W–L)</span>
                        </div>
                        <div className="mt-1 min-w-0">
                            <div className="text-lg sm:text-3xl font-bold text-white tabular-nums leading-tight whitespace-nowrap">
                                {stats.wins}
                                <span className="text-slate-500 font-normal mx-0.5 sm:mx-1">–</span>
                                {stats.losses}
                            </div>
                            <div className="flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-[11px] font-medium tabular-nums mt-1 whitespace-nowrap">
                                <span className="text-emerald-400">{stats.wins}W</span>
                                <span className="text-rose-400">{stats.losses}L</span>
                            </div>
                        </div>
                        <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800/80 overflow-hidden flex gap-0.5">
                            {stats.total > 0 && (
                                <>
                                    <div
                                        className="h-full bg-emerald-400 rounded-l-full transition-all"
                                        style={{ width: `${stats.winPct}%` }}
                                    />
                                    <div
                                        className="h-full bg-rose-400 rounded-r-full transition-all"
                                        style={{ width: `${stats.lossPct}%` }}
                                    />
                                </>
                            )}
                        </div>
                    </div>

                    {/* Card 3: Win Rate */}
                    <div className="rounded-xl border border-slate-800/80 bg-[#0f161f] px-2.5 py-2.5 sm:px-4 sm:py-4 flex flex-col justify-between min-w-0 sm:min-h-[112px]">
                        <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                            Win Rate
                        </div>
                        <div className="mt-1 min-w-0">
                            <div className="text-lg sm:text-3xl font-bold text-white tabular-nums leading-tight whitespace-nowrap">
                                {stats.winRate.toFixed(1)}%
                            </div>
                            <div className="text-[10px] sm:text-[11px] text-slate-400 mt-1 truncate">
                                52.4% BE<span className="hidden sm:inline"> at -110</span>
                            </div>
                        </div>
                        <div className="relative mt-2 h-1.5 w-full rounded-full bg-slate-800/80">
                            <div
                                className={`h-full rounded-full transition-all ${
                                    stats.winRate >= 52.4 ? 'bg-emerald-400' : 'bg-emerald-500/45'
                                }`}
                                style={{ width: `${Math.min(100, Math.max(0, stats.winRate))}%` }}
                            />
                            <span
                                className="absolute -top-1 bottom-[-4px] w-px bg-slate-400/80"
                                style={{ left: '52.4%' }}
                                title="52.4% breakeven"
                            />
                        </div>
                    </div>
                </div>
            </header>

            {/* Pill Filters */}
            <div className="space-y-2.5 sm:space-y-3">
                {/* Row 1: Date Pills + Search */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                    <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap pb-0.5 sm:pb-0">
                        {([
                            { id: 'LAST_5_DAYS', label: 'Last 5 Days' },
                            { id: 'TODAY', label: 'Today' },
                            { id: 'YESTERDAY', label: 'Yesterday' },
                            { id: 'ALL', label: 'All History' },
                        ] as const).map(opt => (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                    setSelectedDateFilter(opt.id);
                                    setDateRange(undefined);
                                }}
                                className={`h-8 px-3 sm:px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                                    selectedDateFilter === opt.id ? activePillClass : inactivePillClass
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}

                        <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
                            <PopoverTrigger asChild>
                                <button
                                    type="button"
                                    className={`inline-flex items-center gap-1.5 h-8 px-3 sm:px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                                        selectedDateFilter === 'RANGE' ? activePillClass : inactivePillClass
                                    }`}
                                >
                                    {selectedDateFilter === 'RANGE' && dateRange?.from ? (
                                        dateRange.to
                                            ? `${dateRange.from.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${dateRange.to.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
                                            : dateRange.from.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                                    ) : (
                                        'Custom Range'
                                    )}
                                    <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
                                </button>
                            </PopoverTrigger>
                            <PopoverContent
                                className="w-auto p-0 bg-[#0f161f] border-slate-800 text-white shadow-2xl"
                                align="start"
                            >
                                <Calendar
                                    mode="range"
                                    selected={dateRange}
                                    onSelect={range => {
                                        setDateRange(range);
                                        if (range?.from) setSelectedDateFilter('RANGE');
                                    }}
                                    numberOfMonths={1}
                                    initialFocus
                                />
                            </PopoverContent>
                        </Popover>
                    </div>

                    <div className="relative w-full sm:w-64 shrink-0">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                        <Input
                            type="text"
                            placeholder="Search team, pick, or league..."
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            className="h-9 pl-9 pr-8 text-xs bg-[#0f161f] border-slate-800/90 text-slate-200 placeholder:text-slate-500 rounded-lg focus-visible:ring-emerald-500/50"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        )}
                    </div>
                </div>

                {/* Row 2: Sport Pills + Value Pills + Desktop View Toggle */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-3">
                    <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap pb-0.5 sm:pb-0">
                        {SPORTS_ORDER.map(sport => {
                            const label = sport === 'ALL' ? 'All Sports' : sport;
                            const active = selectedSport === sport;
                            return (
                                <button
                                    key={sport}
                                    type="button"
                                    onClick={() => setSelectedSport(sport)}
                                    className={`h-7 px-3 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                                        active
                                            ? 'bg-slate-800 border border-slate-600 text-white'
                                            : inactivePillClass
                                    }`}
                                >
                                    {label}
                                </button>
                            );
                        })}
                    </div>

                    <div className="flex items-center gap-1.5">
                        <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap min-w-0 flex-1 pb-0.5 sm:pb-0">
                            {[
                                { value: 'ALL', label: 'All' },
                                { value: 'ELITE VALUE', label: 'Elite' },
                                { value: 'STRONG VALUE', label: 'Strong' },
                                { value: 'PLAYABLE', label: 'Playable' },
                                { value: 'NO PLAY', label: 'No Play' },
                            ].map(tab => {
                                const active = activeTab === tab.value;
                                return (
                                    <button
                                        key={tab.value}
                                        type="button"
                                        onClick={() => setActiveTab(tab.value)}
                                        className={`h-7 px-3 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                                            active
                                                ? 'bg-slate-800 border border-slate-600 text-white'
                                                : inactivePillClass
                                        }`}
                                    >
                                        {tab.label}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="hidden md:flex items-center gap-1 ml-1 shrink-0">
                            <button
                                type="button"
                                onClick={() => setViewMode('table')}
                                title="Table View"
                                aria-label="Table view"
                                className={`h-7 w-7 rounded-full inline-flex items-center justify-center border transition-colors ${
                                    viewMode === 'table'
                                        ? 'bg-slate-800 border-slate-600 text-white'
                                        : 'bg-[#0f161f] border-slate-800/90 text-slate-500 hover:text-slate-200'
                                }`}
                            >
                                <ListFilter className="w-3.5 h-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('cards')}
                                title="Cards View"
                                aria-label="Cards view"
                                className={`h-7 w-7 rounded-full inline-flex items-center justify-center border transition-colors ${
                                    viewMode === 'cards'
                                        ? 'bg-slate-800 border-slate-600 text-white'
                                        : 'bg-[#0f161f] border-slate-800/90 text-slate-500 hover:text-slate-200'
                                }`}
                            >
                                <LayoutGrid className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Card Container: Tracked Picks */}
            <section className="rounded-xl border border-slate-800/80 bg-[#0d141c] overflow-hidden">
                <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 border-b border-slate-800/80 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">
                        Tracked Picks{' '}
                        <span className="text-xs font-normal text-slate-500 tabular-nums ml-1.5">
                            {filteredPredictions.length}
                        </span>
                    </h2>
                </div>

                {loading ? (
                    <div className="py-16 text-center">
                        <Loader2 className="h-6 w-6 animate-spin mx-auto text-slate-400" />
                        <p className="text-xs text-slate-500 mt-2">Loading tracked picks...</p>
                    </div>
                ) : filteredPredictions.length === 0 ? (
                    <div className="py-14 px-6 text-center">
                        <p className="text-sm text-slate-300">No picks found</p>
                        <p className="text-xs text-slate-500 mt-1">
                            Try adjusting the date range, sport, or value filter.
                        </p>
                    </div>
                ) : (
                    <>
                        {/* Mobile (< md): Clean stacked cards with zero horizontal overflow */}
                        <div className="md:hidden divide-y divide-slate-800/60">
                            {filteredPredictions.map(p => {
                                const homeMascot = getMascot(p.homeTeam || '');
                                const awayMascot = getMascot(p.awayTeam || '');
                                const recMascot = getMascot(p.recommendedSide || '');
                                const isHomePick = p.recommendedSide === p.homeTeam;
                                const pickLine = isHomePick ? p.marketSpread : -p.marketSpread;
                                const edgeInfo = getEdgeInfo(p);
                                const timeUntilStart = p.startTime ? new Date(p.startTime).getTime() - Date.now() : Infinity;
                                const isLocked = timeUntilStart <= 15 * 60 * 1000;
                                const isNoPlay = isNoPlayPrediction(p);
                                const finalScore = formatFinalScore(p);
                                const awayLogo = resolveLogo(p.awayTeam, p.sport);
                                const homeLogo = resolveLogo(p.homeTeam, p.sport);

                                return (
                                    <div key={p.id} className="px-3.5 py-3 space-y-2">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1 space-y-0.5">
                                                <div className="text-[11px] text-slate-500">
                                                    <span className="font-medium uppercase">{p.sport || 'NFL'}</span>
                                                    <span className="mx-1.5">·</span>
                                                    <span>{formatGameDate(p.startTime)}</span>
                                                </div>
                                                <div className="flex items-center gap-1.5 text-sm font-medium text-slate-100 min-w-0">
                                                    {awayLogo && (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={awayLogo} alt="" className="w-4 h-4 object-contain shrink-0" />
                                                    )}
                                                    <span className="truncate">{awayMascot || p.awayTeam}</span>
                                                    <span className="text-slate-600 text-xs shrink-0">@</span>
                                                    {homeLogo && (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={homeLogo} alt="" className="w-4 h-4 object-contain shrink-0" />
                                                    )}
                                                    <span className="truncate">{homeMascot || p.homeTeam}</span>
                                                </div>
                                            </div>
                                            <div className="shrink-0">
                                                {renderResultPill(p, isNoPlay, isLocked)}
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                                {!isNoPlay ? (
                                                    <span className="text-sm font-semibold text-white tabular-nums whitespace-nowrap">
                                                        {recMascot || p.recommendedSide} {formatSpreadNum(pickLine)}
                                                    </span>
                                                ) : null}
                                                {renderSignalPill(isNoPlay ? 'NO PLAY' : p.betSignal)}
                                            </div>
                                            {edgeInfo.diff > 0 && (
                                                <span className="text-xs font-medium text-emerald-400 tabular-nums shrink-0">
                                                    +{edgeInfo.diff.toFixed(1)} {edgeInfo.unit}
                                                </span>
                                            )}
                                        </div>

                                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 tabular-nums">
                                            <span className="truncate">
                                                Close {homeMascot} {formatSpreadNum(p.marketSpread)} · Model {homeMascot} {formatSpreadNum(p.projectedSpread)}
                                            </span>
                                            {finalScore && (
                                                <span className="text-slate-200 font-medium shrink-0">
                                                    {finalScore}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Desktop (md+): Table or Cards */}
                        <div className="hidden md:block">
                            {viewMode === 'table' ? (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left border-collapse">
                                        <thead>
                                            <tr className="border-b border-slate-800/80 bg-[#101823]/70 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                                                <th className="py-2.5 pl-5 pr-4">Matchup</th>
                                                <th className="py-2.5 px-4">Pick &amp; Value</th>
                                                <th className="py-2.5 px-4">Closing Line</th>
                                                <th className="py-2.5 px-4">Model Proj</th>
                                                <th className="py-2.5 px-4 text-right">Edge</th>
                                                <th className="py-2.5 px-4 text-right">Final Score</th>
                                                <th className="py-2.5 pl-4 pr-5 text-right">Result</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800/60">
                                            {filteredPredictions.map(p => {
                                                const homeMascot = getMascot(p.homeTeam || '');
                                                const recMascot = getMascot(p.recommendedSide || '');
                                                const isHomePick = p.recommendedSide === p.homeTeam;
                                                const pickLine = isHomePick ? p.marketSpread : -p.marketSpread;
                                                const edgeInfo = getEdgeInfo(p);
                                                const timeUntilStart = p.startTime ? new Date(p.startTime).getTime() - Date.now() : Infinity;
                                                const isLocked = timeUntilStart <= 15 * 60 * 1000;
                                                const isNoPlay = isNoPlayPrediction(p);
                                                const finalScore = formatFinalScore(p);
                                                const awayLogo = resolveLogo(p.awayTeam, p.sport);
                                                const homeLogo = resolveLogo(p.homeTeam, p.sport);

                                                return (
                                                    <tr key={p.id} className="hover:bg-white/[0.02] transition-colors">
                                                        {/* Matchup */}
                                                        <td className="py-3.5 pl-5 pr-4 align-middle whitespace-nowrap">
                                                            <div className="text-[11px] text-slate-500">
                                                                <span className="font-medium uppercase">{p.sport || 'NFL'}</span>
                                                                <span className="mx-1.5">·</span>
                                                                <span>{formatGameDate(p.startTime)}</span>
                                                            </div>
                                                            <div className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-100">
                                                                {awayLogo && (
                                                                    // eslint-disable-next-line @next/next/no-img-element
                                                                    <img src={awayLogo} alt="" className="w-4 h-4 object-contain shrink-0" />
                                                                )}
                                                                <span>{p.awayTeam}</span>
                                                                <span className="text-slate-600 text-xs mx-0.5">@</span>
                                                                {homeLogo && (
                                                                    // eslint-disable-next-line @next/next/no-img-element
                                                                    <img src={homeLogo} alt="" className="w-4 h-4 object-contain shrink-0" />
                                                                )}
                                                                <span>{p.homeTeam}</span>
                                                            </div>
                                                        </td>

                                                        {/* Pick & Value */}
                                                        <td className="py-3.5 px-4 align-middle whitespace-nowrap">
                                                            {!isNoPlay ? (
                                                                <div className="space-y-1">
                                                                    <div className="text-sm font-semibold text-white tabular-nums">
                                                                        {recMascot || p.recommendedSide} {formatSpreadNum(pickLine)}
                                                                    </div>
                                                                    <div>{renderSignalPill(p.betSignal)}</div>
                                                                </div>
                                                            ) : (
                                                                renderSignalPill('NO PLAY')
                                                            )}
                                                        </td>

                                                        {/* Closing Line */}
                                                        <td className="py-3.5 px-4 align-middle whitespace-nowrap text-xs text-slate-300 tabular-nums">
                                                            {homeMascot} {formatSpreadNum(p.marketSpread)}
                                                        </td>

                                                        {/* Model Proj */}
                                                        <td className="py-3.5 px-4 align-middle whitespace-nowrap text-xs text-slate-300 tabular-nums">
                                                            {homeMascot} {formatSpreadNum(p.projectedSpread)}
                                                        </td>

                                                        {/* Edge */}
                                                        <td className="py-3.5 px-4 align-middle whitespace-nowrap text-right text-xs font-medium tabular-nums">
                                                            {edgeInfo.diff > 0 ? (
                                                                <span className="text-emerald-400">
                                                                    +{edgeInfo.diff.toFixed(1)} {edgeInfo.unit}
                                                                </span>
                                                            ) : (
                                                                <span className="text-slate-600">—</span>
                                                            )}
                                                        </td>

                                                        {/* Final Score */}
                                                        <td className="py-3.5 px-4 align-middle whitespace-nowrap text-right text-xs text-slate-200 tabular-nums">
                                                            {finalScore || <span className="text-slate-600">—</span>}
                                                        </td>

                                                        {/* Result */}
                                                        <td className="py-3.5 pl-4 pr-5 align-middle whitespace-nowrap text-right">
                                                            {renderResultPill(p, isNoPlay, isLocked)}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 p-4">
                                    {filteredPredictions.map(p => {
                                        const homeMascot = getMascot(p.homeTeam || '');
                                        const recMascot = getMascot(p.recommendedSide || '');
                                        const isHomePick = p.recommendedSide === p.homeTeam;
                                        const pickLine = isHomePick ? p.marketSpread : -p.marketSpread;
                                        const edgeInfo = getEdgeInfo(p);
                                        const timeUntilStart = p.startTime ? new Date(p.startTime).getTime() - Date.now() : Infinity;
                                        const isLocked = timeUntilStart <= 15 * 60 * 1000;
                                        const isNoPlay = isNoPlayPrediction(p);
                                        const finalScore = formatFinalScore(p);
                                        const awayLogo = resolveLogo(p.awayTeam, p.sport);
                                        const homeLogo = resolveLogo(p.homeTeam, p.sport);

                                        return (
                                            <div
                                                key={p.id}
                                                className="rounded-xl border border-slate-800/80 bg-[#0f161f] p-4 space-y-3"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-[11px] text-slate-500">
                                                        <span className="font-medium uppercase">{p.sport || 'NFL'}</span>
                                                        <span className="mx-1.5">·</span>
                                                        <span>{formatGameDate(p.startTime)}</span>
                                                    </span>
                                                    {renderResultPill(p, isNoPlay, isLocked)}
                                                </div>

                                                <div className="flex items-center gap-1.5 text-sm text-slate-100">
                                                    {awayLogo && (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={awayLogo} alt="" className="w-4 h-4 object-contain shrink-0" />
                                                    )}
                                                    <span className="truncate">{p.awayTeam}</span>
                                                    <span className="text-slate-600 text-xs">@</span>
                                                    {homeLogo && (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={homeLogo} alt="" className="w-4 h-4 object-contain shrink-0" />
                                                    )}
                                                    <span className="truncate">{p.homeTeam}</span>
                                                </div>

                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="text-sm font-semibold text-white tabular-nums">
                                                        {!isNoPlay
                                                            ? `${recMascot || p.recommendedSide} ${formatSpreadNum(pickLine)}`
                                                            : 'No Pick'}
                                                    </div>
                                                    {renderSignalPill(p.betSignal)}
                                                </div>

                                                <div className="pt-2 border-t border-slate-800/70 flex items-center justify-between gap-2 text-[11px] tabular-nums">
                                                    <span className="text-slate-400">
                                                        Line {homeMascot} {formatSpreadNum(p.marketSpread)} · Model {homeMascot} {formatSpreadNum(p.projectedSpread)}
                                                    </span>
                                                    {edgeInfo.diff > 0 && (
                                                        <span className="text-emerald-400 font-medium shrink-0">
                                                            +{edgeInfo.diff.toFixed(1)} {edgeInfo.unit}
                                                        </span>
                                                    )}
                                                </div>

                                                {finalScore && (
                                                    <div className="text-[11px] text-slate-400 tabular-nums">
                                                        Final: <span className="text-slate-200">{finalScore}</span>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </>
                )}
            </section>
        </div>
    );
}
