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
    Star,
    SlidersHorizontal,
    AlertTriangle,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { fetchAllTeamLogos } from '@/lib/espn';
import { findTeamLogo, normalizeLogoKey } from '@/lib/prop-shared';
import { useRetroLogos } from '@/context/RetroLogosContext';
import { useProAccess } from '@/hooks/use-pro-access';
import { nbaTeamNameToAbbreviation } from '@/lib/nba-data';
import { sportIconMap } from '@/lib/team-logos';
import { hexAlpha, resolveMatchupTeamColors } from '@/lib/team-colors';
import {
    dedupePredictions,
    extractTeamNameFromPick,
    filterValidModelPredictions,
    formatPickDisplayTeam,
    TRACK_RECORD_START_ISO,
} from '@/lib/prediction-lock';
import {
    computeTopPickMetaMap,
    hasValidMarketSpreadForGrading,
    isExcludedGradingSport,
    isTopPickSport,
} from '@/lib/top-picks';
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
    previousPick?: string;
    pickChangedReason?: string;
    pickChangeNote?: string;
    injuryChangedAt?: string;
    pickStage?: 'early_look' | 'official';
    officialLockedAt?: string | null;
    hasQuestionableInjuries?: boolean;
    questionablePlayers?: string[];
    betSignal: string;
    actualScore: { home: number; away: number };
    actualSpread: number;
    correct: boolean;
    status: string;
    isFrozen?: boolean;
    frozenAt?: string;
    snapshotTime?: string;
    updatedAt?: string;
    isTopPick?: boolean;
    topPickRank?: number | null;
    slateSize?: number;
    slateQuota?: number;
}

function resolvePickTeam(p: GradedPrediction): { team: string; isHome: boolean; line: number } {
    const cleaned = extractTeamNameFromPick(p.recommendedSide, p.homeTeam, p.awayTeam);
    let team = cleaned;
    if (!team) {
        // Recover team side for legacy spread-only strings (e.g. "+0.5") from model vs market line
        const mkt = Number(p.marketSpread);
        const proj = Number(p.projectedSpread);
        if (Number.isFinite(mkt) && Number.isFinite(proj) && mkt !== proj) {
            team = proj < mkt ? p.homeTeam : p.awayTeam;
        }
    }
    const isHome = Boolean(
        team && p.homeTeam && team.toLowerCase() === p.homeTeam.toLowerCase()
    );
    const line = isHome ? p.marketSpread : -p.marketSpread;
    return { team, isHome, line };
}

const LEAGUE_LOGO_URLS: Record<string, string> = {
    NBA: 'https://a.espncdn.com/i/teamlogos/leagues/500/nba.png',
    NFL: 'https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png',
    MLB: 'https://a.espncdn.com/i/teamlogos/leagues/500/mlb.png',
    NHL: 'https://a.espncdn.com/i/teamlogos/leagues/500/nhl.png',
    NCAAM: 'https://a.espncdn.com/i/espn/misc_logos/500/ncaa.png',
};

function renderLeagueIcon(sport: string, sizeClass = 'w-4 h-4') {
    const key = (sport || '').toUpperCase();
    const logoUrl = LEAGUE_LOGO_URLS[key];
    if (logoUrl) {
        return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={logoUrl}
                alt={key}
                className={`${sizeClass} object-contain shrink-0`}
            />
        );
    }
    if (key === 'SOCCER' || SOCCER_LEAGUES.has(key)) {
        const SoccerIcon = sportIconMap.Soccer;
        return <SoccerIcon className={`${sizeClass} text-white shrink-0`} />;
    }
    return null;
}

const SPORTS_ORDER = ['ALL', 'NFL', 'NBA', 'MLB', 'UCL', 'EPL'] as const;
const MOBILE_SPORTS_ORDER = [
    { id: 'ALL', label: 'All' },
    { id: 'NBA', label: 'NBA' },
    { id: 'NFL', label: 'NFL' },
    { id: 'SOCCER', label: 'Soccer' },
    { id: 'MLB', label: 'MLB' },
] as const;

const SOCCER_LEAGUES = new Set(['UCL', 'EPL', 'SOCCER', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1']);

function formatLeagueLabel(sport: string): string {
    const s = (sport || '').toUpperCase();
    if (s === 'UCL') return 'Champions League';
    if (s === 'EPL') return 'Premier League';
    return s || 'NFL';
}

function buildMobileCardGlowStyle(awayHex: string, homeHex: string): React.CSSProperties {
    return {
        backgroundImage: [
            `radial-gradient(ellipse 56% 110% at 14% 48%, ${hexAlpha(awayHex, 0.32)} 0%, ${hexAlpha(awayHex, 0.10)} 44%, transparent 76%)`,
            `radial-gradient(ellipse 56% 110% at 86% 48%, ${hexAlpha(homeHex, 0.32)} 0%, ${hexAlpha(homeHex, 0.10)} 44%, transparent 76%)`,
            'linear-gradient(180deg, rgba(20, 31, 36, 0.90) 0%, rgba(12, 19, 24, 0.95) 100%)',
        ].join(', '),
        boxShadow: `inset 0 1px 0 rgba(255, 255, 255, 0.10), 0 8px 24px -16px rgba(0, 0, 0, 0.85)`,
    };
}

function WinRateRing({ percentage }: { percentage: number }) {
    const size = 76;
    const strokeWidth = 6.5;
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const clamped = Math.min(100, Math.max(0, percentage));
    const offset = circumference - (clamped / 100) * circumference;

    return (
        <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
            <svg
                width={size}
                height={size}
                viewBox={`0 0 ${size} ${size}`}
                className="-rotate-90 overflow-visible"
            >
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.10)"
                    strokeWidth={strokeWidth}
                />
                {clamped > 0 && (
                    <circle
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        fill="none"
                        stroke="#2ee6c5"
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={offset}
                        style={{
                            filter: 'drop-shadow(0 0 6px rgba(46, 230, 197, 0.65))',
                            transition: 'stroke-dashoffset 0.5s ease-out',
                        }}
                    />
                )}
            </svg>
            <span className="absolute text-[17px] font-bold tracking-tight text-white tabular-nums">
                {Math.round(clamped)}%
            </span>
        </div>
    );
}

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
    const { user, isLoading: isAuthLoading } = useProAccess();
    const [logoIndex, setLogoIndex] = useState<Map<string, string>>(new Map());
    const [predictions, setPredictions] = useState<GradedPrediction[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedSport, setSelectedSport] = useState<string>('ALL');
    const [activeTab, setActiveTab] = useState('ALL');
    const [onlyTopPicks, setOnlyTopPicks] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');

    const [selectedDateFilter, setSelectedDateFilter] = useState<'LAST_5_DAYS' | 'TODAY' | 'YESTERDAY' | 'RANGE' | 'ALL'>('LAST_5_DAYS');
    const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
    const [isCalendarOpen, setIsCalendarOpen] = useState(false);
    const [selectedPrediction, setSelectedPrediction] = useState<GradedPrediction | null>(null);
    const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState(false);
    const [expandedInjuryUpdateIds, setExpandedInjuryUpdateIds] = useState<Set<string>>(() => new Set());
    const toggleInjuryUpdateNote = (id: string) => {
        setExpandedInjuryUpdateIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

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
        if (isAuthLoading) return;
        let cancelled = false;
        setLoading(true);
        (async () => {
            try {
                const token = user ? await user.getIdToken().catch(() => null) : null;
                const headers: Record<string, string> = token
                    ? { Authorization: `Bearer ${token}` }
                    : {};
                const res = await fetch('/api/accuracy-data?limit=1000', { headers });
                if (!res.ok) throw new Error('Failed to fetch predictions');
                const { predictions: data } = await res.json();
                if (!cancelled) {
                    setPredictions(
                        filterValidModelPredictions(
                            dedupePredictions((data || []) as GradedPrediction[])
                        )
                    );
                }
            } catch (e) {
                console.error('[AccuracyPage] fetch error:', e);
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [user, isAuthLoading]);

    const dateFilteredPredictions = useMemo(() => {
        const now = Date.now();
        const epochStartMs = new Date(TRACK_RECORD_START_ISO).getTime();
        const fiveDaysAgo = now - 5 * 24 * 60 * 60 * 1000;

        return predictions.filter(p => {
            // Never surface excluded college leagues (e.g. NCAAM) in Track Record
            if (isExcludedGradingSport(p.sport)) return false;
            // Track Record only shows finished/graded games (never unstarted or in-progress)
            if (p.status !== 'graded') return false;
            const homeScore = Number(p.actualScore?.home);
            const awayScore = Number(p.actualScore?.away);
            if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore)) return false;

            const timeVal = p.startTime || p.snapshotTime || p.updatedAt;
            if (!timeVal) return false;
            const pTime = new Date(timeVal).getTime();
            // Fresh Track Record policy: only include games from Dec 31, 2026 EST onward
            if (pTime < epochStartMs) return false;

            if (selectedDateFilter === 'LAST_5_DAYS') return pTime >= Math.max(fiveDaysAgo, epochStartMs);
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

    const annotatedDatePredictions = useMemo(() => {
        const metaMap = computeTopPickMetaMap(
            dateFilteredPredictions.map(p => ({
                id: String(p.id || p.gameId),
                sport: p.sport,
                startTime: p.startTime || p.snapshotTime || p.updatedAt,
                marketSpread: p.marketSpread,
                projectedSpread: p.projectedSpread,
                spreadSource: p.spreadSource,
                zScore: (p as any).zScore,
                betSignal: p.betSignal,
                recommendedSide: p.recommendedSide,
                isActionable: !isNoPlayPrediction(p) && hasValidMarketSpreadForGrading(p),
            }))
        );
        return dateFilteredPredictions.map(p => {
            const meta = metaMap.get(String(p.id || p.gameId));
            return meta
                ? {
                      ...p,
                      isTopPick: p.isTopPick !== undefined ? p.isTopPick : meta.isTopPick,
                      topPickRank: p.topPickRank !== undefined ? p.topPickRank : meta.topPickRank,
                      slateSize: p.slateSize !== undefined ? p.slateSize : meta.slateSize,
                      slateQuota: p.slateQuota !== undefined ? p.slateQuota : meta.slateQuota,
                  }
                : p;
        });
    }, [dateFilteredPredictions]);

    const sportFilteredPredictions = useMemo(
        () =>
            selectedSport === 'ALL'
                ? annotatedDatePredictions
                : selectedSport === 'SOCCER'
                  ? annotatedDatePredictions.filter(p => SOCCER_LEAGUES.has((p.sport || '').toUpperCase()))
                  : annotatedDatePredictions.filter(p => (p.sport || '').toUpperCase() === selectedSport),
        [annotatedDatePredictions, selectedSport]
    );

    const filteredPredictions = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return sportFilteredPredictions.filter(p => {
            const matchesSignal =
                activeTab === 'ALL'
                    ? !isNoPlayPrediction(p)
                    : activeTab === 'NO PLAY'
                      ? isNoPlayPrediction(p)
                      : !isNoPlayPrediction(p) &&
                        (p.betSignal?.toUpperCase() || '').includes(activeTab.replace(' VALUE', ''));
            if (!matchesSignal) return false;
            if (onlyTopPicks && activeTab !== 'NO PLAY' && isTopPickSport(p.sport) && !p.isTopPick) {
                return false;
            }
            if (!q) return true;
            return (
                (p.homeTeam?.toLowerCase().includes(q) ?? false) ||
                (p.awayTeam?.toLowerCase().includes(q) ?? false) ||
                (p.recommendedSide?.toLowerCase().includes(q) ?? false) ||
                (p.sport?.toLowerCase().includes(q) ?? false)
            );
        });
    }, [sportFilteredPredictions, activeTab, onlyTopPicks, searchQuery]);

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

    const getMascot = (fullName: string, sport?: string) => formatPickDisplayTeam(fullName, sport);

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

    const activePicksCount = useMemo(
        () => filteredPredictions.filter(p => p.status !== 'graded' && !isNoPlayPrediction(p)).length,
        [filteredPredictions]
    );

    const hasCustomMobileFilter =
        selectedDateFilter !== 'LAST_5_DAYS' || activeTab !== 'ALL' || searchQuery.trim() !== '';

    const formatGameTime = (timeStr: string) => {
        try {
            const d = new Date(timeStr);
            if (Number.isNaN(d.getTime())) return '';
            return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        } catch {
            return '';
        }
    };

    const formatTimestamp = (timeStr?: string) => {
        if (!timeStr) return '—';
        try {
            const d = new Date(timeStr);
            if (Number.isNaN(d.getTime())) return '—';
            return d.toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
            });
        } catch {
            return '—';
        }
    };

    const formatPickLabel = (p: GradedPrediction) => {
        if (isNoPlayPrediction(p)) return 'No Play';
        const raw = (p.recommendedSide || '').trim();
        const { team: recTeam, line: pickLine } = resolvePickTeam(p);
        const recMascot = getMascot(recTeam, p.sport);
        if (/\b(to\s+win|draw|moneyline|\bml\b)\b/i.test(raw)) {
            if (recMascot && /\bto\s+win\b/i.test(raw)) {
                return `${recMascot} to Win`;
            }
            return raw;
        }
        return `${recMascot || recTeam} ${formatSpreadNum(pickLine)}`;
    };

    const renderMobileOutcomePill = (p: GradedPrediction, isNoPlay: boolean) => {
        const isGraded = p.status === 'graded';
        const { line: pickLine } = resolvePickTeam(p);
        const isMlPick = /\b(to\s+win|draw|moneyline|\bml\b)\b/i.test(p.recommendedSide || '');

        if (isNoPlay) {
            return (
                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-800 text-slate-400 shrink-0">
                    No Play
                </span>
            );
        }

        if (isGraded && typeof p.correct === 'boolean') {
            if (p.correct) {
                const lineText = !isMlPick && Number.isFinite(pickLine) ? ` (${formatSpreadNum(pickLine)})` : '';
                return (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-bold bg-[#188c4b] text-white whitespace-nowrap shrink-0">
                        {isMlPick ? 'Won' : `Covered${lineText}`}
                    </span>
                );
            }
            return (
                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-bold bg-[#c93f3b] text-white whitespace-nowrap shrink-0">
                    {isMlPick ? 'Missed' : 'No Cover'}
                </span>
            );
        }

        return null;
    };

    const activePillClass =
        'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300';
    const inactivePillClass =
        'bg-[#0f161f] border border-slate-800/90 text-slate-400 hover:text-slate-100 hover:border-slate-700';

    const selectedDetail = useMemo(() => {
        if (!selectedPrediction) return null;
        const p = selectedPrediction;
        const homeMascot = getMascot(p.homeTeam || '', p.sport);
        const awayMascot = getMascot(p.awayTeam || '', p.sport);
        const { team: recTeam, line: pickLine } = resolvePickTeam(p);
        const recMascot = getMascot(recTeam, p.sport);
        const edgeInfo = getEdgeInfo(p);
        const timeUntilStart = p.startTime ? new Date(p.startTime).getTime() - Date.now() : Infinity;
        const isLocked = timeUntilStart <= 15 * 60 * 1000;
        const isNoPlay = isNoPlayPrediction(p);
        const finalScore = formatFinalScore(p);
        const awayLogo = resolveLogo(p.awayTeam, p.sport);
        const homeLogo = resolveLogo(p.homeTeam, p.sport);
        const { awayHex, homeHex } = resolveMatchupTeamColors(p.awayTeam, p.homeTeam);
        const isInjuryUpdated = p.pickChangedReason === 'injury_update';
        return {
            p,
            homeMascot,
            awayMascot,
            recTeam,
            recMascot,
            pickLine,
            edgeInfo,
            isLocked,
            isNoPlay,
            finalScore,
            awayLogo,
            homeLogo,
            awayHex,
            homeHex,
            isInjuryUpdated,
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedPrediction, logoIndex]);

    return (
        <div className="w-full max-w-7xl mx-auto px-3 py-3 sm:px-6 sm:py-6 md:py-8 space-y-4 sm:space-y-6">
            {/* Mobile (< md) Header + Summary Card + Sport Pills */}
            <div className="md:hidden space-y-4">
                <header className="pt-1">
                    <h1 className="text-[28px] leading-none font-bold tracking-tight text-white">
                        Track Record
                    </h1>
                </header>

                {/* Hero Summary Card */}
                <div className="rounded-2xl border border-white/10 bg-[#0d161b]/95 px-2 py-4">
                    <div className="grid grid-cols-3 items-center divide-x divide-white/10">
                        {/* Win Rate Ring */}
                        <div className="flex flex-col items-center justify-center gap-1.5 px-2">
                            <WinRateRing percentage={stats.total > 0 ? stats.winRate : 0} />
                            <span className="text-[11px] font-medium text-slate-400">Win Rate</span>
                        </div>

                        {/* Record W - L */}
                        <div className="flex flex-col items-center justify-center gap-1 px-2">
                            <div className="text-[22px] font-bold text-white tabular-nums leading-tight whitespace-nowrap">
                                {stats.wins}
                                <span className="text-slate-400 font-normal mx-1.5">–</span>
                                {stats.losses}
                            </div>
                            <span className="text-[11px] font-medium text-slate-400">Record</span>
                            <span className="text-[10px] font-medium text-slate-500 tabular-nums mt-0.5">
                                {stats.wins}W · {stats.losses}L
                            </span>
                            <div className="mt-1 h-1.5 w-16 rounded-full bg-white/10 overflow-hidden flex gap-0.5">
                                {stats.total > 0 ? (
                                    <>
                                        <div
                                            className="h-full rounded-l-full bg-[#31e3a0] transition-all"
                                            style={{ width: `${stats.winPct}%` }}
                                        />
                                        <div
                                            className="h-full rounded-r-full bg-[#e3645a] transition-all"
                                            style={{ width: `${stats.lossPct}%` }}
                                        />
                                    </>
                                ) : null}
                            </div>
                        </div>

                        {/* Settled Count */}
                        <div className="flex flex-col items-center justify-center gap-1 px-2">
                            <div className="inline-flex items-center gap-1.5 text-[22px] font-bold text-white tabular-nums leading-tight">
                                <span>{stats.total}</span>
                                <Check className="w-4 h-4 text-slate-400" strokeWidth={2.5} />
                            </div>
                            <span className="text-[11px] font-medium text-slate-400">Settled</span>
                        </div>
                    </div>
                </div>

                {/* Sport Filter Pills */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-3 px-3">
                    {MOBILE_SPORTS_ORDER.map(opt => {
                        const active = selectedSport === opt.id;
                        return (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => setSelectedSport(opt.id)}
                                className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                                    active
                                        ? 'bg-[#22c9b0] text-white shadow-[0_0_14px_rgba(34,201,176,0.32)]'
                                        : 'bg-[#101a20] border border-white/12 text-slate-200 hover:border-white/25'
                                }`}
                            >
                                {opt.id === 'ALL' ? (
                                    <span
                                        className={`h-2.5 w-2.5 rounded-full ${
                                            active ? 'bg-white' : 'bg-slate-400'
                                        }`}
                                    />
                                ) : (
                                    renderLeagueIcon(opt.id, 'w-4 h-4')
                                )}
                                {opt.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Desktop (md+) Top Row: Title on Left | 3 KPI Cards on Right */}
            <header className="hidden md:flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6 pb-4 sm:pb-6 border-b border-slate-800/70">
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
                    <div className="rounded-xl border border-slate-800/80 bg-[#0f161f] px-2.5 py-2.5 sm:px-4 sm:py-4 flex flex-col justify-center gap-1.5 min-w-0 sm:min-h-[112px]">
                        <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                            Settled
                            <span className="hidden sm:inline"> Games</span>
                        </div>
                        <div className="text-lg sm:text-3xl font-bold text-white tabular-nums leading-tight">
                            {stats.total}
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

            {/* Desktop (md+) Pill Filters */}
            <div className="hidden md:block space-y-2.5 sm:space-y-3">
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
                            <button
                                type="button"
                                onClick={() => setOnlyTopPicks(v => !v)}
                                aria-pressed={onlyTopPicks}
                                title="Show only the top 30% of each NBA & NFL slate (EPL/UCL unaffected)"
                                className={`h-7 px-3 rounded-full text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border transition-colors ${
                                    onlyTopPicks
                                        ? 'bg-teal-500/15 border-teal-400/50 text-teal-200'
                                        : inactivePillClass
                                }`}
                            >
                                <span
                                    className={`w-1.5 h-1.5 rounded-full transition-colors ${
                                        onlyTopPicks ? 'bg-teal-300' : 'bg-slate-600'
                                    }`}
                                />
                                Top 30%
                            </button>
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

            {/* Main Container: Tracked Picks */}
            <section className="md:rounded-xl md:border md:border-slate-800/80 md:bg-[#0d141c] md:overflow-hidden space-y-3 md:space-y-0">
                <div className="px-0.5 md:px-5 md:py-3.5 md:border-b md:border-slate-800/80 flex items-center justify-between">
                    <h2 className="text-sm font-medium md:font-semibold text-slate-200 md:text-white">
                        Tracked Picks{' '}
                        <span className="text-sm md:text-xs font-normal text-slate-400 md:text-slate-500 tabular-nums md:ml-1.5">
                            <span className="md:hidden">({filteredPredictions.length})</span>
                            <span className="hidden md:inline">{filteredPredictions.length}</span>
                        </span>
                    </h2>

                    <button
                        type="button"
                        onClick={() => setIsMobileFiltersOpen(true)}
                        aria-label="Filter picks"
                        className="md:hidden relative inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11px] font-medium text-slate-300 border border-white/12 bg-[#111e23]/80 active:scale-95 transition-transform"
                    >
                        <SlidersHorizontal className="w-3 h-3" />
                        Filters
                        {hasCustomMobileFilter && (
                            <span className="h-1.5 w-1.5 rounded-full bg-[#2ee6c5]" />
                        )}
                    </button>
                </div>

                {loading ? (
                    <div className="py-16 text-center rounded-2xl border border-white/10 bg-[#0d161a]/70 md:rounded-none md:border-0 md:bg-transparent">
                        <Loader2 className="h-6 w-6 animate-spin mx-auto text-[#2ee6c5] md:text-slate-400" />
                        <p className="text-xs text-slate-500 mt-2">Loading tracked picks...</p>
                    </div>
                ) : filteredPredictions.length === 0 ? (
                    <div className="py-14 px-6 text-center rounded-2xl border border-white/10 bg-[#0d161a]/70 md:rounded-none md:border-0 md:bg-transparent">
                        <p className="text-sm text-slate-300">No picks found</p>
                        <p className="text-xs text-slate-500 mt-1">
                            Try adjusting the date range, sport, or value filter.
                        </p>
                    </div>
                ) : (
                    <>
                        {/* Mobile (< md): Clean stacked scoreboard cards — tap to view full details */}
                        <div className="md:hidden space-y-3">
                            {filteredPredictions.map(p => {
                                const homeMascot = getMascot(p.homeTeam || '', p.sport);
                                const awayMascot = getMascot(p.awayTeam || '', p.sport);
                                const pickLabel = formatPickLabel(p);
                                const timeUntilStart = p.startTime ? new Date(p.startTime).getTime() - Date.now() : Infinity;
                                const isLocked = timeUntilStart <= 15 * 60 * 1000;
                                const isNoPlay = isNoPlayPrediction(p);
                                const isGraded = p.status === 'graded';
                                const isLive = !isGraded && isLocked;
                                const awayLogo = resolveLogo(p.awayTeam, p.sport);
                                const homeLogo = resolveLogo(p.homeTeam, p.sport);
                                const dateLabel = formatGameDate(p.startTime);
                                const timeLabel = formatGameTime(p.startTime);
                                const leagueLabel = formatLeagueLabel(p.sport);
                                const hasScore =
                                    p.actualScore &&
                                    typeof p.actualScore.away === 'number' &&
                                    typeof p.actualScore.home === 'number' &&
                                    Number.isFinite(p.actualScore.away) &&
                                    Number.isFinite(p.actualScore.home) &&
                                    (isGraded || p.actualScore.away > 0 || p.actualScore.home > 0);
                                const awayWon = Boolean(hasScore && p.actualScore.away > p.actualScore.home);
                                const homeWon = Boolean(hasScore && p.actualScore.home > p.actualScore.away);

                                return (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => setSelectedPrediction(p)}
                                        className="w-full text-left rounded-2xl border border-white/[0.09] bg-[#111921] hover:bg-[#15202a] px-4 py-3.5 space-y-3 transition-all active:scale-[0.985] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22c9b0]/60"
                                    >
                                        {/* Row 1: League Logo + Name (Left) | Solid Status Badge (Right) */}
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                                {renderLeagueIcon(p.sport, 'w-4 h-4')}
                                                <span className="text-[13px] font-medium text-slate-300 truncate">
                                                    {leagueLabel}
                                                </span>
                                            </div>

                                            {isGraded ? (
                                                isNoPlay || typeof p.correct !== 'boolean' ? (
                                                    <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wide bg-slate-700/80 text-slate-200 shrink-0">
                                                        Final
                                                    </span>
                                                ) : p.correct ? (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wide bg-[#1f9d55] text-white shrink-0">
                                                        <Check className="w-3 h-3" strokeWidth={3} />
                                                        Won
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wide bg-[#d64545] text-white shrink-0">
                                                        <X className="w-3 h-3" strokeWidth={3} />
                                                        Lost
                                                    </span>
                                                )
                                            ) : isLive ? (
                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wide bg-[#e0483e] text-white shrink-0">
                                                    <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                                                    Live
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-medium bg-white/[0.06] border border-white/10 text-slate-300 shrink-0">
                                                    {dateLabel}
                                                    {timeLabel ? ` · ${timeLabel}` : ''}
                                                </span>
                                            )}
                                        </div>

                                        {/* Rows 2 & 3: Stacked Scoreboard (Away on top, Home on bottom) */}
                                        <div className="space-y-2">
                                            <div className="flex items-center justify-between gap-3">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    {awayLogo && (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img
                                                            src={awayLogo}
                                                            alt=""
                                                            className="w-5 h-5 object-contain shrink-0"
                                                        />
                                                    )}
                                                    <span
                                                        className={`text-[15px] truncate ${
                                                            hasScore && !awayWon && homeWon
                                                                ? 'font-medium text-slate-400'
                                                                : 'font-bold text-white'
                                                        }`}
                                                    >
                                                        {awayMascot || p.awayTeam}
                                                    </span>
                                                </div>
                                                {hasScore && (
                                                    <span
                                                        className={`text-[15px] tabular-nums shrink-0 ${
                                                            awayWon || !homeWon
                                                                ? 'font-bold text-white'
                                                                : 'font-medium text-slate-400'
                                                        }`}
                                                    >
                                                        {p.actualScore.away}
                                                    </span>
                                                )}
                                            </div>

                                            <div className="flex items-center justify-between gap-3">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    {homeLogo && (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img
                                                            src={homeLogo}
                                                            alt=""
                                                            className="w-5 h-5 object-contain shrink-0"
                                                        />
                                                    )}
                                                    <span
                                                        className={`text-[15px] truncate ${
                                                            hasScore && !homeWon && awayWon
                                                                ? 'font-medium text-slate-400'
                                                                : 'font-bold text-white'
                                                        }`}
                                                    >
                                                        {homeMascot || p.homeTeam}
                                                    </span>
                                                </div>
                                                {hasScore && (
                                                    <span
                                                        className={`text-[15px] tabular-nums shrink-0 ${
                                                            homeWon || !awayWon
                                                                ? 'font-bold text-white'
                                                                : 'font-medium text-slate-400'
                                                        }`}
                                                    >
                                                        {p.actualScore.home}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        {/* Row 4: Pick (Left) | Outcome / Tier Pill (Right) */}
                                        <div className="flex items-center justify-between gap-2 pt-0.5">
                                            <span
                                                className={`text-[15px] font-bold tracking-tight truncate ${
                                                    isNoPlay ? 'text-slate-400 font-medium' : 'text-white'
                                                }`}
                                            >
                                                {pickLabel}
                                            </span>
                                            {renderMobileOutcomePill(p, isNoPlay)}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Desktop (md+): Table or Cards */}
                        <div className="hidden md:block">
                            {viewMode === 'table' ? (
                                <div className="overflow-x-hidden">
                                    <table className="w-full text-left border-collapse table-auto">
                                        <thead>
                                            <tr className="border-b border-slate-800/80 bg-[#101823]/70 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                                                <th className="py-2.5 pl-4 pr-2">Matchup</th>
                                                <th className="py-2.5 px-2">Pick &amp; Value</th>
                                                <th className="py-2.5 px-2">Closing</th>
                                                <th className="py-2.5 px-2">Model</th>
                                                <th className="py-2.5 px-2 text-right">Edge</th>
                                                <th className="py-2.5 px-2 text-right">Final</th>
                                                <th className="py-2.5 pl-2 pr-4 text-right">Result</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800/60">
                                            {filteredPredictions.map(p => {
                                                const homeMascot = getMascot(p.homeTeam || '', p.sport);
                                                const awayMascot = getMascot(p.awayTeam || '', p.sport);
                                                const { team: recTeam, line: pickLine } = resolvePickTeam(p);
                                                const recMascot = getMascot(recTeam, p.sport);
                                                const edgeInfo = getEdgeInfo(p);
                                                const timeUntilStart = p.startTime ? new Date(p.startTime).getTime() - Date.now() : Infinity;
                                                const isLocked = timeUntilStart <= 15 * 60 * 1000;
                                                const isNoPlay = isNoPlayPrediction(p);
                                                const finalScore = formatFinalScore(p);
                                                const awayLogo = resolveLogo(p.awayTeam, p.sport);
                                                const homeLogo = resolveLogo(p.homeTeam, p.sport);
                                                const isInjuryUpdated = p.pickChangedReason === 'injury_update';

                                                return (
                                                    <tr key={p.id} className="hover:bg-white/[0.02] transition-colors">
                                                        {/* Matchup */}
                                                        <td className="py-3 pl-4 pr-2 align-middle min-w-0">
                                                            <div className="text-[11px] text-slate-500">
                                                                <span className="font-medium uppercase">{p.sport || 'NFL'}</span>
                                                                <span className="mx-1.5">·</span>
                                                                <span>{formatGameDate(p.startTime)}</span>
                                                            </div>
                                                            <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-slate-100 min-w-0">
                                                                {awayLogo && (
                                                                    // eslint-disable-next-line @next/next/no-img-element
                                                                    <img src={awayLogo} alt="" className="w-4 h-4 object-contain shrink-0" />
                                                                )}
                                                                <span className="xl:hidden truncate">{awayMascot || p.awayTeam}</span>
                                                                <span className="hidden xl:inline truncate">{p.awayTeam}</span>
                                                                <span className="text-slate-600 text-xs shrink-0">@</span>
                                                                {homeLogo && (
                                                                    // eslint-disable-next-line @next/next/no-img-element
                                                                    <img src={homeLogo} alt="" className="w-4 h-4 object-contain shrink-0" />
                                                                )}
                                                                <span className="xl:hidden truncate">{homeMascot || p.homeTeam}</span>
                                                                <span className="hidden xl:inline truncate">{p.homeTeam}</span>
                                                            </div>
                                                        </td>

                                                        {/* Pick & Value */}
                                                        <td className="py-3 px-2 align-middle whitespace-nowrap">
                                                            {!isNoPlay ? (
                                                                <div className="space-y-1">
                                                                    <div className="text-[13px] font-semibold text-white tabular-nums">
                                                                        {recMascot || recTeam} {formatSpreadNum(pickLine)}
                                                                    </div>
                                                                    <div className="flex items-center gap-1 flex-wrap">
                                                                        {renderSignalPill(p.betSignal)}
                                                                        {p.pickStage === 'early_look' && (
                                                                            <span
                                                                                title={
                                                                                    p.hasQuestionableInjuries && p.questionablePlayers?.length
                                                                                        ? `Early lean — pending injury report: ${p.questionablePlayers.join(', ')}`
                                                                                        : 'Early lean — locks Official ~3h before tip-off'
                                                                                }
                                                                                className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wide bg-sky-500/15 border border-sky-400/40 text-sky-300"
                                                                            >
                                                                                Early Look
                                                                            </span>
                                                                        )}
                                                                        {isInjuryUpdated && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={e => {
                                                                                    e.stopPropagation();
                                                                                    toggleInjuryUpdateNote(p.id);
                                                                                }}
                                                                                aria-expanded={expandedInjuryUpdateIds.has(p.id)}
                                                                                title={expandedInjuryUpdateIds.has(p.id) ? 'Hide injury update details' : 'Click to view injury update details'}
                                                                                className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wide bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-300 transition-colors cursor-pointer"
                                                                            >
                                                                                Injury Update
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                    {isInjuryUpdated && expandedInjuryUpdateIds.has(p.id) && p.pickChangeNote && (
                                                                        <div className="text-[10px] text-amber-300/90 max-w-[220px] whitespace-normal rounded-md border border-amber-400/25 bg-amber-500/10 px-2 py-1 leading-snug">
                                                                            {p.pickChangeNote}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                renderSignalPill('NO PLAY')
                                                            )}
                                                        </td>

                                                        {/* Closing Line */}
                                                        <td className="py-3 px-2 align-middle whitespace-nowrap text-xs text-slate-300 tabular-nums">
                                                            {homeMascot} {formatSpreadNum(p.marketSpread)}
                                                        </td>

                                                        {/* Model Proj */}
                                                        <td className="py-3 px-2 align-middle whitespace-nowrap text-xs text-slate-300 tabular-nums">
                                                            {homeMascot} {formatSpreadNum(p.projectedSpread)}
                                                        </td>

                                                        {/* Edge */}
                                                        <td className="py-3 px-2 align-middle whitespace-nowrap text-right text-xs font-medium tabular-nums">
                                                            {edgeInfo.diff > 0 ? (
                                                                <span className="text-emerald-400">
                                                                    +{edgeInfo.diff.toFixed(1)} {edgeInfo.unit}
                                                                </span>
                                                            ) : (
                                                                <span className="text-slate-600">—</span>
                                                            )}
                                                        </td>

                                                        {/* Final Score */}
                                                        <td className="py-3 px-2 align-middle whitespace-nowrap text-right text-xs text-slate-200 tabular-nums">
                                                            {finalScore || <span className="text-slate-600">—</span>}
                                                        </td>

                                                        {/* Result */}
                                                        <td className="py-3 pl-2 pr-4 align-middle whitespace-nowrap text-right">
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
                                        const homeMascot = getMascot(p.homeTeam || '', p.sport);
                                        const { team: recTeam, line: pickLine } = resolvePickTeam(p);
                                        const recMascot = getMascot(recTeam, p.sport);
                                        const edgeInfo = getEdgeInfo(p);
                                        const timeUntilStart = p.startTime ? new Date(p.startTime).getTime() - Date.now() : Infinity;
                                        const isLocked = timeUntilStart <= 15 * 60 * 1000;
                                        const isNoPlay = isNoPlayPrediction(p);
                                        const finalScore = formatFinalScore(p);
                                        const awayLogo = resolveLogo(p.awayTeam, p.sport);
                                        const homeLogo = resolveLogo(p.homeTeam, p.sport);
                                        const isInjuryUpdated = p.pickChangedReason === 'injury_update';

                                        return (
                                            <div
                                                key={p.id}
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => setSelectedPrediction(p)}
                                                onKeyDown={e => {
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault();
                                                        setSelectedPrediction(p);
                                                    }
                                                }}
                                                className="rounded-xl border border-slate-800/80 bg-[#0f161f] p-4 space-y-3 cursor-pointer hover:border-slate-700 transition-colors"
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

                                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                                    <div className="text-sm font-semibold text-white tabular-nums">
                                                        {!isNoPlay
                                                            ? `${recMascot || recTeam} ${formatSpreadNum(pickLine)}`
                                                            : 'No Pick'}
                                                    </div>
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        {renderSignalPill(p.betSignal)}
                                                        {p.pickStage === 'early_look' && (
                                                            <span
                                                                title={
                                                                    p.hasQuestionableInjuries && p.questionablePlayers?.length
                                                                        ? `Early lean — pending injury report: ${p.questionablePlayers.join(', ')}`
                                                                        : 'Early lean — locks Official ~3h before tip-off'
                                                                }
                                                                className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wide bg-sky-500/15 border border-sky-400/40 text-sky-300"
                                                            >
                                                                Early Look
                                                            </span>
                                                        )}
                                                        {isInjuryUpdated && (
                                                            <button
                                                                type="button"
                                                                onClick={e => {
                                                                    e.stopPropagation();
                                                                    toggleInjuryUpdateNote(p.id);
                                                                }}
                                                                aria-expanded={expandedInjuryUpdateIds.has(p.id)}
                                                                title={expandedInjuryUpdateIds.has(p.id) ? 'Hide injury update details' : 'Click to view injury update details'}
                                                                className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wide bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-300 transition-colors cursor-pointer"
                                                            >
                                                                Injury Update
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                {isInjuryUpdated && expandedInjuryUpdateIds.has(p.id) && p.pickChangeNote && (
                                                    <div className="text-[10px] text-amber-300/90 rounded-md border border-amber-400/25 bg-amber-500/10 px-2 py-1 leading-snug">
                                                        {p.pickChangeNote}
                                                    </div>
                                                )}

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

            {/* Game Detail Sheet (opens when tapping a tracked pick card) */}
            <Sheet
                open={Boolean(selectedPrediction)}
                onOpenChange={open => {
                    if (!open) setSelectedPrediction(null);
                }}
            >
                <SheetContent
                    side="bottom"
                    onOpenAutoFocus={e => e.preventDefault()}
                    className="p-0 border-t border-white/15 bg-[#0b1418] text-white rounded-t-3xl max-h-[88vh] overflow-y-auto md:max-w-lg md:mx-auto md:border-x"
                >
                    {selectedDetail && (
                        <>
                            <SheetHeader className="sr-only">
                                <SheetTitle>
                                    {selectedDetail.p.awayTeam} vs {selectedDetail.p.homeTeam}
                                </SheetTitle>
                                <SheetDescription>
                                    Detailed model projection, line movement, and grading results.
                                </SheetDescription>
                            </SheetHeader>

                            {/* Hero Matchup Header with Dual-Team Glow */}
                            <div
                                className="relative px-5 pt-3 pb-5 border-b border-white/10"
                                style={buildMobileCardGlowStyle(
                                    selectedDetail.awayHex,
                                    selectedDetail.homeHex
                                )}
                            >
                                <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-4" />

                                <div className="flex items-center justify-between gap-2 text-[11px] mb-4 pr-6">
                                    <div className="flex items-center gap-2 text-slate-300 font-medium">
                                        <span>{formatLeagueLabel(selectedDetail.p.sport)}</span>
                                        <span className="text-slate-600">·</span>
                                        <span>
                                            {formatGameDate(selectedDetail.p.startTime)}
                                            {formatGameTime(selectedDetail.p.startTime)
                                                ? ` · ${formatGameTime(selectedDetail.p.startTime)}`
                                                : ''}
                                        </span>
                                    </div>
                                    {renderResultPill(
                                        selectedDetail.p,
                                        selectedDetail.isNoPlay,
                                        selectedDetail.isLocked
                                    )}
                                </div>

                                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                                    <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
                                        {selectedDetail.awayLogo && (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={selectedDetail.awayLogo}
                                                alt=""
                                                className="w-11 h-11 object-contain"
                                            />
                                        )}
                                        <span className="text-sm font-bold text-white leading-tight truncate max-w-full">
                                            {selectedDetail.awayMascot || selectedDetail.p.awayTeam}
                                        </span>
                                        <span className="text-[10px] text-slate-400 truncate max-w-full">
                                            {selectedDetail.p.awayTeam}
                                        </span>
                                        {selectedDetail.p.status === 'graded' &&
                                            selectedDetail.p.actualScore && (
                                                <span className="text-xl font-bold text-white tabular-nums mt-0.5">
                                                    {selectedDetail.p.actualScore.away}
                                                </span>
                                            )}
                                    </div>

                                    <div className="flex flex-col items-center gap-1">
                                        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                                            vs
                                        </span>
                                        {selectedDetail.p.status === 'graded' && (
                                            <span className="text-[9px] uppercase tracking-wider text-slate-500">
                                                Final
                                            </span>
                                        )}
                                    </div>

                                    <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
                                        {selectedDetail.homeLogo && (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={selectedDetail.homeLogo}
                                                alt=""
                                                className="w-11 h-11 object-contain"
                                            />
                                        )}
                                        <span className="text-sm font-bold text-white leading-tight truncate max-w-full">
                                            {selectedDetail.homeMascot || selectedDetail.p.homeTeam}
                                        </span>
                                        <span className="text-[10px] text-slate-400 truncate max-w-full">
                                            {selectedDetail.p.homeTeam}
                                        </span>
                                        {selectedDetail.p.status === 'graded' &&
                                            selectedDetail.p.actualScore && (
                                                <span className="text-xl font-bold text-white tabular-nums mt-0.5">
                                                    {selectedDetail.p.actualScore.home}
                                                </span>
                                            )}
                                    </div>
                                </div>
                            </div>

                            {/* Detailed Breakdown Body */}
                            <div className="p-5 space-y-4">
                                {/* Model Pick Card */}
                                <div className="rounded-2xl border border-[#2ee6c5]/25 bg-[#0f2226]/75 p-4 flex items-center justify-between gap-3">
                                    <div className="space-y-1 min-w-0">
                                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                            Model Pick
                                        </div>
                                        <div className="text-lg font-bold text-white truncate">
                                            {formatPickLabel(selectedDetail.p)}
                                        </div>
                                    </div>
                                    {selectedDetail.edgeInfo.diff > 0 && (
                                        <div className="text-right shrink-0">
                                            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                                Model Edge
                                            </div>
                                            <div className="text-xl font-bold text-[#2ee6c5] tabular-nums">
                                                +{selectedDetail.edgeInfo.diff.toFixed(1)}
                                            </div>
                                            <div className="text-[10px] text-slate-400">
                                                {selectedDetail.edgeInfo.unit}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Injury Update Callout */}
                                {selectedDetail.isInjuryUpdated && (
                                    <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-3.5 space-y-1">
                                        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                            <span>Injury Update</span>
                                        </div>
                                        {selectedDetail.p.pickChangeNote && (
                                            <p className="text-xs text-amber-100/90 leading-relaxed">
                                                {selectedDetail.p.pickChangeNote}
                                            </p>
                                        )}
                                        {selectedDetail.p.previousPick && (
                                            <p className="text-[11px] text-amber-300/75">
                                                Previous pick: {selectedDetail.p.previousPick}
                                            </p>
                                        )}
                                        {selectedDetail.p.injuryChangedAt && (
                                            <p className="text-[10px] text-amber-300/60">
                                                Updated {formatTimestamp(selectedDetail.p.injuryChangedAt)}
                                            </p>
                                        )}
                                    </div>
                                )}

                                {/* Line & Projection Grid */}
                                <div className="grid grid-cols-2 gap-2.5">
                                    <div className="rounded-xl border border-white/10 bg-[#101c21]/85 p-3 space-y-1">
                                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                            Closing Line
                                        </div>
                                        <div className="text-sm font-bold text-white tabular-nums">
                                            {selectedDetail.homeMascot}{' '}
                                            {formatSpreadNum(selectedDetail.p.marketSpread)}
                                        </div>
                                    </div>

                                    <div className="rounded-xl border border-white/10 bg-[#101c21]/85 p-3 space-y-1">
                                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                            Model Projection
                                        </div>
                                        <div className="text-sm font-bold text-white tabular-nums">
                                            {selectedDetail.homeMascot}{' '}
                                            {formatSpreadNum(selectedDetail.p.projectedSpread)}
                                        </div>
                                    </div>

                                    {selectedDetail.p.status === 'graded' && (
                                        <>
                                            <div className="rounded-xl border border-white/10 bg-[#101c21]/85 p-3 space-y-1">
                                                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                                    Final Score
                                                </div>
                                                <div className="text-sm font-bold text-white tabular-nums">
                                                    {selectedDetail.finalScore || '—'}
                                                </div>
                                            </div>
                                            <div className="rounded-xl border border-white/10 bg-[#101c21]/85 p-3 space-y-1">
                                                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                                    Actual Spread
                                                </div>
                                                <div className="text-sm font-bold text-white tabular-nums">
                                                    {selectedDetail.homeMascot}{' '}
                                                    {formatSpreadNum(selectedDetail.p.actualSpread)}
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </div>

                                {/* Non-injury previous pick info if present */}
                                {!selectedDetail.isInjuryUpdated && selectedDetail.p.previousPick && (
                                    <div className="rounded-xl border border-white/10 bg-[#101c21]/70 px-3.5 py-2.5 text-xs text-slate-300">
                                        Previous pick:{' '}
                                        <span className="font-semibold text-white">
                                            {selectedDetail.p.previousPick}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </SheetContent>
            </Sheet>

            {/* Mobile Filter Sheet (keeps main Track Record view clean like mockup) */}
            <Sheet open={isMobileFiltersOpen} onOpenChange={setIsMobileFiltersOpen}>
                <SheetContent
                    side="bottom"
                    onOpenAutoFocus={e => e.preventDefault()}
                    className="md:hidden border-t border-white/15 bg-[#0b1418] text-white rounded-t-3xl max-h-[85vh] overflow-y-auto px-5 pt-3 pb-6 space-y-5"
                >
                    <div className="w-10 h-1 rounded-full bg-white/20 mx-auto" />
                    <SheetHeader className="text-left space-y-0.5">
                        <SheetTitle className="text-base font-bold text-white">
                            Filter Track Record
                        </SheetTitle>
                        <SheetDescription className="text-xs text-slate-400">
                            Narrow picks by date range, value tier, or team name.
                        </SheetDescription>
                    </SheetHeader>

                    {/* Search */}
                    <div className="space-y-2">
                        <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Search
                        </label>
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                            <Input
                                type="text"
                                placeholder="Search team, pick, or league..."
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                className="h-9 pl-9 pr-8 text-xs bg-[#101c21] border-white/12 text-slate-100 placeholder:text-slate-500 rounded-xl focus-visible:ring-[#2ee6c5]/50"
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

                    {/* Date Filter */}
                    <div className="space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Date Range
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {([
                                { id: 'LAST_5_DAYS', label: 'Last 5 Days' },
                                { id: 'TODAY', label: 'Today' },
                                { id: 'YESTERDAY', label: 'Yesterday' },
                                { id: 'ALL', label: 'All History' },
                            ] as const).map(opt => {
                                const active = selectedDateFilter === opt.id;
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                            setSelectedDateFilter(opt.id);
                                            setDateRange(undefined);
                                        }}
                                        className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors ${
                                            active
                                                ? 'bg-[#2ee6c5] text-[#051b18] font-semibold'
                                                : 'bg-[#101c21] border border-white/12 text-slate-300'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Value Tier Filter */}
                    <div className="space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Value Tier
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {[
                                { value: 'ALL', label: 'All Plays' },
                                { value: 'ELITE VALUE', label: 'Best Pick / Elite' },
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
                                        className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors ${
                                            active
                                                ? 'bg-[#2ee6c5] text-[#051b18] font-semibold'
                                                : 'bg-[#101c21] border border-white/12 text-slate-300'
                                        }`}
                                    >
                                        {tab.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Slate Selection Filter */}
                    <div className="space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Slate Selection (NBA &amp; NFL)
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <button
                                type="button"
                                onClick={() => setOnlyTopPicks(true)}
                                className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors ${
                                    onlyTopPicks
                                        ? 'bg-[#2ee6c5] text-[#051b18] font-semibold'
                                        : 'bg-[#101c21] border border-white/12 text-slate-300'
                                }`}
                            >
                                Top 30% Official
                            </button>
                            <button
                                type="button"
                                onClick={() => setOnlyTopPicks(false)}
                                className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors ${
                                    !onlyTopPicks
                                        ? 'bg-[#2ee6c5] text-[#051b18] font-semibold'
                                        : 'bg-[#101c21] border border-white/12 text-slate-300'
                                }`}
                            >
                                All Graded
                            </button>
                        </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2.5 pt-2">
                        <button
                            type="button"
                            onClick={() => {
                                setSelectedDateFilter('LAST_5_DAYS');
                                setDateRange(undefined);
                                setActiveTab('ALL');
                                setOnlyTopPicks(true);
                                setSearchQuery('');
                            }}
                            className="flex-1 h-10 rounded-xl border border-white/12 bg-[#101c21] text-xs font-semibold text-slate-300"
                        >
                            Reset
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsMobileFiltersOpen(false)}
                            className="flex-1 h-10 rounded-xl bg-[#2ee6c5] text-xs font-bold text-[#051b18]"
                        >
                            Apply ({filteredPredictions.length})
                        </button>
                    </div>
                </SheetContent>
            </Sheet>
        </div>
    );
}
