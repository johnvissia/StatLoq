'use client';

import { useEffect, useMemo, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Loader2, Shield, Star, Trophy, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type DirectorySport =
  | 'NFL'
  | 'NBA'
  | 'NCAAM'
  | 'MLB'
  | 'NHL'
  | 'EPL'
  | 'UCL'
  | 'LALIGA'
  | 'BUNDESLIGA'
  | 'SERIE A'
  | 'LIGUE 1';

export interface RankedStat {
  value: number | null;
  display: string;
  rank: number | null;
}

export interface TeamDirectoryEntry {
  id: string;
  name: string;
  shortName: string;
  abbr: string;
  logo: string;
  color?: string;
  altColor?: string;
  record: string;
  winPct: number;
  conference?: string;
  conferenceAbbr?: string;
  division?: string;
  streak?: string;
  playoffSeed?: number | null;
  clincher?: string;
  clincherLabel?: string;
  pointDiff?: RankedStat;
  homeRecord?: string;
  roadRecord?: string;
  divRecord?: string;
  confRecord?: string;
  lastTen?: string;
  isLateSeason?: boolean;
  // NFL
  totalOff?: RankedStat;
  totalDef?: RankedStat;
  passOff?: RankedStat;
  passDef?: RankedStat;
  rushOff?: RankedStat;
  rushDef?: RankedStat;
  thirdDownOff?: RankedStat;
  fourthDownOff?: RankedStat;
  takeaways?: RankedStat;
  giveaways?: RankedStat;
  turnoverDiff?: RankedStat;
  sacksDef?: RankedStat;
  sacksAllowed?: RankedStat;
  // NBA
  ortg?: RankedStat;
  drtg?: RankedStat;
  fgPct?: RankedStat;
  oppFgPct?: RankedStat;
  threePtPct?: RankedStat;
  assists?: RankedStat;
  rebounds?: RankedStat;
  defRebounds?: RankedStat;
  steals?: RankedStat;
  blocks?: RankedStat;
  turnovers?: RankedStat;
  // Shared Scoring
  ppg?: RankedStat;
  papg?: RankedStat;
  // Soccer
  points?: number;
  gf?: number;
  ga?: number;
  gd?: string;
}

interface RosterPlayer {
  id: string;
  name: string;
  jersey: string;
  position: string;
  posAbbr: string;
  age: number | null;
  country: string;
  injury: string | null;
  ppg?: number | null;
  apg?: number | null;
  rpg?: number | null;
  threesPg?: number | null;
}

interface TeamScheduleGame {
  id: string;
  date: string;
  isHome: boolean;
  opponentName: string;
  opponentAbbr: string;
  opponentLogo: string;
  completed: boolean;
  teamScore: string | null;
  oppScore: string | null;
  result: 'W' | 'L' | 'T' | null;
  weekLabel?: string;
}

interface TeamDetailData {
  form: Array<'W' | 'L' | 'T'>;
  schedule: TeamScheduleGame[];
}

type ModalTab = 'overview' | 'roster' | 'schedule';

// In-tab caches so switching back to a team or tab is instantaneous (0ms, no re-fetch)
const detailCache = new Map<string, TeamDetailData>();
const rosterCache = new Map<string, RosterPlayer[]>();

interface TeamTheme {
  rgb: string;
  softRgb: string;
  surfaceRgb: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(h + 1 / 3) * 255),
    Math.round(hue2rgb(h) * 255),
    Math.round(hue2rgb(h - 1 / 3) * 255),
  ];
}

// Refined signature colors for NFL teams whose raw ESPN hex is too dark/generic to differentiate cleanly
const TEAM_SIGNATURE_OVERRIDE: Record<string, { primary: string; alt?: string }> = {
  NFL_PHI: { primary: '#004c54', alt: '#a5acaf' }, // Eagles midnight green
  NFL_DEN: { primary: '#fb4f14', alt: '#002244' }, // Broncos orange
  NFL_CHI: { primary: '#c83803', alt: '#0b162a' }, // Bears burnt orange
  NFL_GB:  { primary: '#203731', alt: '#ffb612' }, // Packers green (lift slightly)
  NFL_SEA: { primary: '#69be28', alt: '#002244' }, // Seahawks action green
  NFL_PIT: { primary: '#ffb612', alt: '#101820' }, // Steelers gold
  NFL_LV:  { primary: '#a5acaf', alt: '#111111' }, // Raiders silver
  NFL_BAL: { primary: '#5b2ca8', alt: '#9e7c0c' }, // Ravens purple
  NFL_NO:  { primary: '#d3bc8d', alt: '#101820' }, // Saints gold
  NFL_CLE: { primary: '#ff3c00', alt: '#311d00' }, // Browns orange
  NFL_WSH: { primary: '#773141', alt: '#ffb612' }, // Commanders burgundy
  NFL_NE:  { primary: '#c60c30', alt: '#002244' }, // Patriots red accent
  NFL_DAL: { primary: '#4f7ea8', alt: '#041e42' }, // Cowboys star silver-blue
  NFL_BUF: { primary: '#0051ba', alt: '#c60c30' }, // Bills royal blue
  NFL_LAR: { primary: '#003594', alt: '#ffa300' }, // Rams royal
  NFL_MIN: { primary: '#6a3fa8', alt: '#ffc62f' }, // Vikings purple
  NFL_HOU: { primary: '#c8102e', alt: '#03202f' }, // Texans liberty red
  NFL_KC:  { primary: '#e31837', alt: '#ffb81c' }, // Chiefs red
  NFL_SF:  { primary: '#aa0000', alt: '#b3995d' }, // 49ers scarlet
  NFL_ARI: { primary: '#97233f', alt: '#000000' }, // Cardinals cardinal red
  NFL_ATL: { primary: '#a71930', alt: '#000000' }, // Falcons red
  NFL_TB:  { primary: '#d50a0a', alt: '#34302b' }, // Buccaneers pewter red
  NFL_CIN: { primary: '#fb4f14', alt: '#000000' }, // Bengals orange
  NFL_NYJ: { primary: '#125740', alt: '#ffffff' }, // Jets gotham green
  NFL_MIA: { primary: '#008e97', alt: '#fc4c02' }, // Dolphins aqua
  NFL_JAX: { primary: '#006778', alt: '#d7a22a' }, // Jaguars teal
  NFL_CAR: { primary: '#0085ca', alt: '#101820' }, // Panthers blue
  NFL_DET: { primary: '#0076b6', alt: '#b0b7bc' }, // Lions Honolulu blue
  NFL_TEN: { primary: '#4b92db', alt: '#0c2340' }, // Titans Columbia blue
  NFL_LAC: { primary: '#0080c6', alt: '#ffc20e' }, // Chargers powder blue
  NFL_NYG: { primary: '#0b2265', alt: '#a71930' }, // Giants royal
  NFL_IND: { primary: '#004ca3', alt: '#a2aaad' }, // Colts speed blue
};

function resolveTeamTheme(
  primaryHex?: string,
  altHex?: string,
  sport?: string,
  abbr?: string
): TeamTheme {
  const override = sport && abbr ? TEAM_SIGNATURE_OVERRIDE[`${sport}_${abbr.toUpperCase()}`] : undefined;
  const effectivePrimary = override?.primary || primaryHex;
  const effectiveAlt = override?.alt || altHex;
  const fallback = '#64748b'; // neutral slate fallback (never impersonates Lions blue!)
  const pickLum = (hex?: string) => {
    if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
    const [r, g, b] = hexToRgb(hex);
    const [, s, l] = rgbToHsl(r, g, b);
    return { hex, r, g, b, s, l };
  };

  const p = pickLum(effectivePrimary);
  const a = pickLum(effectiveAlt);

  let chosen = p;
  if (!chosen || chosen.l < 0.12 || (chosen.l > 0.9 && chosen.s < 0.15) || (chosen.s < 0.08 && a && a.s > 0.25 && a.l > 0.16 && a.l < 0.85)) {
    if (a && a.l > 0.14 && !(a.l > 0.9 && a.s < 0.15)) {
      chosen = a;
    }
  }

  const baseHex = chosen?.hex || fallback;
  const [br, bg, bb] = hexToRgb(baseHex);
  const [h, s, l] = rgbToHsl(br, bg, bb);

  // Keep hue faithful and preserve dark greens/burgundies/royals without turning everything neon cyan
  const accentS = s < 0.12 ? Math.max(s, 0.08) : Math.min(0.88, Math.max(0.45, s));
  const accentL = Math.min(0.56, Math.max(0.36, l + 0.08));
  const [ar, ag, ab] = hslToRgb(h, accentS, accentL);
  const [sr, sg, sb] = hslToRgb(h, Math.min(0.92, accentS), Math.min(0.72, accentL + 0.14));
  const [dr, dg, db] = hslToRgb(h, Math.min(0.65, s * 0.8), Math.min(0.18, Math.max(0.12, l * 0.5)));

  return {
    rgb: `${ar}, ${ag}, ${ab}`,
    softRgb: `${sr}, ${sg}, ${sb}`,
    surfaceRgb: `${dr}, ${dg}, ${db}`,
  };
}

function formatOrdinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function getRankProgress(rank: number | null | undefined, totalTeams: number): number {
  if (!rank || totalTeams <= 1) return 52;
  const pct = 1 - (rank - 1) / (totalTeams - 1);
  return Math.round(18 + pct * 78);
}

function getRankTone(rank: number | null | undefined, totalTeams: number): 'elite' | 'good' | 'mid' | 'warn' | 'bad' {
  if (!rank || totalTeams <= 0) return 'mid';
  const ratio = rank / totalTeams;
  if (rank <= (totalTeams >= 50 ? 10 : 5)) return 'elite';
  if (ratio <= 0.33) return 'good';
  if (ratio <= 0.65) return 'mid';
  if (ratio <= 0.85) return 'warn';
  return 'bad';
}

function getUnitBadgeText(
  side: 'offense' | 'defense',
  ranks: Array<{ label: string; rank: number | null | undefined }>,
  totalTeams: number
): string {
  if (totalTeams <= 0) return side === 'offense' ? 'Offense' : 'Defense';
  const valid = ranks.filter(r => typeof r.rank === 'number' && r.rank > 0) as Array<{ label: string; rank: number }>;
  if (valid.length === 0) return side === 'offense' ? 'Attack Unit' : 'Stop Unit';

  const best = [...valid].sort((a, b) => a.rank - b.rank)[0];
  const avg = valid.reduce((acc, r) => acc + r.rank, 0) / valid.length;

  if (side === 'defense') {
    if (best.label === 'Run' && best.rank <= 6) return 'Elite Run Stop';
    if (best.label === 'Pass' && best.rank <= 6) return 'Shutdown Pass Def';
    if (best.label === 'Takeaways' && best.rank <= 5) return 'Ball-Hawk Unit';
    if (best.label === 'Sacks' && best.rank <= 5) return 'Relentless Pass Rush';
  }
  if (avg <= 6) return 'Top 5 Unit';
  if (avg <= 10.5) return 'Top 10 Unit';
  if (avg <= totalTeams * 0.45) return 'Above Avg';
  if (avg <= totalTeams * 0.72) return 'Middle Pack';
  return 'Bottom Tier';
}

function formatGameDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function StatRankBadge({
  rank,
  totalTeams,
  teamRgb,
  preferTeamColor,
}: {
  rank: number | null | undefined;
  totalTeams: number;
  teamRgb: string;
  preferTeamColor?: boolean;
}) {
  if (!rank) return null;
  const tone = getRankTone(rank, totalTeams);

  if (preferTeamColor && (tone === 'elite' || tone === 'good')) {
    return (
      <span
        className="inline-flex min-w-[36px] justify-center rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums border"
        style={{
          backgroundColor: `rgba(${teamRgb}, 0.22)`,
          borderColor: `rgba(${teamRgb}, 0.5)`,
          color: '#e6f5ff',
        }}
      >
        {formatOrdinal(rank)}
      </span>
    );
  }

  const toneClass =
    tone === 'elite'
      ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
      : tone === 'good'
        ? 'bg-emerald-500/[0.14] border-emerald-400/30 text-emerald-300'
        : tone === 'warn'
          ? 'bg-amber-500/20 border-amber-400/45 text-amber-200'
          : tone === 'bad'
            ? 'bg-rose-500/20 border-rose-400/45 text-rose-200'
            : 'bg-white/[0.08] border-white/[0.14] text-slate-200';

  return (
    <span
      className={cn(
        'inline-flex min-w-[36px] justify-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums',
        toneClass
      )}
    >
      {formatOrdinal(rank)}
    </span>
  );
}

// Lightweight SVG ring — no GPU-heavy drop-shadow filters or blur divs
function RadialUnitRing({
  label,
  value,
  unit,
  subText,
  progress,
  ringColor,
  haloRgb,
  trackColor = 'rgba(255,255,255,0.12)',
}: {
  label: string;
  value: string;
  unit?: string;
  subText?: string;
  progress: number;
  ringColor: string;
  haloRgb: string;
  trackColor?: string;
}) {
  const size = 148;
  const stroke = 10;
  const r = (size - stroke) / 2 - 4;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(8, Math.min(98, progress));
  const dashOffset = c * (1 - clamped / 100);

  return (
    <div
      className="relative mx-auto flex h-[108px] w-[108px] sm:h-[152px] sm:w-[152px] items-center justify-center rounded-full"
      style={{
        background: `radial-gradient(circle, rgba(${haloRgb}, 0.18) 0%, rgba(${haloRgb}, 0.04) 55%, transparent 72%)`,
      }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="rgba(8, 13, 22, 0.36)"
          stroke={trackColor}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={ringColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2 sm:px-3">
        <span className="text-[7.5px] sm:text-[9px] font-semibold uppercase tracking-[0.1em] sm:tracking-[0.14em] text-slate-300/80 leading-tight">
          {label}
        </span>
        <div className="mt-0.5 flex items-baseline justify-center gap-0.5 sm:gap-1 tabular-nums leading-none">
          <span className="text-[20px] sm:text-[28px] font-bold tracking-tight text-white">
            {value}
          </span>
          {unit && (
            <span className="text-[9px] sm:text-[11px] font-medium text-slate-300/85">
              {unit}
            </span>
          )}
        </div>
        {subText && (
          <span className="mt-0.5 sm:mt-1 text-[9.5px] sm:text-[11px] font-medium text-slate-200/85">
            {subText}
          </span>
        )}
      </div>
    </div>
  );
}

interface MetricBarItem {
  label: string;
  value: string;
  unit?: string;
  rank?: number | null;
  progress?: number;
}

function MetricBarRow({
  item,
  totalTeams,
  theme,
  side,
}: {
  item: MetricBarItem;
  totalTeams: number;
  theme: TeamTheme;
  side: 'offense' | 'defense';
}) {
  const tone = getRankTone(item.rank, totalTeams);
  const width = item.progress ?? getRankProgress(item.rank, totalTeams);

  let barFill = `linear-gradient(90deg, rgba(${theme.rgb}, 0.5) 0%, rgba(${theme.softRgb}, 0.96) 100%)`;
  let dotColor: string | null = null;

  if (side === 'defense') {
    if (tone === 'elite') {
      barFill = 'linear-gradient(90deg, rgba(16, 185, 129, 0.45) 0%, rgba(52, 211, 153, 0.95) 100%)';
      dotColor = '#6ee7b7';
    } else if (tone === 'good') {
      barFill = 'linear-gradient(90deg, rgba(52, 211, 153, 0.35) 0%, rgba(110, 231, 183, 0.85) 100%)';
    } else if (tone === 'warn') {
      barFill = 'linear-gradient(90deg, rgba(245, 158, 11, 0.38) 0%, rgba(251, 191, 36, 0.92) 100%)';
      dotColor = '#fbbf24';
    } else if (tone === 'bad') {
      barFill = 'linear-gradient(90deg, rgba(244, 63, 94, 0.42) 0%, rgba(251, 113, 133, 0.92) 100%)';
      dotColor = '#fb7185';
    } else {
      barFill = 'linear-gradient(90deg, rgba(148, 163, 184, 0.38) 0%, rgba(226, 232, 240, 0.85) 100%)';
    }
  }

  return (
    <div className="space-y-1 sm:space-y-1.5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2 text-[11px] sm:text-[12px]">
        <span className="text-slate-200/85 font-medium truncate leading-tight">{item.label}</span>
        <div className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 shrink-0 tabular-nums">
          <span className="font-semibold text-white">
            {item.value}
            {item.unit && (
              <span className="ml-0.5 text-[10px] sm:text-[11px] font-normal text-slate-300/75">
                {item.unit}
              </span>
            )}
          </span>
          <StatRankBadge
            rank={item.rank}
            totalTeams={totalTeams}
            teamRgb={theme.rgb}
            preferTeamColor={side === 'offense'}
          />
        </div>
      </div>
      <div className="relative h-[5px] w-full rounded-full bg-white/[0.11]">
        <div
          className="relative h-full rounded-full"
          style={{
            width: `${Math.max(8, Math.min(100, width))}%`,
            background: barFill,
          }}
        >
          {dotColor && (
            <span
              className="absolute right-0 top-1/2 h-2 w-2 -translate-y-1/2 translate-x-1/2 rounded-full"
              style={{ backgroundColor: dotColor }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export function TeamDetailModal({
  sport,
  team,
  totalTeams,
  isFavorite,
  onToggleFavorite,
  onClose,
}: {
  sport: DirectorySport;
  team: TeamDirectoryEntry | null;
  totalTeams: number;
  isFavorite: boolean;
  onToggleFavorite: (teamName: string) => void;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<ModalTab>('overview');
  const [detail, setDetail] = useState<TeamDetailData | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [players, setPlayers] = useState<RosterPlayer[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);

  const isSoccer = ['EPL', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1'].includes(sport);
  const isBasketball = sport === 'NBA' || sport === 'NCAAM';
  const theme = useMemo(
    () => resolveTeamTheme(team?.color, team?.altColor, sport, team?.abbr),
    [team?.color, team?.altColor, sport, team?.abbr]
  );

  // Fetch schedule/form lazily with in-tab caching
  useEffect(() => {
    if (!team) return;
    setActiveTab('overview');
    const key = `${sport}:${team.id}`;
    const cached = detailCache.get(key);
    if (cached) {
      setDetail(cached);
      setLoadingDetail(false);
      return;
    }

    setDetail(null);
    let active = true;
    setLoadingDetail(true);
    fetch(`/api/team-detail?sport=${encodeURIComponent(sport)}&teamId=${encodeURIComponent(team.id)}`)
      .then(r => r.json())
      .then(d => {
        if (!active) return;
        if (d?.success) {
          const payload: TeamDetailData = {
            form: Array.isArray(d.form) ? d.form : [],
            schedule: Array.isArray(d.schedule) ? d.schedule : [],
          };
          detailCache.set(key, payload);
          setDetail(payload);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingDetail(false);
      });

    return () => {
      active = false;
    };
  }, [sport, team?.id]);

  // Fetch roster only when Roster tab is opened (cached in-tab)
  useEffect(() => {
    if (!team || activeTab !== 'roster') return;
    const key = `${sport}:${team.id}`;
    const cached = rosterCache.get(key);
    if (cached) {
      setPlayers(cached);
      setLoadingRoster(false);
      return;
    }

    let active = true;
    setLoadingRoster(true);
    const params = new URLSearchParams({ sport, teamId: team.id, teamName: team.name });
    fetch(`/api/team-roster?${params.toString()}`)
      .then(r => r.json())
      .then(d => {
        if (!active) return;
        const list = Array.isArray(d?.players) ? d.players : [];
        rosterCache.set(key, list);
        setPlayers(list);
      })
      .catch(() => {
        if (active) setPlayers([]);
      })
      .finally(() => {
        if (active) setLoadingRoster(false);
      });

    return () => {
      active = false;
    };
  }, [sport, team, activeTab]);

  if (!team) return null;

  const isClinched = Boolean(team.clincher && team.clincher.toLowerCase() !== 'e');
  const isEliminated = team.clincher?.toLowerCase() === 'e';
  const playoffStatusLabel = team.clincherLabel || (isClinched ? 'Clinched Playoffs' : undefined);
  const seedText = team.playoffSeed
    ? `#${team.playoffSeed}${team.conferenceAbbr ? ` ${team.conferenceAbbr}` : ''} Seed`
    : null;

  const subtitleParts = [
    sport,
    team.division || team.conference || null,
    team.record && team.record !== '—' ? team.record : null,
    seedText ? `${seedText}${isClinched && playoffStatusLabel ? ` (${playoffStatusLabel})` : ''}` : null,
  ].filter(Boolean);

  // Defensive fallback for NFL total yards if a cached field is ever missing
  const nflTotalOffDisplay =
    team.totalOff && team.totalOff.display !== '—'
      ? team.totalOff.display
      : team.passOff?.value != null && team.rushOff?.value != null
        ? (team.passOff.value + team.rushOff.value).toFixed(1)
        : '—';
  const nflTotalDefDisplay =
    team.totalDef && team.totalDef.display !== '—'
      ? team.totalDef.display
      : team.passDef?.value != null && team.rushDef?.value != null
        ? (team.passDef.value + team.rushDef.value).toFixed(1)
        : '—';

  let offRing = {
    label: 'SCORING OFFENSE',
    value: team.ppg?.display || '—',
    unit: 'ppg',
    subText: team.ppg?.rank ? `${formatOrdinal(team.ppg.rank)} ${sport}` : undefined,
    progress: getRankProgress(team.ppg?.rank, totalTeams),
  };
  let defRing = {
    label: 'SCORING DEFENSE',
    value: team.papg?.display || '—',
    unit: 'ppg',
    subText: team.papg?.rank ? `${formatOrdinal(team.papg.rank)} ${sport}` : undefined,
    progress: getRankProgress(team.papg?.rank, totalTeams),
  };
  let offMetrics: MetricBarItem[] = [];
  let defMetrics: MetricBarItem[] = [];
  let offBadge = 'Offense';
  let defBadge = 'Defense';

  if (sport === 'NFL') {
    offRing = {
      label: 'TOTAL OFFENSE',
      value: nflTotalOffDisplay,
      unit: 'ypg',
      subText: team.totalOff?.rank ? `${formatOrdinal(team.totalOff.rank)} NFL` : undefined,
      progress: getRankProgress(team.totalOff?.rank, totalTeams),
    };
    defRing = {
      label: 'TOTAL DEFENSE',
      value: nflTotalDefDisplay,
      unit: 'ypg',
      subText: team.totalDef?.rank ? `${formatOrdinal(team.totalDef.rank)} NFL` : undefined,
      progress: getRankProgress(team.totalDef?.rank, totalTeams),
    };
    offMetrics = [
      { label: 'Pass Offense', value: team.passOff?.display || '—', unit: 'ypg', rank: team.passOff?.rank },
      { label: 'Run Offense', value: team.rushOff?.display || '—', unit: 'ypg', rank: team.rushOff?.rank },
      { label: 'Scoring Offense', value: team.ppg?.display || '—', unit: 'ppg', rank: team.ppg?.rank },
    ];
    defMetrics = [
      { label: 'Pass Defense', value: team.passDef?.display || '—', unit: 'ypg', rank: team.passDef?.rank },
      { label: 'Run Defense', value: team.rushDef?.display || '—', unit: 'ypg', rank: team.rushDef?.rank },
      { label: 'Points Allowed', value: team.papg?.display || '—', unit: 'ppg', rank: team.papg?.rank },
      { label: 'Takeaways', value: team.takeaways?.display || '—', rank: team.takeaways?.rank },
      { label: 'Sacks', value: team.sacksDef?.display || '—', rank: team.sacksDef?.rank },
    ];
    offBadge = getUnitBadgeText('offense', [
      { label: 'Total', rank: team.totalOff?.rank },
      { label: 'Pass', rank: team.passOff?.rank },
      { label: 'Run', rank: team.rushOff?.rank },
      { label: 'Scoring', rank: team.ppg?.rank },
    ], totalTeams);
    defBadge = getUnitBadgeText('defense', [
      { label: 'Total', rank: team.totalDef?.rank },
      { label: 'Pass', rank: team.passDef?.rank },
      { label: 'Run', rank: team.rushDef?.rank },
      { label: 'Takeaways', rank: team.takeaways?.rank },
      { label: 'Sacks', rank: team.sacksDef?.rank },
    ], totalTeams);
  } else if (sport === 'NBA') {
    offRing = {
      label: 'OFF RATING',
      value: team.ortg?.display || '—',
      unit: '',
      subText: team.ortg?.rank ? `${formatOrdinal(team.ortg.rank)} NBA` : undefined,
      progress: getRankProgress(team.ortg?.rank, totalTeams),
    };
    defRing = {
      label: 'DEF RATING',
      value: team.drtg?.display || '—',
      unit: '',
      subText: team.drtg?.rank ? `${formatOrdinal(team.drtg.rank)} NBA` : undefined,
      progress: getRankProgress(team.drtg?.rank, totalTeams),
    };
    offMetrics = [
      { label: 'Points / Game', value: team.ppg?.display || '—', unit: 'ppg', rank: team.ppg?.rank },
      { label: 'Field Goal %', value: team.fgPct?.display || '—', unit: '%', rank: team.fgPct?.rank },
      { label: '3-Point %', value: team.threePtPct?.display || '—', unit: '%', rank: team.threePtPct?.rank },
      { label: 'Assists / Game', value: team.assists?.display || '—', rank: team.assists?.rank },
      { label: 'Turnovers / Game', value: team.turnovers?.display || '—', rank: team.turnovers?.rank },
    ];
    defMetrics = [
      { label: 'Opp Points / Game', value: team.papg?.display || '—', unit: 'ppg', rank: team.papg?.rank },
      { label: 'Opp FG %', value: team.oppFgPct?.display || '—', unit: '%', rank: team.oppFgPct?.rank },
      { label: 'Steals / Game', value: team.steals?.display || '—', rank: team.steals?.rank },
      { label: 'Blocks / Game', value: team.blocks?.display || '—', rank: team.blocks?.rank },
      { label: 'Def Rebounds', value: team.defRebounds?.display || '—', rank: team.defRebounds?.rank },
    ];
    offBadge = getUnitBadgeText('offense', [
      { label: 'ORtg', rank: team.ortg?.rank },
      { label: 'PPG', rank: team.ppg?.rank },
    ], totalTeams);
    defBadge = getUnitBadgeText('defense', [
      { label: 'DRtg', rank: team.drtg?.rank },
      { label: 'PAPG', rank: team.papg?.rank },
    ], totalTeams);
  } else if (isSoccer) {
    offRing = {
      label: 'GOALS SCORED',
      value: team.gf !== undefined ? String(team.gf) : '—',
      unit: 'gls',
      subText: team.points !== undefined ? `${team.points} pts` : undefined,
      progress: Math.min(94, Math.max(20, (team.winPct || 0.4) * 105)),
    };
    defRing = {
      label: 'GOALS ALLOWED',
      value: team.ga !== undefined ? String(team.ga) : '—',
      unit: 'ga',
      subText: team.gd ? `GD ${team.gd}` : undefined,
      progress: Math.min(94, Math.max(20, team.ga !== undefined ? 100 - team.ga * 1.6 : 50)),
    };
    offMetrics = [
      { label: 'League Points', value: team.points !== undefined ? String(team.points) : '—', progress: Math.min(96, Math.max(18, (team.points ?? 0) * 1.6)) },
      { label: 'Goals Scored', value: team.gf !== undefined ? String(team.gf) : '—', progress: Math.min(96, Math.max(18, (team.gf ?? 0) * 1.9)) },
      { label: 'Home Record', value: team.homeRecord || '—', progress: 60 },
    ];
    defMetrics = [
      { label: 'Goals Allowed', value: team.ga !== undefined ? String(team.ga) : '—', progress: Math.min(96, Math.max(18, (team.ga ?? 0) * 1.9)) },
      { label: 'Goal Diff', value: team.gd || '—', progress: team.gd?.startsWith('+') ? 76 : 38 },
      { label: 'Road Record', value: team.roadRecord || '—', progress: 55 },
    ];
    offBadge = 'Attack';
    defBadge = 'Defense';
  } else {
    const unitLabel = sport === 'MLB' ? 'rpg' : sport === 'NHL' ? 'gpg' : 'ppg';
    const forLabel = sport === 'MLB' ? 'Runs / Game' : sport === 'NHL' ? 'Goals / Game' : 'Points / Game';
    const agLabel = sport === 'MLB' ? 'Runs Allowed' : sport === 'NHL' ? 'Goals Allowed' : 'Opp Points / Game';
    offRing = {
      label: 'OFFENSE',
      value: team.ppg?.display || '—',
      unit: unitLabel,
      subText: team.ppg?.rank ? `${formatOrdinal(team.ppg.rank)} ${sport}` : undefined,
      progress: getRankProgress(team.ppg?.rank, totalTeams),
    };
    defRing = {
      label: 'DEFENSE',
      value: team.papg?.display || '—',
      unit: unitLabel,
      subText: team.papg?.rank ? `${formatOrdinal(team.papg.rank)} ${sport}` : undefined,
      progress: getRankProgress(team.papg?.rank, totalTeams),
    };
    offMetrics = [
      { label: forLabel, value: team.ppg?.display || '—', unit: unitLabel, rank: team.ppg?.rank },
      { label: 'Point Diff', value: team.pointDiff?.display || '—', rank: team.pointDiff?.rank },
      { label: 'Home Record', value: team.homeRecord || '—', progress: Math.round(25 + team.winPct * 68) },
    ];
    defMetrics = [
      { label: agLabel, value: team.papg?.display || '—', unit: unitLabel, rank: team.papg?.rank },
      { label: 'Road Record', value: team.roadRecord || '—', progress: Math.round(20 + team.winPct * 65) },
      ...(team.lastTen ? [{ label: 'Last 10 Games', value: team.lastTen, progress: 55 }] : []),
    ];
    offBadge = getUnitBadgeText('offense', [{ label: 'Scoring', rank: team.ppg?.rank }], totalTeams);
    defBadge = getUnitBadgeText('defense', [{ label: 'Defense', rank: team.papg?.rank }], totalTeams);
  }

  // Strip items directly below header pill
  const stripItems: Array<{ label: string; value: string; highlight?: 'accent' | 'pos' | 'neg' | 'none' }> = [];
  if (detail?.form?.length) {
    stripItems.push({ label: 'Form', value: detail.form.join('-') });
  }
  if (team.pointDiff && team.pointDiff.display !== '—') {
    const pdRank = team.pointDiff.rank ? ` (${formatOrdinal(team.pointDiff.rank)})` : '';
    stripItems.push({
      label: 'Point Diff',
      value: `${team.pointDiff.display}${pdRank}`,
      highlight: (team.pointDiff.value ?? 0) > 0 ? 'pos' : (team.pointDiff.value ?? 0) < 0 ? 'neg' : 'none',
    });
  }
  if (sport === 'NFL') {
    if (isClinched) {
      stripItems.push({ label: 'Playoff Prob', value: '100%', highlight: 'accent' });
    } else if (isEliminated) {
      stripItems.push({ label: 'Playoffs', value: 'Eliminated', highlight: 'neg' });
    } else if (seedText) {
      stripItems.push({ label: 'Standing', value: seedText });
    }
    if (team.turnoverDiff && team.turnoverDiff.display !== '—') {
      stripItems.push({
        label: 'Turnovers',
        value: team.turnoverDiff.display,
        highlight: (team.turnoverDiff.value ?? 0) > 0 ? 'pos' : (team.turnoverDiff.value ?? 0) < 0 ? 'neg' : 'none',
      });
    }
  } else if (isSoccer) {
    if (team.points !== undefined) stripItems.push({ label: 'Points', value: String(team.points) });
    if (team.gd) stripItems.push({ label: 'Goal Diff', value: team.gd, highlight: team.gd.startsWith('+') ? 'pos' : team.gd.startsWith('-') ? 'neg' : 'none' });
  } else {
    if (team.homeRecord) stripItems.push({ label: 'Home', value: team.homeRecord });
    if (team.roadRecord) stripItems.push({ label: 'Road', value: team.roadRecord });
    if (team.lastTen) stripItems.push({ label: 'Last 10', value: team.lastTen });
  }

  // Translucent team-tinted glass surfaces WITHOUT expensive nested backdrop-blur filters (60fps!)
  const cardSurface = (kind: 'header' | 'offense' | 'defense' | 'bar') => {
    if (kind === 'header') {
      return {
        background: `linear-gradient(125deg, rgba(${theme.rgb}, 0.28) 0%, rgba(${theme.surfaceRgb}, 0.80) 48%, rgba(10, 15, 24, 0.84) 100%)`,
        borderColor: `rgba(${theme.softRgb}, 0.36)`,
        boxShadow: `0 14px 36px -10px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.18)`,
      };
    }
    if (kind === 'offense') {
      return {
        background: `linear-gradient(160deg, rgba(${theme.rgb}, 0.30) 0%, rgba(${theme.surfaceRgb}, 0.78) 52%, rgba(9, 14, 24, 0.84) 100%)`,
        borderColor: `rgba(${theme.softRgb}, 0.40)`,
        boxShadow: `0 18px 44px -12px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.2)`,
      };
    }
    if (kind === 'defense') {
      return {
        background: `linear-gradient(160deg, rgba(148, 163, 184, 0.20) 0%, rgba(24, 34, 48, 0.78) 52%, rgba(10, 14, 22, 0.84) 100%)`,
        borderColor: 'rgba(226, 232, 240, 0.25)',
        boxShadow: '0 18px 44px -12px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
      };
    }
    return {
      background: `linear-gradient(180deg, rgba(${theme.surfaceRgb}, 0.78) 0%, rgba(10, 15, 24, 0.86) 100%)`,
      borderColor: `rgba(${theme.softRgb}, 0.28)`,
      boxShadow: '0 10px 26px -8px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
    };
  };

  const tabs: Array<{ id: ModalTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'roster', label: 'Roster' },
    { id: 'schedule', label: 'Schedule' },
  ];

  const completedGames = (detail?.schedule || []).filter(g => g.completed);
  const upcomingGames = (detail?.schedule || []).filter(g => !g.completed);

  return (
    <DialogPrimitive.Root open={!!team} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        {/* Single lightweight backdrop blur on the overlay keeps the division grid subtly visible at 60fps */}
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-50 bg-[#040810]/70 backdrop-blur-[5px]"
          style={{
            backgroundImage: `radial-gradient(ellipse 65% 55% at 50% 45%, rgba(${theme.rgb}, 0.2) 0%, transparent 72%)`,
          }}
        />

        <DialogPrimitive.Content
          onOpenAutoFocus={e => e.preventDefault()}
          className="fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-[760px] max-h-[92vh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto no-scrollbar focus:outline-none p-1 sm:p-2"
        >
          <div className="flex flex-col gap-3">
            {/* ── 1. Team Header Pill ── */}
            <div
              className="relative rounded-2xl border px-4 py-3.5 sm:px-5 sm:py-4"
              style={cardSurface('header')}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pr-7">
                <div className="flex items-center gap-3.5 min-w-0">
                  {team.logo ? (
                    <img
                      src={team.logo}
                      alt={team.name}
                      className="h-11 w-11 sm:h-12 sm:w-12 object-contain shrink-0"
                    />
                  ) : (
                    <Shield className="h-10 w-10 text-slate-300 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <DialogPrimitive.Title className="text-xl sm:text-[23px] font-bold tracking-tight text-white truncate leading-tight">
                      {team.name}
                    </DialogPrimitive.Title>
                    <DialogPrimitive.Description className="text-xs text-slate-200/80 mt-0.5 truncate tabular-nums">
                      {subtitleParts.join(' · ')}
                    </DialogPrimitive.Description>
                  </div>
                </div>

                {/* Right Badges: Favorite + Clinched Playoffs + Streak */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(team.name)}
                    aria-label={isFavorite ? `Remove ${team.name} from favorites` : `Favorite ${team.name}`}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold transition-colors cursor-pointer',
                      isFavorite
                        ? 'border-amber-300/60 bg-amber-400/20 text-amber-100'
                        : 'border-white/25 bg-white/[0.1] text-white hover:bg-white/[0.18]'
                    )}
                  >
                    <Star className={cn('h-3 w-3', isFavorite ? 'fill-amber-300 text-amber-300' : 'fill-white/80 text-white')} />
                    <span>{isFavorite ? 'Favorited' : 'Favorite'}</span>
                  </button>

                  {isClinched && playoffStatusLabel && (
                    <span
                      className="inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold whitespace-nowrap"
                      style={{
                        backgroundColor: `rgba(${theme.rgb}, 0.28)`,
                        borderColor: `rgba(${theme.softRgb}, 0.6)`,
                        color: '#f8fbff',
                      }}
                    >
                      <Trophy className="h-3 w-3 shrink-0" style={{ color: `rgb(${theme.softRgb})` }} />
                      {playoffStatusLabel}
                    </span>
                  )}

                  {isEliminated && (
                    <span className="inline-flex h-7 items-center rounded-full border border-rose-400/40 bg-rose-500/15 px-3 text-[11px] font-semibold text-rose-200 whitespace-nowrap">
                      Eliminated
                    </span>
                  )}

                  {team.streak && (
                    <span className="inline-flex h-7 items-center rounded-full border border-white/20 bg-white/[0.08] px-3 text-[11px] font-semibold text-slate-100 tabular-nums whitespace-nowrap">
                      Streak: {team.streak}
                    </span>
                  )}
                </div>
              </div>

              <DialogPrimitive.Close
                aria-label="Close team modal"
                className="absolute right-3.5 top-3.5 flex h-7 w-7 items-center justify-center rounded-full text-slate-200/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </DialogPrimitive.Close>
            </div>

            {/* ── 2. Centered Context Strip ── */}
            {stripItems.length > 0 && (
              <div className="mx-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-white/[0.12] bg-[#0a101a]/75 px-4 py-1.5 text-[11px] sm:text-xs text-slate-200/85 tabular-nums">
                {stripItems.map((item, idx) => (
                  <div key={item.label} className="flex items-center gap-3">
                    {idx > 0 && <span className="h-3 w-px bg-white/15" />}
                    <span>
                      <span className="text-slate-400 mr-1">{item.label}:</span>
                      <span
                        className={cn(
                          'font-semibold',
                          item.highlight === 'pos'
                            ? 'text-emerald-300'
                            : item.highlight === 'neg'
                              ? 'text-rose-300'
                              : 'text-white'
                        )}
                        style={item.highlight === 'accent' ? { color: `rgb(${theme.softRgb})` } : undefined}
                      >
                        {item.value}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* ── 3. Main Content Body ── */}
            {activeTab === 'overview' && (
              <div className="grid grid-cols-2 gap-2 sm:gap-3.5">
                {/* LEFT CARD: OFFENSE */}
                <section className="rounded-2xl border p-2.5 sm:p-5 min-w-0" style={cardSurface('offense')}>
                  <div className="flex flex-col gap-2.5 sm:gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-2">
                      <h3 className="text-[10px] sm:text-xs font-bold uppercase tracking-[0.08em] sm:tracking-[0.12em] text-slate-100">
                        Offense
                      </h3>
                      <span
                        className="rounded-full border px-1.5 sm:px-2.5 py-0.5 text-[9px] sm:text-[10px] font-semibold truncate max-w-full"
                        style={{
                          backgroundColor: `rgba(${theme.rgb}, 0.24)`,
                          borderColor: `rgba(${theme.softRgb}, 0.45)`,
                          color: '#ecf6ff',
                        }}
                      >
                        {offBadge}
                      </span>
                    </div>

                    <RadialUnitRing
                      label={offRing.label}
                      value={offRing.value}
                      unit={offRing.unit}
                      subText={offRing.subText}
                      progress={offRing.progress}
                      ringColor={`rgb(${theme.softRgb})`}
                      haloRgb={theme.rgb}
                      trackColor={`rgba(${theme.rgb}, 0.22)`}
                    />

                    <div className="space-y-2.5 sm:space-y-3.5 pt-0.5 sm:pt-1">
                      {offMetrics.map(m => (
                        <MetricBarRow
                          key={m.label}
                          item={m}
                          totalTeams={totalTeams}
                          theme={theme}
                          side="offense"
                        />
                      ))}
                    </div>
                  </div>
                </section>

                {/* RIGHT CARD: DEFENSE */}
                <section className="rounded-2xl border p-2.5 sm:p-5 min-w-0" style={cardSurface('defense')}>
                  <div className="flex flex-col gap-2.5 sm:gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-2">
                      <h3 className="text-[10px] sm:text-xs font-bold uppercase tracking-[0.08em] sm:tracking-[0.12em] text-slate-100">
                        Defense
                      </h3>
                      <span className="rounded-full border border-white/25 bg-white/[0.1] px-1.5 sm:px-2.5 py-0.5 text-[9px] sm:text-[10px] font-semibold text-slate-100 truncate max-w-full">
                        {defBadge}
                      </span>
                    </div>

                    <RadialUnitRing
                      label={defRing.label}
                      value={defRing.value}
                      unit={defRing.unit}
                      subText={defRing.subText}
                      progress={defRing.progress}
                      ringColor="rgba(226, 232, 240, 0.92)"
                      haloRgb="203, 213, 225"
                      trackColor="rgba(255, 255, 255, 0.14)"
                    />

                    <div className="space-y-2.5 sm:space-y-3 pt-0.5 sm:pt-1">
                      {defMetrics.map(m => (
                        <MetricBarRow
                          key={m.label}
                          item={m}
                          totalTeams={totalTeams}
                          theme={theme}
                          side="defense"
                        />
                      ))}
                    </div>
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'roster' && (
              <section className="rounded-2xl border overflow-hidden" style={cardSurface('bar')}>
                <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-white">
                    Roster
                  </h3>
                  <span className="text-[11px] text-slate-300/75 tabular-nums">
                    {players.length > 0 ? `${players.length} players` : ''}
                  </span>
                </div>
                {loadingRoster ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-300">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Loading roster...</span>
                  </div>
                ) : players.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400">No roster data found.</div>
                ) : (
                  <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 z-10 bg-slate-950/90 border-b border-white/[0.1] text-[10px] font-semibold uppercase tracking-wider text-slate-300/80">
                        <tr>
                          <th className="py-2.5 pl-4 pr-2 text-left w-10">#</th>
                          <th className="py-2.5 px-2 text-left">Player</th>
                          <th className={cn('py-2.5 px-2 text-left', isBasketball ? 'w-12' : 'pr-4 text-right w-16')}>Pos</th>
                          {isBasketball && (
                            <>
                              <th className="py-2.5 px-2 text-right w-14">PPG</th>
                              <th className="py-2.5 px-2 text-right w-14">APG</th>
                              <th className="py-2.5 px-2 text-right w-14">RPG</th>
                              <th className="py-2.5 pl-2 pr-4 text-right w-14">3PM</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {players.map(p => (
                          <tr key={p.id || p.name} className="hover:bg-white/[0.04]">
                            <td className="py-2 pl-4 pr-2 font-mono text-slate-400 tabular-nums">
                              {p.jersey || '—'}
                            </td>
                            <td className="py-2 px-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-medium text-white truncate">{p.name}</span>
                                {p.injury && (
                                  <span className="rounded bg-rose-500/20 border border-rose-400/30 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 shrink-0">
                                    {p.injury}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className={cn('py-2 px-2 text-slate-300', !isBasketball && 'pr-4 text-right')}>
                              {p.posAbbr || '—'}
                            </td>
                            {isBasketball && (
                              <>
                                <td className="py-2 px-2 text-right font-mono font-semibold text-white tabular-nums">
                                  {typeof p.ppg === 'number' ? p.ppg.toFixed(1) : '—'}
                                </td>
                                <td className="py-2 px-2 text-right font-mono text-slate-300 tabular-nums">
                                  {typeof p.apg === 'number' ? p.apg.toFixed(1) : '—'}
                                </td>
                                <td className="py-2 px-2 text-right font-mono text-slate-300 tabular-nums">
                                  {typeof p.rpg === 'number' ? p.rpg.toFixed(1) : '—'}
                                </td>
                                <td className="py-2 pl-2 pr-4 text-right font-mono text-slate-300 tabular-nums">
                                  {typeof p.threesPg === 'number' ? p.threesPg.toFixed(1) : '—'}
                                </td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {activeTab === 'schedule' && (
              <section className="rounded-2xl border p-4 sm:p-5 space-y-4 max-h-[420px] overflow-y-auto" style={cardSurface('bar')}>
                {loadingDetail ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-300">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Loading schedule...</span>
                  </div>
                ) : (detail?.schedule?.length || 0) === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400">No schedule data available.</div>
                ) : (
                  <>
                    {upcomingGames.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-300/80">
                          Upcoming
                        </h4>
                        <div className="space-y-1.5">
                          {upcomingGames.slice(0, 8).map(g => (
                            <div
                              key={g.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-12 text-[11px] text-slate-400 shrink-0">
                                  {formatGameDate(g.date)}
                                </span>
                                {g.opponentLogo && (
                                  <img src={g.opponentLogo} alt="" className="h-5 w-5 object-contain shrink-0" />
                                )}
                                <span className="font-medium text-white truncate">
                                  {g.isHome ? 'vs' : '@'} {g.opponentName}
                                </span>
                              </div>
                              <span className="text-[11px] text-slate-400 shrink-0">
                                {g.weekLabel || 'Scheduled'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {completedGames.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-300/80">
                          Recent Results
                        </h4>
                        <div className="space-y-1.5">
                          {[...completedGames].reverse().slice(0, 10).map(g => (
                            <div
                              key={g.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-12 text-[11px] text-slate-400 shrink-0">
                                  {formatGameDate(g.date)}
                                </span>
                                {g.opponentLogo && (
                                  <img src={g.opponentLogo} alt="" className="h-5 w-5 object-contain shrink-0" />
                                )}
                                <span className="font-medium text-white truncate">
                                  {g.isHome ? 'vs' : '@'} {g.opponentName}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                <span className="font-mono text-slate-200">
                                  {g.teamScore}–{g.oppScore}
                                </span>
                                {g.result && (
                                  <span
                                    className={cn(
                                      'inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold',
                                      g.result === 'W'
                                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                                        : g.result === 'L'
                                          ? 'bg-rose-500/20 text-rose-300 border border-rose-400/35'
                                          : 'bg-white/10 text-slate-200'
                                    )}
                                  >
                                    {g.result}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {/* ── 4. Clean 3-Tab Pill Bar: Overview | Roster | Schedule ── */}
            <div className="mx-auto flex items-center justify-center">
              <div className="inline-flex items-center gap-1 rounded-full border p-1" style={cardSurface('bar')}>
                {tabs.map(t => {
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      className={cn(
                        'rounded-full px-4 sm:px-5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                        active ? 'text-white font-semibold' : 'text-slate-300/80 hover:text-white'
                      )}
                      style={active ? {
                        backgroundColor: `rgba(${theme.rgb}, 0.28)`,
                        boxShadow: `inset 0 -2px 0 rgba(${theme.softRgb}, 0.9)`,
                      } : undefined}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
