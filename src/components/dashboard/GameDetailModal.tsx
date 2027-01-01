'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import type { Game, UserProfile, Team } from '@/lib/types';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Heart, Loader2, ChevronDown, BarChart3, Lock, Crown, Trophy, ClipboardList, X, ArrowLeft } from 'lucide-react';
import {
  resolveMatchupTeamColors,
  getReadableTeamAccent,
  hexAlpha,
  buildDualTeamGradientStyle,
} from '@/lib/team-colors';
import Image from 'next/image';
import { sportIconMap } from '@/lib/team-logos';
import { nbaTeamNameToAbbreviation } from '@/lib/nba-data';
import { nflTeamNameToAbbreviation } from '@/lib/nfl-data';
import { MainLinesView } from './MainLinesView';
import { ProUpgradeModal } from './ProUpgradeModal';
import { EplTableModal, EplStandingsInline } from './EplTableModal';
import { TeamRosterModal } from './TeamRosterModal';
import { TeamOpportunityStrip } from '@/components/shared/NbaOpportunityPanel';
import { JerseyBadge } from '@/components/props/PropRowPrimitives';
import { useUser, useFirestore, useDoc, useMemoFirebase } from '@/firebase';
import { useProAccess } from '@/hooks/use-pro-access';
import { useBetSlip } from '@/context/BetSlipContext';
import { useOddsFormat } from '@/context/OddsFormatContext';
import { doc, updateDoc, arrayUnion, arrayRemove } from 'firebase/firestore';
import { cn } from '@/lib/utils';

export interface GameLiveUpdate {
  id: string;
  statusState?: Game['statusState'];
  statusDetail?: string;
  completed?: boolean;
  liveScore: { home: number; away: number };
}

interface GameDetailModalProps {
  game: Game | null;
  isOpen: boolean;
  onClose: () => void;
  onLiveUpdate?: (patch: GameLiveUpdate) => void;
}

interface TrendGame {
  id: string;
  date: string;
  opponent: string;
  teamScore: number;
  oppScore: number;
  result: 'W' | 'L';
}

interface BoxScoreStatRow {
  key: string;
  label: string;
  away: string;
  home: string;
  awayNum: number | null;
  homeNum: number | null;
  lowerIsBetter?: boolean;
}

interface TeamLeaderItem {
  category: string;
  player: string;
  value: string;
  jersey?: string;
}

interface SoccerGoalItem {
  player: string;
  minute: string;
  isOwnGoal?: boolean;
  isPenalty?: boolean;
}

interface PlayerBoxScoreItem {
  id: string;
  name: string;
  shortName: string;
  jersey?: string;
  position?: string;
  starter: boolean;
  onCourt: boolean;
  didNotPlay: boolean;
  reason?: string;
  min: string;
  pts: string;
  ptsNum: number;
  reb: string;
  ast: string;
  stl: string;
  blk: string;
  to: string;
  fg: string;
  threePt: string;
  ft: string;
  pf: string;
  plusMinus: string;
}

interface TeamPlayerBoxScore {
  teamId: string;
  teamName: string;
  teamAbbr: string;
  teamLogo?: string;
  players: PlayerBoxScoreItem[];
  totals?: {
    pts: string;
    reb: string;
    ast: string;
    stl: string;
    blk: string;
    to: string;
    fg: string;
    threePt: string;
    ft: string;
    pf: string;
  };
}

interface NflBoxScorePlayer {
  id: string;
  name: string;
  shortName: string;
  jersey?: string;
  position?: string;
  stats: string[];
  sortValue: number;
}

interface NflBoxScoreGroup {
  key: string;
  label: string;
  labels: string[];
  highlightIdx: number;
  players: NflBoxScorePlayer[];
}

interface TeamNflBoxScore {
  teamId: string;
  teamName: string;
  teamAbbr: string;
  teamLogo?: string;
  groups: NflBoxScoreGroup[];
}

interface BoxScoreData {
  statusState?: string;
  statusDetail: string;
  awayScore: string;
  homeScore: string;
  awayColor?: string;
  awayAltColor?: string;
  homeColor?: string;
  homeAltColor?: string;
  stats: BoxScoreStatRow[];
  awayLeaders: TeamLeaderItem[];
  homeLeaders: TeamLeaderItem[];
  awayGoals: SoccerGoalItem[];
  homeGoals: SoccerGoalItem[];
  awayBoxScore?: TeamPlayerBoxScore;
  homeBoxScore?: TeamPlayerBoxScore;
  awayNflBoxScore?: TeamNflBoxScore;
  homeNflBoxScore?: TeamNflBoxScore;
  awayNhlBoxScore?: TeamNflBoxScore;
  homeNhlBoxScore?: TeamNflBoxScore;
}

interface AltSpreadRow {
  homePoint: number;
  awayPoint: number;
  awayOdds: number | null;
  homeOdds: number | null;
  book: string;
}

interface AltTotalRow {
  point: number;
  overOdds: number | null;
  underOdds: number | null;
  book: string;
}

const TEAM_TRENDS_CACHE = new Map<string, TrendGame[]>();

const SOCCER_CLUB_ABBREVIATIONS: Record<string, string> = {
  arsenal: 'ARS',
  astonvilla: 'AVL',
  bournemouth: 'BOU',
  afcbournemouth: 'BOU',
  brentford: 'BRE',
  brighton: 'BHA',
  brightonandhovealbion: 'BHA',
  burnley: 'BUR',
  chelsea: 'CHE',
  crystalpalace: 'CRY',
  everton: 'EVE',
  fulham: 'FUL',
  hullcity: 'HUL',
  hull: 'HUL',
  ipswichtown: 'IPS',
  ipswich: 'IPS',
  leedsunited: 'LEE',
  leeds: 'LEE',
  leicestercity: 'LEI',
  leicester: 'LEI',
  liverpool: 'LIV',
  lutontown: 'LUT',
  manchestercity: 'MCI',
  mancity: 'MCI',
  manchesterunited: 'MUN',
  manunited: 'MUN',
  manutd: 'MUN',
  newcastleunited: 'NEW',
  newcastle: 'NEW',
  nottinghamforest: 'NFO',
  nottmforest: 'NFO',
  sheffieldunited: 'SHU',
  southampton: 'SOU',
  sunderland: 'SUN',
  tottenhamhotspur: 'TOT',
  tottenham: 'TOT',
  spurs: 'TOT',
  westhamunited: 'WHU',
  westham: 'WHU',
  wolverhamptonwanderers: 'WOL',
  wolves: 'WOL',
  // Common UCL clubs
  barcelona: 'BAR',
  realmadrid: 'RMA',
  atleticomadrid: 'ATM',
  bayernmunich: 'BAY',
  borussiadortmund: 'BVB',
  parissaintgermain: 'PSG',
  intermilan: 'INT',
  internazionale: 'INT',
  acmilan: 'ACM',
  juventus: 'JUV',
  napoli: 'NAP',
  bayerleverkusen: 'B04',
  benfica: 'BEN',
  porto: 'POR',
  sportingcp: 'SCP',
  ajax: 'AJX',
};

function getShortTeamCode(name: string): string {
  if (!name) return '';
  const trimmed = name.trim();
  if (nbaTeamNameToAbbreviation[trimmed]) return nbaTeamNameToAbbreviation[trimmed];
  if (nflTeamNameToAbbreviation[trimmed]) return nflTeamNameToAbbreviation[trimmed];
  if (trimmed === 'LA Clippers') return 'LAC';
  if (trimmed === 'LA Lakers') return 'LAL';

  const key = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (SOCCER_CLUB_ABBREVIATIONS[key]) return SOCCER_CLUB_ABBREVIATIONS[key];

  // Fallback: use the city / primary club word (strip leading AFC / FC / CF / SC), never the mascot
  const cleaned = trimmed.replace(/^(AFC|FC|CF|SC|AC|AS)\s+/i, '');
  const firstWord = (cleaned.split(/\s+/)[0] || trimmed).replace(/[^a-zA-Z0-9]/g, '');
  return firstWord.slice(0, 3).toUpperCase();
}

function normTeam(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function formatSpreadLabel(pts: number): string {
  if (pts === 0) return 'PK';
  return pts > 0 ? `+${pts}` : `${pts}`;
}

function americanToImpliedProb(odds?: number): number | null {
  if (!odds || !Number.isFinite(odds)) return null;
  if (odds < 0) return Math.abs(odds) / (Math.abs(odds) + 100);
  return 100 / (odds + 100);
}

function ModelProjectionStrip({
  game,
  isPro,
  onUpgrade,
}: {
  game: Game;
  isPro: boolean;
  onUpgrade: () => void;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [game.id]);

  if (game.sport === 'NHL') return null;
  if (!isPro) {
    return (
      <button
        type="button"
        onClick={onUpgrade}
        className="w-full flex items-center justify-between gap-3 rounded-lg border border-indigo-500/30 bg-indigo-500/[0.06] hover:bg-indigo-500/[0.12] px-4 py-3 text-left transition-colors"
      >
        <div className="flex items-center gap-2.5 text-sm min-w-0">
          <Lock className="h-4 w-4 text-indigo-300 shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold text-white">Model Pick</div>
            <p className="text-xs text-slate-400">Pro only</p>
          </div>
        </div>
        <span className="inline-flex w-fit items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold text-white shrink-0">
          <Crown className="h-3.5 w-3.5" />
          Unlock
        </span>
      </button>
    );
  }
  const pred = game.modelPrediction;
  if (!pred) return null;

  const projSpread =
    typeof pred.projectedSpread === 'number' && Number.isFinite(pred.projectedSpread)
      ? pred.projectedSpread
      : undefined;
  const totalPts =
    typeof game.odds?.total?.points === 'number' && game.odds.total.points > 0
      ? game.odds.total.points
      : undefined;
  const marketSpread =
    typeof game.odds?.spread?.points === 'number' && Number.isFinite(game.odds.spread.points)
      ? game.odds.spread.points
      : undefined;

  if (projSpread === undefined && !pred.recommendedSide) return null;

  const awayCode = getShortTeamCode(game.awayTeam.name);
  const homeCode = getShortTeamCode(game.homeTeam.name);

  const projHomeScore =
    projSpread !== undefined && totalPts !== undefined ? (totalPts - projSpread) / 2 : null;
  const projAwayScore =
    projSpread !== undefined && totalPts !== undefined ? (totalPts + projSpread) / 2 : null;

  const scale = game.sport === 'NFL' ? 6.5 : game.sport === 'MLB' ? 1.8 : 6.0;
  const homeWinProb =
    projSpread !== undefined ? 1 / (1 + Math.exp(projSpread / scale)) : null;
  const favIsHome = homeWinProb !== null ? homeWinProb >= 0.5 : true;
  const favCode = favIsHome ? homeCode : awayCode;
  const favWinPct =
    homeWinProb !== null ? Math.round((favIsHome ? homeWinProb : 1 - homeWinProb) * 100) : null;

  const betSig = (pred.betSignal || '').trim().toUpperCase();
  const isExplicitNoPlay = betSig === 'NO PLAY' || betSig === 'PASS';
  const isSoccerSport = (game.sport || '').toUpperCase() === 'EPL' || (game.sport || '').toUpperCase() === 'UCL';

  let pickLabel = '';
  let pickIsHome = false;
  if (!isExplicitNoPlay && pred.recommendedSide && (isSoccerSport || marketSpread !== undefined)) {
    const recN = normTeam(pred.recommendedSide);
    const homeN = normTeam(game.homeTeam.name);
    const awayN = normTeam(game.awayTeam.name);
    if (recN && (recN.includes(homeN) || homeN.includes(recN))) {
      pickIsHome = true;
      pickLabel =
        marketSpread !== undefined
          ? `${homeCode} ${formatSpreadLabel(marketSpread)}`
          : homeCode;
    } else if (recN && (recN.includes(awayN) || awayN.includes(recN))) {
      pickIsHome = false;
      pickLabel =
        marketSpread !== undefined
          ? `${awayCode} ${formatSpreadLabel(-marketSpread)}`
          : awayCode;
    }
  }

  let edgeText = '';
  if (pickLabel && projSpread !== undefined && marketSpread !== undefined) {
    const ptEdge = Math.abs(marketSpread - projSpread);
    if (ptEdge >= 0.1) edgeText = `${ptEdge.toFixed(1)} pt edge`;
  }

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.03] transition-colors"
      >
        <div>
          <div className="text-sm font-semibold text-white">Model Pick</div>
          <p className="text-xs text-slate-400">Score projection &amp; edge</p>
        </div>
        <ChevronDown
          className={cn(
            'h-4 w-4 text-slate-400 transition-transform duration-150 shrink-0',
            open && 'rotate-180 text-emerald-400'
          )}
        />
      </button>
      {open && (
        <div className="border-t border-white/10 px-4 py-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-sm">
            {projAwayScore !== null && projHomeScore !== null && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Projected
                </span>
                <span className="font-mono font-semibold text-slate-100 tabular-nums">
                  {awayCode} {projAwayScore.toFixed(1)} – {projHomeScore.toFixed(1)} {homeCode}
                </span>
              </div>
            )}

            {favWinPct !== null && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Win Prob
                </span>
                <span className="font-mono font-semibold text-slate-100 tabular-nums">
                  {favCode} {favWinPct}%
                </span>
              </div>
            )}
          </div>

          {pickLabel ? (
            <span className="inline-flex w-fit items-center gap-1.5 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300 tabular-nums shrink-0">
              <span>Pick:</span>
              <span className="font-semibold text-emerald-200">{pickLabel}</span>
              {edgeText && <span className="text-emerald-400/90">({edgeText})</span>}
            </span>
          ) : (
            <span className="inline-flex w-fit items-center rounded-md border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-slate-400 shrink-0">
              No Play
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function SoccerBallIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" />
      <polygon points="12,7.5 16,10.4 14.5,15.1 9.5,15.1 8,10.4" fill="currentColor" fillOpacity="0.22" />
      <path d="M12 7.5V2.5M16 10.4l4.5-1.5M14.5 15.1l2.8 4.1M9.5 15.1l-2.8 4.1M8 10.4L3.5 8.9" />
    </svg>
  );
}

function SoccerGoalSummary({
  game,
  awayGoals,
  homeGoals,
  awayColor,
  homeColor,
  awayAltColor,
  homeAltColor,
  loading,
  statusLabel,
  isLive,
  onTeamClick,
}: {
  game: Game;
  awayGoals: SoccerGoalItem[];
  homeGoals: SoccerGoalItem[];
  awayColor?: string;
  homeColor?: string;
  awayAltColor?: string;
  homeAltColor?: string;
  loading: boolean;
  statusLabel?: string;
  isLive?: boolean;
  onTeamClick?: (teamName: string) => void;
}) {
  const awayScore = game.liveScore?.away ?? 0;
  const homeScore = game.liveScore?.home ?? 0;
  const hasGoals = awayGoals.length > 0 || homeGoals.length > 0;
  const FallbackIcon = sportIconMap[game.sport] || sportIconMap.Default;
  const { awayHex: resolvedAwayColor, homeHex: resolvedHomeColor } = resolveMatchupTeamColors(
    game.awayTeam.name,
    game.homeTeam.name,
    awayColor,
    homeColor,
    awayAltColor,
    homeAltColor
  );

  return (
    <div
      style={buildDualTeamGradientStyle(resolvedAwayColor, resolvedHomeColor)}
      className="rounded-2xl border px-4 py-6 sm:px-6"
    >
      {/* Centered Score Row */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
        {/* Away Team (Right-aligned toward score) */}
        <div className="flex items-center justify-end gap-2.5 sm:gap-3 min-w-0">
          {onTeamClick ? (
            <button
              type="button"
              onClick={() => onTeamClick(game.awayTeam.name)}
              title={`View ${game.awayTeam.name} roster`}
              className="text-sm sm:text-lg font-medium text-white hover:underline decoration-white/40 underline-offset-4 text-right leading-tight truncate cursor-pointer"
            >
              {game.awayTeam.name}
            </button>
          ) : (
            <span className="text-sm sm:text-lg font-medium text-white text-right leading-tight truncate">
              {game.awayTeam.name}
            </span>
          )}
          {game.awayTeam.logo ? (
            <Image
              src={game.awayTeam.logo}
              alt={game.awayTeam.name}
              width={40}
              height={40}
              unoptimized
              className="h-8 w-8 sm:h-10 sm:w-10 object-contain shrink-0"
            />
          ) : (
            <FallbackIcon className="h-7 w-7 text-slate-400 shrink-0" />
          )}
        </div>

        {/* Center Score + Status */}
        <div className="flex flex-col items-center justify-center px-1">
          <span className="text-2xl sm:text-3xl font-semibold tracking-tight text-white tabular-nums leading-none">
            {awayScore} - {homeScore}
          </span>
          {isLive ? (
            <span className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-rose-400 tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse" />
              {statusLabel || game.statusDetail || 'Live'}
            </span>
          ) : (
            <span className="mt-1.5 text-xs text-slate-400">
              Full time
            </span>
          )}
        </div>

        {/* Home Team (Left-aligned away from score) */}
        <div className="flex items-center justify-start gap-2.5 sm:gap-3 min-w-0">
          {game.homeTeam.logo ? (
            <Image
              src={game.homeTeam.logo}
              alt={game.homeTeam.name}
              width={40}
              height={40}
              unoptimized
              className="h-8 w-8 sm:h-10 sm:w-10 object-contain shrink-0"
            />
          ) : (
            <FallbackIcon className="h-7 w-7 text-slate-400 shrink-0" />
          )}
          {onTeamClick ? (
            <button
              type="button"
              onClick={() => onTeamClick(game.homeTeam.name)}
              title={`View ${game.homeTeam.name} roster`}
              className="text-sm sm:text-lg font-medium text-white hover:underline decoration-white/40 underline-offset-4 text-left leading-tight truncate cursor-pointer"
            >
              {game.homeTeam.name}
            </button>
          ) : (
            <span className="text-sm sm:text-lg font-medium text-white text-left leading-tight truncate">
              {game.homeTeam.name}
            </span>
          )}
        </div>
      </div>

      {/* Goal Scorers & Minutes */}
      {loading ? (
        <div className="mt-5 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Loading goal scorers...</span>
        </div>
      ) : hasGoals ? (
        <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-start gap-3 sm:gap-6">
          {/* Away Goals (right-aligned under away team) */}
          <div className="space-y-1 text-right text-xs text-slate-300 tabular-nums">
            {awayGoals.map((g, i) => (
              <div key={`away-goal-${i}`}>
                <span>{g.player}</span>{' '}
                <span className="font-semibold text-white">{g.minute}</span>
                {g.isOwnGoal && <span className="text-slate-400"> (OG)</span>}
                {g.isPenalty && <span className="text-slate-400"> (P)</span>}
              </div>
            ))}
          </div>

          {/* Center Soccer Ball Icon */}
          <SoccerBallIcon className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />

          {/* Home Goals (left-aligned under home team) */}
          <div className="space-y-1 text-left text-xs text-slate-300 tabular-nums">
            {homeGoals.map((g, i) => (
              <div key={`home-goal-${i}`}>
                <span>{g.player}</span>{' '}
                <span className="font-semibold text-white">{g.minute}</span>
                {g.isOwnGoal && <span className="text-slate-400"> (OG)</span>}
                {g.isPenalty && <span className="text-slate-400"> (P)</span>}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function computeWhatCovered(game: Game): {
  winner: string | null;
  spread: string | null;
  spreadPush?: boolean;
  total: string | null;
  totalPush?: boolean;
  combinedScore: number | null;
} {
  if (!game.liveScore) {
    return { winner: null, spread: null, total: null, combinedScore: null };
  }
  const away = Number(game.liveScore.away);
  const home = Number(game.liveScore.home);
  if (!Number.isFinite(away) || !Number.isFinite(home)) {
    return { winner: null, spread: null, total: null, combinedScore: null };
  }

  const combinedScore = away + home;
  const awayCode = getShortTeamCode(game.awayTeam.name);
  const homeCode = getShortTeamCode(game.homeTeam.name);

  let winner: string | null = null;
  if (home > away) winner = `${homeCode} ML`;
  else if (away > home) winner = `${awayCode} ML`;
  else winner = 'Tie';

  let spread: string | null = null;
  let spreadPush = false;
  const homeSpread = game.odds?.spread?.points;
  if (typeof homeSpread === 'number' && Number.isFinite(homeSpread)) {
    const adjustedHome = home + homeSpread;
    if (adjustedHome > away) {
      spread = `${homeCode} ${formatSpreadLabel(homeSpread)}`;
    } else if (adjustedHome < away) {
      spread = `${awayCode} ${formatSpreadLabel(-homeSpread)}`;
    } else {
      spread = `Push (${formatSpreadLabel(homeSpread)})`;
      spreadPush = true;
    }
  }

  let total: string | null = null;
  let totalPush = false;
  const totalPts = game.odds?.total?.points;
  if (typeof totalPts === 'number' && Number.isFinite(totalPts) && totalPts > 0) {
    if (combinedScore > totalPts) {
      total = `Over ${totalPts} (${combinedScore})`;
    } else if (combinedScore < totalPts) {
      total = `Under ${totalPts} (${combinedScore})`;
    } else {
      total = `Push ${totalPts}`;
      totalPush = true;
    }
  }

  return { winner, spread, spreadPush, total, totalPush, combinedScore };
}

function BasketballFinalSummary({
  game,
  data,
  loading,
  onTeamClick,
}: {
  game: Game;
  data: BoxScoreData | null;
  loading: boolean;
  onTeamClick?: (teamName: string) => void;
}) {
  const awayScore = game.liveScore?.away ?? 0;
  const homeScore = game.liveScore?.home ?? 0;
  const awayCode = getShortTeamCode(game.awayTeam.name);
  const homeCode = getShortTeamCode(game.homeTeam.name);
  const FallbackIcon = sportIconMap[game.sport] || sportIconMap.Default;
  const covered = computeWhatCovered(game);
  const hasCovered = Boolean(covered.winner || covered.spread || covered.total);

  const leaderTeams = [
    {
      team: game.awayTeam,
      code: awayCode,
      color: data?.awayColor,
      altColor: data?.awayAltColor,
      leaders: data?.awayLeaders || [],
    },
    {
      team: game.homeTeam,
      code: homeCode,
      color: data?.homeColor,
      altColor: data?.homeAltColor,
      leaders: data?.homeLeaders || [],
    },
  ];

  const { awayHex: resolvedAwayColor, homeHex: resolvedHomeColor } = resolveMatchupTeamColors(
    game.awayTeam.name,
    game.homeTeam.name,
    data?.awayColor,
    data?.homeColor,
    data?.awayAltColor,
    data?.homeAltColor
  );

  return (
    <div className="space-y-4">
      {/* Scoreboard + What Covered Card */}
      <div
        style={buildDualTeamGradientStyle(resolvedAwayColor, resolvedHomeColor)}
        className="rounded-2xl border px-4 py-6 sm:px-6"
      >
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
          {/* Away Team */}
          <div className="flex items-center justify-end gap-2.5 sm:gap-3 min-w-0">
            {onTeamClick ? (
              <button
                type="button"
                onClick={() => onTeamClick(game.awayTeam.name)}
                title={`View ${game.awayTeam.name} roster`}
                className="text-sm sm:text-lg font-medium text-white hover:underline decoration-white/40 underline-offset-4 text-right leading-tight truncate cursor-pointer"
              >
                {game.awayTeam.name}
              </button>
            ) : (
              <span className="text-sm sm:text-lg font-medium text-white text-right leading-tight truncate">
                {game.awayTeam.name}
              </span>
            )}
            {game.awayTeam.logo ? (
              <Image
                src={game.awayTeam.logo}
                alt={game.awayTeam.name}
                width={40}
                height={40}
                unoptimized
                className="h-8 w-8 sm:h-10 sm:w-10 object-contain shrink-0"
              />
            ) : (
              <FallbackIcon className="h-7 w-7 text-slate-400 shrink-0" />
            )}
          </div>

          {/* Score */}
          <div className="flex flex-col items-center justify-center px-1">
            <span className="text-2xl sm:text-3xl font-semibold tracking-tight text-white tabular-nums leading-none">
              {awayScore} - {homeScore}
            </span>
            {game.statusState === 'in' ? (
              <span className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-rose-400 tabular-nums">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse" />
                {data?.statusDetail || game.statusDetail || 'Live'}
              </span>
            ) : (
              <span className="mt-1.5 text-xs text-slate-400">Final</span>
            )}
          </div>

          {/* Home Team */}
          <div className="flex items-center justify-start gap-2.5 sm:gap-3 min-w-0">
            {game.homeTeam.logo ? (
              <Image
                src={game.homeTeam.logo}
                alt={game.homeTeam.name}
                width={40}
                height={40}
                unoptimized
                className="h-8 w-8 sm:h-10 sm:w-10 object-contain shrink-0"
              />
            ) : (
              <FallbackIcon className="h-7 w-7 text-slate-400 shrink-0" />
            )}
            {onTeamClick ? (
              <button
                type="button"
                onClick={() => onTeamClick(game.homeTeam.name)}
                title={`View ${game.homeTeam.name} roster`}
                className="text-sm sm:text-lg font-medium text-white hover:underline decoration-white/40 underline-offset-4 text-left leading-tight truncate cursor-pointer"
              >
                {game.homeTeam.name}
              </button>
            ) : (
              <span className="text-sm sm:text-lg font-medium text-white text-left leading-tight truncate">
                {game.homeTeam.name}
              </span>
            )}
          </div>
        </div>

        {/* What Covered Strip (hidden while live — removes Live Pace strip) */}
        {hasCovered && game.statusState !== 'in' && (
          <div className="mt-5 pt-4 border-t border-white/[0.06] flex flex-wrap items-center justify-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mr-1">
              Covered
            </span>
            {covered.winner && (
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-300 tabular-nums">
                {covered.winner}
              </span>
            )}
            {covered.spread && (
              <span
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums',
                  covered.spreadPush
                    ? 'border-slate-600 bg-slate-800/60 text-slate-300'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                )}
              >
                Spread: {covered.spread}
              </span>
            )}
            {covered.total && (
              <span
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums',
                  covered.totalPush
                    ? 'border-slate-600 bg-slate-800/60 text-slate-300'
                    : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                )}
              >
                {covered.total}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function parseMinutesForSort(raw: string): number {
  if (!raw || raw === '-') return -1;
  if (raw.includes(':')) {
    const [m, s] = raw.split(':').map(Number);
    if (Number.isFinite(m) && Number.isFinite(s)) return m + s / 60;
    return -1;
  }
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : -1;
}

type BoxSortKey = 'pts' | 'reb' | 'ast' | 'min';

function parseShootingPct(raw: string): string | null {
  if (!raw || !raw.includes('-')) return null;
  const [made, att] = raw.split('-').map(Number);
  if (!Number.isFinite(made) || !Number.isFinite(att) || att <= 0) return null;
  return `${((made / att) * 100).toFixed(1)}%`;
}

function getPlayerSortValue(p: PlayerBoxScoreItem, key: BoxSortKey): number {
  if (key === 'pts') return p.ptsNum;
  if (key === 'reb') {
    const n = parseFloat(p.reb);
    return Number.isFinite(n) ? n : -1;
  }
  if (key === 'ast') {
    const n = parseFloat(p.ast);
    return Number.isFinite(n) ? n : -1;
  }
  return parseMinutesForSort(p.min);
}

function normalizeTeamHex(raw?: string): string | null {
  const clean = (raw || '').replace('#', '').trim();
  return /^[0-9a-fA-F]{6}$/.test(clean) ? clean : null;
}

function hexToRgba(raw: string | undefined, alpha: number, fallback = `rgba(93, 118, 169, ${alpha})`): string {
  const hex = normalizeTeamHex(raw);
  if (!hex) return fallback;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function isValidStatValue(val: string | null | undefined): val is string {
  if (!val) return false;
  const trimmed = val.trim();
  return trimmed !== '' && trimmed !== '-';
}

interface MobileStatEntry {
  key: string;
  label: string;
  value: string;
  valueClassName?: string;
}

function NbaBoxScoreSection({
  game,
  awayBoxScore,
  homeBoxScore,
  awayColor,
  awayAltColor,
  homeColor,
  homeAltColor,
  statusDetail,
  loading,
  isLive,
  selectedSide: controlledSide,
  onSelectSide,
  sortBy: controlledSortBy,
  onSortByChange,
}: {
  game: Game;
  awayBoxScore?: TeamPlayerBoxScore;
  homeBoxScore?: TeamPlayerBoxScore;
  awayColor?: string;
  awayAltColor?: string;
  homeColor?: string;
  homeAltColor?: string;
  statusDetail?: string;
  loading: boolean;
  isLive: boolean;
  selectedSide?: 'away' | 'home';
  onSelectSide?: (side: 'away' | 'home') => void;
  sortBy?: BoxSortKey;
  onSortByChange?: (key: BoxSortKey) => void;
}) {
  const [isOpen, setIsOpen] = useState(true);
  const [internalSide, setInternalSide] = useState<'away' | 'home'>('away');
  const [internalSortBy, setInternalSortBy] = useState<BoxSortKey>('pts');

  const selectedSide = controlledSide ?? internalSide;
  const setSelectedSide = (side: 'away' | 'home') => {
    setInternalSide(side);
    onSelectSide?.(side);
  };
  const sortBy = controlledSortBy ?? internalSortBy;
  const setSortBy = (key: BoxSortKey) => {
    setInternalSortBy(key);
    onSortByChange?.(key);
  };

  useEffect(() => {
    setIsOpen(true);
    setInternalSide('away');
    setInternalSortBy('pts');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id]);

  const comparePlayers = (a: PlayerBoxScoreItem, b: PlayerBoxScoreItem): number => {
    const diff = getPlayerSortValue(b, sortBy) - getPlayerSortValue(a, sortBy);
    if (diff !== 0) return diff;
    if (sortBy !== 'pts' && b.ptsNum !== a.ptsNum) return b.ptsNum - a.ptsNum;
    const minDiff = parseMinutesForSort(b.min) - parseMinutesForSort(a.min);
    if (minDiff !== 0) return minDiff;
    return a.name.localeCompare(b.name);
  };

  const activeBox = selectedSide === 'away' ? awayBoxScore : homeBoxScore;
  const activeTeam = selectedSide === 'away' ? game.awayTeam : game.homeTeam;
  const hasPlusMinus = [...(awayBoxScore?.players || []), ...(homeBoxScore?.players || [])].some(
    p => !p.didNotPlay && isValidStatValue(p.plusMinus)
  );
  const boxColSpan = hasPlusMinus ? 13 : 12;
  const dnpColSpan = hasPlusMinus ? 12 : 11;
  const sportLabel = game.sport.toUpperCase();
  const activeColor = selectedSide === 'away' ? awayColor : homeColor;
  const activeAltColor = selectedSide === 'away' ? awayAltColor : homeAltColor;
  const awayCode = getShortTeamCode(game.awayTeam.name);
  const homeCode = getShortTeamCode(game.homeTeam.name);

  const players = activeBox?.players || [];
  const played = players.filter(p => !p.didNotPlay);
  const dnp = players.filter(p => p.didNotPlay).sort((a, b) => a.name.localeCompare(b.name));
  const useOnCourtGrouping = isLive;
  const onCourtPlayers = useOnCourtGrouping ? played.filter(p => p.onCourt).sort(comparePlayers) : [];
  const benchPlayers = useOnCourtGrouping ? played.filter(p => !p.onCourt).sort(comparePlayers) : [];
  const flatSortedPlayers = !useOnCourtGrouping ? [...played].sort(comparePlayers) : [];
  const hasAnyBox = Boolean((awayBoxScore?.players?.length || 0) > 0 || (homeBoxScore?.players?.length || 0) > 0);

  // Highlight top 3 positive values in the active sort column with subtle warm gold accent
  const topIds = new Set(
    [...played]
      .sort(comparePlayers)
      .slice(0, 3)
      .filter(p => getPlayerSortValue(p, sortBy) > 0)
      .map(p => p.id)
  );

  const activeClockLabel = (statusDetail || game.statusDetail || (isLive ? 'Live' : 'Final'))
    .replace(/\s*-\s*1st\s+Quarter/i, ' · Q1')
    .replace(/\s*-\s*2nd\s+Quarter/i, ' · Q2')
    .replace(/\s*-\s*3rd\s+Quarter/i, ' · Q3')
    .replace(/\s*-\s*4th\s+Quarter/i, ' · Q4')
    .replace(/\s*-\s*Overtime/i, ' · OT')
    .replace(/\bHalftime\b/i, 'HT');

  const renderStatCell = (key: BoxSortKey | 'other', value: string, isTop: boolean) => {
    const isActiveCol = key !== 'other' && key === sortBy;
    return (
      <td
        className={cn(
          'px-2.5 py-2.5 text-center font-mono tabular-nums whitespace-nowrap',
          isActiveCol
            ? isTop
              ? 'bg-slate-800/45 font-bold text-amber-300'
              : 'bg-slate-800/45 font-bold text-white'
            : key === 'pts'
              ? 'font-semibold text-white'
              : 'text-slate-300'
        )}
      >
        {value}
      </td>
    );
  };

  const renderPlayerRow = (p: PlayerBoxScoreItem, highlightOnCourt: boolean) => {
    const isTop = topIds.has(p.id);
    const pmNum = parseFloat(p.plusMinus);
    const pmBadgeClass =
      !p.didNotPlay && Number.isFinite(pmNum)
        ? pmNum > 0
          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
          : pmNum < 0
            ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
            : 'bg-white/[0.06] border-white/10 text-slate-300'
        : 'bg-white/[0.04] border-white/10 text-slate-500';
    const subParts = [p.position, p.jersey ? `#${p.jersey}` : ''].filter(Boolean).join(' · ');

    return (
      <tr
        key={p.id}
        className={cn(
          'border-t border-white/[0.05] text-xs transition-colors',
          highlightOnCourt ? 'bg-emerald-500/[0.035] hover:bg-emerald-500/[0.06]' : 'hover:bg-white/[0.025]',
          p.didNotPlay && 'opacity-55'
        )}
      >
        <td
          className={cn(
            'sticky left-0 z-10 pl-3 pr-2.5 py-1.5 whitespace-nowrap border-r border-white/[0.05]',
            highlightOnCourt ? 'bg-[#0e171c]' : 'bg-[#0c111b]'
          )}
        >
          <div className="flex items-center gap-2 min-w-0 max-w-[168px] sm:max-w-[220px]">
            <div className="shrink-0 scale-[0.78] -mx-1 -my-1 origin-center">
              <JerseyBadge
                meta={{
                  athleteId: p.id,
                  jersey: p.jersey || '',
                  position: p.position || '',
                  teamAbbr: activeBox?.teamAbbr || '',
                  teamName: activeTeam.name,
                  teamColor: activeColor,
                  teamAltColor: activeAltColor,
                  teamLogo: activeTeam.logo || null,
                }}
                fallbackLogo={activeTeam.logo || null}
              />
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="font-semibold text-slate-100 truncate text-[12px] sm:text-[13px]">
                <span className="sm:hidden">{p.shortName}</span>
                <span className="hidden sm:inline">{p.name}</span>
              </div>
              {subParts && (
                <div className="text-[10px] text-slate-400 font-medium tabular-nums mt-0.5 truncate">
                  {subParts}
                </div>
              )}
            </div>
          </div>
        </td>
        {p.didNotPlay ? (
          <td colSpan={dnpColSpan} className="px-3 py-2.5 text-[11px] text-slate-400 italic tracking-wide uppercase">
            DNP{p.reason ? ` — ${p.reason}` : ''}
          </td>
        ) : (
          <>
            {renderStatCell('min', p.min, isTop)}
            {renderStatCell('pts', p.pts, isTop)}
            {renderStatCell('reb', p.reb, isTop)}
            {renderStatCell('ast', p.ast, isTop)}
            {renderStatCell('other', p.fg, false)}
            {renderStatCell('other', p.threePt, false)}
            {renderStatCell('other', p.ft, false)}
            {renderStatCell('other', p.stl, false)}
            {renderStatCell('other', p.blk, false)}
            {renderStatCell('other', p.to, false)}
            {renderStatCell('other', p.pf, false)}
            {hasPlusMinus && (
              <td className="pl-2 pr-3 py-2 text-center whitespace-nowrap">
                <span
                  className={cn(
                    'inline-flex min-w-[34px] justify-center rounded-full border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums leading-none',
                    pmBadgeClass
                  )}
                >
                  {p.plusMinus}
                </span>
              </td>
            )}
          </>
        )}
      </tr>
    );
  };

  const renderSortHeader = (key: BoxSortKey, label: string) => {
    const active = sortBy === key;
    return (
      <th
        className={cn(
          'px-2.5 py-2.5 text-center whitespace-nowrap transition-colors',
          active ? 'bg-slate-800/60 text-white' : 'text-slate-400 hover:text-slate-200'
        )}
      >
        <button
          type="button"
          onClick={() => setSortBy(key)}
          className="inline-flex items-center justify-center gap-0.5 uppercase tracking-wider font-semibold cursor-pointer"
        >
          <span>{label}</span>
          {active && <span className="text-[10px] leading-none text-slate-300">↓</span>}
        </button>
      </th>
    );
  };

  const fgPct = activeBox?.totals ? parseShootingPct(activeBox.totals.fg) : null;
  const threePct = activeBox?.totals ? parseShootingPct(activeBox.totals.threePt) : null;
  const ftPct = activeBox?.totals ? parseShootingPct(activeBox.totals.ft) : null;

  const mobileStatColumns = useMemo(() => {
    const allCols: Array<{
      key: string;
      label: string;
      widthClass: string;
      getValue: (p: PlayerBoxScoreItem) => { text: string; className?: string };
    }> = [
      { key: 'min', label: 'MIN', widthClass: 'w-[46px]', getValue: p => ({ text: isValidStatValue(p.min) ? p.min : '—' }) },
      { key: 'pts', label: 'PTS', widthClass: 'w-[36px]', getValue: p => ({ text: isValidStatValue(p.pts) ? p.pts : '—' }) },
      { key: 'reb', label: 'REB', widthClass: 'w-[36px]', getValue: p => ({ text: isValidStatValue(p.reb) ? p.reb : '—' }) },
      { key: 'ast', label: 'AST', widthClass: 'w-[36px]', getValue: p => ({ text: isValidStatValue(p.ast) ? p.ast : '—' }) },
      { key: 'stl', label: 'STL', widthClass: 'w-[34px]', getValue: p => ({ text: isValidStatValue(p.stl) ? p.stl : '—' }) },
      { key: 'blk', label: 'BLK', widthClass: 'w-[34px]', getValue: p => ({ text: isValidStatValue(p.blk) ? p.blk : '—' }) },
      {
        key: 'pm',
        label: '+/-',
        widthClass: 'w-[40px]',
        getValue: p => {
          if (!isValidStatValue(p.plusMinus)) return { text: '—' };
          const pmNum = parseFloat(p.plusMinus);
          const color = Number.isFinite(pmNum)
            ? pmNum > 0
              ? 'text-emerald-400'
              : pmNum < 0
                ? 'text-rose-400'
                : 'text-white'
            : 'text-white';
          return { text: p.plusMinus, className: color };
        },
      },
      { key: 'fg', label: 'FG', widthClass: 'w-[48px]', getValue: p => ({ text: isValidStatValue(p.fg) ? p.fg : '—' }) },
      { key: '3pt', label: '3PT', widthClass: 'w-[44px]', getValue: p => ({ text: isValidStatValue(p.threePt) ? p.threePt : '—' }) },
      {
        key: 'fgpct',
        label: 'FG%',
        widthClass: 'w-[52px]',
        getValue: p => {
          const pct = parseShootingPct(p.fg);
          return { text: isValidStatValue(pct) ? pct : '—' };
        },
      },
    ];
    if (played.length === 0) return allCols;
    return allCols.filter(col =>
      played.some(p => {
        const val = col.getValue(p).text;
        return val !== '—';
      })
    );
  }, [played]);

  const renderMobilePlayerRow = (p: PlayerBoxScoreItem, highlightOnCourt: boolean) => {
    const metaParts = [p.position, p.jersey ? `#${p.jersey}` : ''].filter(Boolean).join(' · ');

    return (
      <div
        key={p.id}
        className={cn(
          'py-3',
          highlightOnCourt && 'bg-emerald-500/[0.04]',
          p.didNotPlay && 'opacity-55'
        )}
      >
        <div className="sticky left-0 w-fit max-w-[calc(100vw-24px)] flex items-center gap-2.5 px-3">
          <div className="w-9 h-9 shrink-0 flex items-center justify-center">
            <JerseyBadge
              meta={{
                athleteId: p.id,
                jersey: p.jersey || '',
                position: p.position || '',
                teamAbbr: activeBox?.teamAbbr || '',
                teamName: activeTeam.name,
                teamColor: activeColor,
                teamAltColor: activeAltColor,
                teamLogo: activeTeam.logo || null,
              }}
              fallbackLogo={activeTeam.logo || null}
            />
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-medium text-zinc-100 truncate">
              {p.shortName}
            </span>
            {metaParts && (
              <span className="text-xs text-zinc-500 shrink-0 tabular-nums">
                · {metaParts}
              </span>
            )}
            {p.starter && (
              <span className="px-1.5 py-0.5 rounded-full bg-white/10 text-[10px] font-medium text-zinc-300 leading-none shrink-0">
                S
              </span>
            )}
          </div>
        </div>

        {p.didNotPlay ? (
          <p className="sticky left-0 w-fit max-w-[calc(100vw-24px)] pl-[58px] pr-3 mt-1 text-xs text-zinc-500 italic">
            DNP{p.reason ? ` — ${p.reason}` : ''}
          </p>
        ) : (
          <div className="flex items-start gap-3 pl-[58px] pr-3 mt-1">
            {mobileStatColumns.map(col => {
              const { text, className } = col.getValue(p);
              return (
                <div key={col.key} className={cn('flex flex-col shrink-0', col.widthClass)}>
                  <span
                    className={cn(
                      'text-[17px] font-bold leading-tight tabular-nums text-white whitespace-nowrap',
                      text === '—' && 'text-zinc-600',
                      className
                    )}
                  >
                    {text}
                  </span>
                  <span className="text-[10px] font-medium uppercase tracking-wide text-zinc-500 mt-0.5 whitespace-nowrap">
                    {col.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Mobile (< 640px): Edge-to-edge Real Sports stacked layout with unified horizontal swipe across all players */}
      <div className="sm:hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-teal-400" />
            <span>Loading {sportLabel} box score...</span>
          </div>
        ) : !hasAnyBox ? (
          <div className="py-10 px-3 text-center text-sm text-zinc-400">
            Player box score is not available yet.
          </div>
        ) : (
          <div className="overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            <div className="w-max min-w-full divide-y divide-white/[0.06]">
              {useOnCourtGrouping ? (
                <>
                  {onCourtPlayers.length > 0 && (
                    <>
                      <div className="bg-emerald-500/[0.08] py-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-emerald-300 border-b border-emerald-500/15">
                        <span className="sticky left-0 inline-flex items-center gap-1.5 px-3">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                          On Court ({onCourtPlayers.length})
                        </span>
                      </div>
                      {onCourtPlayers.map(p => renderMobilePlayerRow(p, true))}
                    </>
                  )}
                  {benchPlayers.length > 0 && (
                    <>
                      <div className="bg-white/[0.04] py-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-400 border-b border-white/[0.06]">
                        <span className="sticky left-0 inline-block px-3">
                          Bench ({benchPlayers.length})
                        </span>
                      </div>
                      {benchPlayers.map(p => renderMobilePlayerRow(p, false))}
                    </>
                  )}
                </>
              ) : (
                flatSortedPlayers.map(p => renderMobilePlayerRow(p, isLive && p.onCourt))
              )}

              {dnp.length > 0 && (
                <>
                  <div className="bg-white/[0.025] py-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-500 border-b border-white/[0.06]">
                    <span className="sticky left-0 inline-block px-3">
                      Did Not Play ({dnp.length})
                    </span>
                  </div>
                  {dnp.map(p => renderMobilePlayerRow(p, false))}
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Desktop (sm+): Existing Accordion Card + Horizontal Table */}
      <div className="hidden sm:block rounded-xl border border-white/10 bg-[#0c111b] overflow-hidden shadow-lg">
      {/* Top Header Bar */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(prev => !prev)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsOpen(prev => !prev);
          }
        }}
        className="w-full flex flex-wrap items-center justify-between gap-2 bg-[#101624] hover:bg-[#131b2c] px-3.5 sm:px-4 py-3 cursor-pointer transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ClipboardList className="h-4 w-4 text-slate-300 shrink-0" />
          <h3 className="text-xs sm:text-sm font-bold uppercase tracking-[0.06em] text-white shrink-0">
            Box Score
          </h3>
        </div>

        <ChevronDown
          className={cn(
            'h-4 w-4 text-slate-400 transition-transform duration-150 shrink-0 ml-auto',
            isOpen && 'rotate-180 text-white'
          )}
        />
      </div>

      {isOpen && (
        loading ? (
          <div className="flex items-center justify-center gap-2 border-t border-white/10 py-10 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
            <span>Loading {sportLabel} box score...</span>
          </div>
        ) : !hasAnyBox ? (
          <div className="border-t border-white/10 py-8 text-center text-sm text-slate-400">
            Player box score is not available yet.
          </div>
        ) : (
          <div className="border-t border-white/10">
            {/* Team Switcher Score Strip */}
            <div className="grid grid-cols-2 items-center gap-2 sm:gap-3 px-2.5 sm:px-3.5 py-2.5 bg-[#0e1421] border-b border-white/10">
              {([
                {
                  side: 'away' as const,
                  team: game.awayTeam,
                  code: awayCode,
                  score: game.liveScore?.away,
                  color: awayColor,
                },
                {
                  side: 'home' as const,
                  team: game.homeTeam,
                  code: homeCode,
                  score: game.liveScore?.home,
                  color: homeColor,
                },
              ]).map((tab) => {
                const active = selectedSide === tab.side;
                return (
                  <button
                    key={tab.side}
                    type="button"
                    onClick={() => setSelectedSide(tab.side)}
                    style={
                      active
                        ? {
                            background: `linear-gradient(90deg, ${hexToRgba(tab.color, 0.34)} 0%, ${hexToRgba(tab.color, 0.16)} 100%)`,
                            borderColor: hexToRgba(tab.color, 0.72),
                          }
                        : undefined
                    }
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-lg border px-2.5 sm:px-3.5 py-2 transition-colors min-w-0 cursor-pointer',
                      active
                        ? 'text-white shadow-md'
                        : 'bg-[#121826]/70 border-white/[0.08] text-slate-400 hover:text-slate-200 hover:border-white/20'
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {tab.team.logo && (
                        <Image
                          src={tab.team.logo}
                          alt={tab.team.name}
                          width={24}
                          height={24}
                          unoptimized
                          className="h-5 w-5 sm:h-6 sm:w-6 object-contain shrink-0"
                        />
                      )}
                      <span className="truncate font-bold uppercase tracking-wide text-xs sm:text-[13px] sm:hidden">
                        {tab.code}
                      </span>
                      <span className="truncate font-bold uppercase tracking-wide text-xs sm:text-[13px] hidden sm:inline">
                        {tab.team.name}
                      </span>
                    </div>
                    {typeof tab.score === 'number' && (
                      <span
                        className={cn(
                          'font-mono text-base sm:text-xl font-bold tabular-nums leading-none shrink-0',
                          active ? 'text-white' : 'text-slate-300'
                        )}
                      >
                        {tab.score}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Scrollable Stats Table with Sticky Player Column */}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-white/10 bg-[#101624] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="sticky left-0 z-10 bg-[#101624] pl-3 pr-2.5 py-2.5 border-r border-white/[0.05] whitespace-nowrap">
                      Player
                    </th>
                    {renderSortHeader('min', 'MIN')}
                    {renderSortHeader('pts', 'PTS')}
                    {renderSortHeader('reb', 'REB')}
                    {renderSortHeader('ast', 'AST')}
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">FG</th>
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">3PT</th>
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">FT</th>
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">STL</th>
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">BLK</th>
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">TO</th>
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">PF</th>
                    {hasPlusMinus && <th className="pl-2 pr-3 py-2.5 text-center whitespace-nowrap">+/-</th>}
                  </tr>
                </thead>
                <tbody>
                  {useOnCourtGrouping ? (
                    <>
                      {onCourtPlayers.length > 0 && (
                        <>
                          <tr className="bg-emerald-500/[0.09] border-t border-emerald-500/20">
                            <td colSpan={boxColSpan} className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-emerald-300">
                              <span className="inline-flex items-center gap-1.5">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                On Court ({onCourtPlayers.length})
                              </span>
                            </td>
                          </tr>
                          {onCourtPlayers.map(p => renderPlayerRow(p, true))}
                        </>
                      )}
                      {benchPlayers.length > 0 && (
                        <>
                          <tr className="bg-white/[0.04] border-t border-white/[0.08]">
                            <td colSpan={boxColSpan} className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-300">
                              Bench ({benchPlayers.length})
                            </td>
                          </tr>
                          {benchPlayers.map(p => renderPlayerRow(p, false))}
                        </>
                      )}
                    </>
                  ) : (
                    flatSortedPlayers.map(p => renderPlayerRow(p, isLive && p.onCourt))
                  )}

                  {dnp.length > 0 && (
                    <>
                      <tr className="bg-white/[0.025] border-t border-white/[0.08]">
                        <td colSpan={boxColSpan} className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">
                          Did Not Play ({dnp.length})
                        </td>
                      </tr>
                      {dnp.map(p => renderPlayerRow(p, false))}
                    </>
                  )}
                </tbody>
                {activeBox?.totals && (
                  <tfoot>
                    <tr className="border-t border-white/15 bg-[#121928] text-xs font-bold text-white">
                      <td className="sticky left-0 z-10 bg-[#121928] pl-3 pr-2.5 py-2.5 border-r border-white/[0.05] uppercase text-[11px] tracking-[0.08em] text-slate-200">
                        Totals
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono text-slate-500">-</td>
                      <td className="px-2.5 py-2.5 text-center font-mono tabular-nums text-[13px]">{activeBox.totals.pts}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono tabular-nums">{activeBox.totals.reb}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono tabular-nums">{activeBox.totals.ast}</td>
                      <td className="px-2.5 py-2 text-center font-mono tabular-nums leading-tight">
                        <div>{activeBox.totals.fg}</div>
                        {fgPct && <div className="text-[10px] font-normal text-slate-400 mt-0.5">{fgPct}</div>}
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono tabular-nums leading-tight">
                        <div>{activeBox.totals.threePt}</div>
                        {threePct && <div className="text-[10px] font-normal text-slate-400 mt-0.5">{threePct}</div>}
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono tabular-nums leading-tight">
                        <div>{activeBox.totals.ft}</div>
                        {ftPct && <div className="text-[10px] font-normal text-slate-400 mt-0.5">{ftPct}</div>}
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono tabular-nums">{activeBox.totals.stl}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono tabular-nums">{activeBox.totals.blk}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono tabular-nums">{activeBox.totals.to}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono tabular-nums">{activeBox.totals.pf}</td>
                      {hasPlusMinus && <td className="pl-2 pr-3 py-2.5 text-center font-mono text-slate-500">-</td>}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        )
      )}
      </div>
    </>
  );
}

function NflBoxScoreSection({
  game,
  awayNflBoxScore,
  homeNflBoxScore,
  awayColor,
  awayAltColor,
  homeColor,
  homeAltColor,
  loading,
  isLive,
  selectedSide: controlledSide,
  onSelectSide,
}: {
  game: Game;
  awayNflBoxScore?: TeamNflBoxScore;
  homeNflBoxScore?: TeamNflBoxScore;
  awayColor?: string;
  awayAltColor?: string;
  homeColor?: string;
  homeAltColor?: string;
  loading: boolean;
  isLive: boolean;
  selectedSide?: 'away' | 'home';
  onSelectSide?: (side: 'away' | 'home') => void;
}) {
  const [isOpen, setIsOpen] = useState(true);
  const [internalSide, setInternalSide] = useState<'away' | 'home'>('away');

  const selectedSide = controlledSide ?? internalSide;
  const setSelectedSide = (side: 'away' | 'home') => {
    setInternalSide(side);
    onSelectSide?.(side);
  };

  useEffect(() => {
    setIsOpen(true);
    setInternalSide('away');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id]);

  const sportLabel = game.sport.toUpperCase();

  const activeBox = selectedSide === 'away' ? awayNflBoxScore : homeNflBoxScore;
  const activeTeam = selectedSide === 'away' ? game.awayTeam : game.homeTeam;
  const activeColor = selectedSide === 'away' ? awayColor : homeColor;
  const activeAltColor = selectedSide === 'away' ? awayAltColor : homeAltColor;
  const awayCode = getShortTeamCode(game.awayTeam.name);
  const homeCode = getShortTeamCode(game.homeTeam.name);
  const hasAnyBox = Boolean(
    (awayNflBoxScore?.groups?.length || 0) > 0 || (homeNflBoxScore?.groups?.length || 0) > 0
  );

  return (
    <>
      {/* Mobile (< 640px): Edge-to-edge stacked NFL box score rows */}
      <div className="sm:hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-teal-400" />
            <span>Loading {sportLabel} box score...</span>
          </div>
        ) : !hasAnyBox ? (
          <div className="py-10 px-3 text-center text-sm text-zinc-400">
            Player box score is not available yet.
          </div>
        ) : (
          <div>
            {(activeBox?.groups || []).map(group => (
              <div key={group.key}>
                <div className="bg-white/[0.04] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-400 border-b border-white/[0.06]">
                  {group.label} ({group.players.length})
                </div>
                <div className="overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                  <div className="w-max min-w-full divide-y divide-white/[0.06]">
                    {group.players.map(p => {
                      const metaParts = [p.position, p.jersey ? `#${p.jersey}` : ''].filter(Boolean).join(' · ');
                      return (
                        <div key={p.id} className="py-3">
                          <div className="sticky left-0 w-fit max-w-[calc(100vw-24px)] flex items-center gap-2.5 px-3">
                            <div className="w-9 h-9 shrink-0 flex items-center justify-center">
                              <JerseyBadge
                                meta={{
                                  athleteId: p.id,
                                  jersey: p.jersey || '',
                                  position: p.position || '',
                                  teamAbbr: activeBox?.teamAbbr || '',
                                  teamName: activeTeam.name,
                                  teamColor: activeColor,
                                  teamAltColor: activeAltColor,
                                  teamLogo: activeTeam.logo || null,
                                }}
                                fallbackLogo={activeTeam.logo || null}
                              />
                            </div>
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-sm font-medium text-zinc-100 truncate">
                                {p.shortName}
                              </span>
                              {metaParts && (
                                <span className="text-xs text-zinc-500 shrink-0 tabular-nums">
                                  · {metaParts}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-start gap-3 pl-[58px] pr-3 mt-1">
                            {group.labels.map((lbl, i) => {
                              const rawVal = p.stats[i];
                              const hasVal = isValidStatValue(rawVal);
                              const val = hasVal ? rawVal : '—';
                              const isPmCol = lbl === '+/-';
                              const pmVal = isPmCol && hasVal ? parseFloat(rawVal) : NaN;
                              const colorClass = !hasVal
                                ? 'text-zinc-600'
                                : isPmCol && Number.isFinite(pmVal)
                                  ? pmVal > 0
                                    ? 'text-emerald-400'
                                    : pmVal < 0
                                      ? 'text-rose-400'
                                      : 'text-white'
                                  : i === group.highlightIdx
                                    ? 'text-teal-300'
                                    : 'text-white';
                              return (
                                <div key={`${p.id}-${lbl}`} className="flex flex-col shrink-0 w-[48px]">
                                  <span
                                    className={cn(
                                      'text-[17px] font-bold leading-tight tabular-nums whitespace-nowrap',
                                      colorClass
                                    )}
                                  >
                                    {val}
                                  </span>
                                  <span className="text-[10px] font-medium uppercase tracking-wide text-zinc-500 mt-0.5 whitespace-nowrap">
                                    {lbl}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Desktop (sm+): Existing Accordion Card + Horizontal Table */}
      <div className="hidden sm:block rounded-xl border border-white/10 bg-[#0c111b] overflow-hidden shadow-lg">
      {/* Top Header Bar */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(prev => !prev)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsOpen(prev => !prev);
          }
        }}
        className="w-full flex items-center justify-between gap-2 bg-[#101624] hover:bg-[#131b2c] px-3.5 sm:px-4 py-3 cursor-pointer transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ClipboardList className="h-4 w-4 text-slate-300 shrink-0" />
          <h3 className="text-xs sm:text-sm font-bold uppercase tracking-[0.06em] text-white shrink-0">
            Box Score
          </h3>
        </div>
        <ChevronDown
          className={cn(
            'h-4 w-4 text-slate-400 transition-transform duration-150 shrink-0 ml-auto',
            isOpen && 'rotate-180 text-white'
          )}
        />
      </div>

      {isOpen && (
        loading ? (
          <div className="flex items-center justify-center gap-2 border-t border-white/10 py-10 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
            <span>Loading {sportLabel} box score...</span>
          </div>
        ) : !hasAnyBox ? (
          <div className="border-t border-white/10 py-8 text-center text-sm text-slate-400">
            Player box score is not available yet.
          </div>
        ) : (
          <div className="border-t border-white/10">
            {/* Team Switcher Score Strip */}
            <div className="grid grid-cols-2 items-center gap-2 sm:gap-3 px-2.5 sm:px-3.5 py-2.5 bg-[#0e1421] border-b border-white/10">
              {([
                {
                  side: 'away' as const,
                  team: game.awayTeam,
                  code: awayCode,
                  score: game.liveScore?.away,
                  color: awayColor,
                },
                {
                  side: 'home' as const,
                  team: game.homeTeam,
                  code: homeCode,
                  score: game.liveScore?.home,
                  color: homeColor,
                },
              ]).map((tab) => {
                const active = selectedSide === tab.side;
                return (
                  <button
                    key={tab.side}
                    type="button"
                    onClick={() => setSelectedSide(tab.side)}
                    style={
                      active
                        ? {
                            background: `linear-gradient(90deg, ${hexToRgba(tab.color, 0.34)} 0%, ${hexToRgba(tab.color, 0.16)} 100%)`,
                            borderColor: hexToRgba(tab.color, 0.72),
                          }
                        : undefined
                    }
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-lg border px-2.5 sm:px-3.5 py-2 transition-colors min-w-0 cursor-pointer',
                      active
                        ? 'text-white shadow-md'
                        : 'bg-[#121826]/70 border-white/[0.08] text-slate-400 hover:text-slate-200 hover:border-white/20'
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {tab.team.logo && (
                        <Image
                          src={tab.team.logo}
                          alt={tab.team.name}
                          width={24}
                          height={24}
                          unoptimized
                          className="h-5 w-5 sm:h-6 sm:w-6 object-contain shrink-0"
                        />
                      )}
                      <span className="truncate font-bold uppercase tracking-wide text-xs sm:text-[13px] sm:hidden">
                        {tab.code}
                      </span>
                      <span className="truncate font-bold uppercase tracking-wide text-xs sm:text-[13px] hidden sm:inline">
                        {tab.team.name}
                      </span>
                    </div>
                    {typeof tab.score === 'number' && (
                      <span
                        className={cn(
                          'font-mono text-base sm:text-xl font-bold tabular-nums leading-none shrink-0',
                          active ? 'text-white' : 'text-slate-300'
                        )}
                      >
                        {tab.score}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Category Groups: Passing, Rushing, Receiving, Defense, Kicking */}
            <div className="divide-y divide-white/[0.08]">
              {(() => {
                const groups = activeBox?.groups || [];
                const maxCols = Math.max(8, ...groups.map(g => g.labels.length));
                const padIndices = (len: number) => Array.from({ length: Math.max(0, maxCols - len) });

                return groups.map(group => {
                  const topLeaderId = group.players[0]?.sortValue > 0 ? group.players[0]?.id : null;
                  return (
                    <div key={group.key}>
                      <div className="bg-white/[0.04] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-300 border-b border-white/[0.05]">
                        {group.label} ({group.players.length})
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[760px] table-fixed border-collapse text-left">
                          <colgroup>
                            <col className="w-[176px] sm:w-[220px]" />
                            {Array.from({ length: maxCols }).map((_, i) => (
                              <col key={`${group.key}-col-${i}`} />
                            ))}
                          </colgroup>
                          <thead>
                            <tr className="border-b border-white/[0.06] bg-[#101624] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              <th className="sticky left-0 z-10 bg-[#101624] pl-3 pr-2.5 py-2 border-r border-white/[0.05] whitespace-nowrap">
                                Player
                              </th>
                              {group.labels.map((lbl, i) => (
                                <th
                                  key={`${group.key}-${lbl}`}
                                  className={cn(
                                    'px-2 py-2 text-center whitespace-nowrap',
                                    i === group.highlightIdx ? 'bg-slate-800/60 text-white' : 'text-slate-400'
                                  )}
                                >
                                  {lbl}
                                </th>
                              ))}
                              {padIndices(group.labels.length).map((_, i) => (
                                <th key={`${group.key}-pad-h-${i}`} className="px-2 py-2" aria-hidden="true" />
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {group.players.map(p => {
                              const isTop = p.id === topLeaderId;
                              const subParts = [p.position, p.jersey ? `#${p.jersey}` : ''].filter(Boolean).join(' · ');
                              return (
                                <tr
                                  key={p.id}
                                  className="border-t border-white/[0.05] text-xs hover:bg-white/[0.025] transition-colors"
                                >
                                  <td className="sticky left-0 z-10 bg-[#0c111b] pl-3 pr-2.5 py-1.5 whitespace-nowrap border-r border-white/[0.05]">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <div className="shrink-0 scale-[0.78] -mx-1 -my-1 origin-center">
                                        <JerseyBadge
                                          meta={{
                                            athleteId: p.id,
                                            jersey: p.jersey || '',
                                            position: p.position || '',
                                            teamAbbr: activeBox?.teamAbbr || '',
                                            teamName: activeTeam.name,
                                            teamColor: activeColor,
                                            teamAltColor: activeAltColor,
                                            teamLogo: activeTeam.logo || null,
                                          }}
                                          fallbackLogo={activeTeam.logo || null}
                                        />
                                      </div>
                                      <div className="min-w-0 flex-1 leading-tight">
                                        <div className="font-semibold text-slate-100 truncate text-[12px] sm:text-[13px]">
                                          <span className="sm:hidden">{p.shortName}</span>
                                          <span className="hidden sm:inline">{p.name}</span>
                                        </div>
                                        {subParts && (
                                          <div className="text-[10px] text-slate-400 font-medium tabular-nums mt-0.5 truncate">
                                            {subParts}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  {p.stats.map((val, i) => (
                                    <td
                                      key={`${p.id}-${i}`}
                                      className={cn(
                                        'px-2 py-2.5 text-center font-mono tabular-nums whitespace-nowrap',
                                        i === group.highlightIdx
                                          ? isTop
                                            ? 'bg-slate-800/45 font-bold text-amber-300'
                                            : 'bg-slate-800/45 font-bold text-white'
                                          : 'text-slate-300'
                                      )}
                                    >
                                      {val}
                                    </td>
                                  ))}
                                  {padIndices(p.stats.length).map((_, i) => (
                                    <td key={`${p.id}-pad-d-${i}`} className="px-2 py-2.5" aria-hidden="true" />
                                  ))}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )
      )}
      </div>
    </>
  );
}

function LiveBoxScoreSection({
  game,
  defaultCollapsed = false,
  showGoalSummary = false,
  showBasketballFinal = false,
  onLiveUpdate,
  onTeamClick,
  selectedSide,
  onSelectSide,
  sortBy,
  onSortByChange,
}: {
  game: Game;
  defaultCollapsed?: boolean;
  showGoalSummary?: boolean;
  showBasketballFinal?: boolean;
  onLiveUpdate?: (patch: GameLiveUpdate) => void;
  onTeamClick?: (teamName: string) => void;
  selectedSide?: 'away' | 'home';
  onSelectSide?: (side: 'away' | 'home') => void;
  sortBy?: BoxSortKey;
  onSortByChange?: (key: BoxSortKey) => void;
}) {
  const [data, setData] = useState<BoxScoreData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(!defaultCollapsed);
  const isLive = game.statusState === 'in';
  const onLiveUpdateRef = useRef(onLiveUpdate);
  onLiveUpdateRef.current = onLiveUpdate;
  const gameRef = useRef(game);
  gameRef.current = game;
  const loadedKeyRef = useRef<string>('');

  useEffect(() => {
    setIsOpen(!defaultCollapsed);
  }, [game.id, defaultCollapsed]);

  useEffect(() => {
    let active = true;
    const key = `${game.sport}:${game.id}`;
    const isInitialLoad = loadedKeyRef.current !== key;

    const load = (showSpinner: boolean) => {
      if (!/^\d+$/.test(String(game.id))) {
        setLoading(false);
        return;
      }
      if (showSpinner) setLoading(true);
      fetch(`/api/game-boxscore?sport=${encodeURIComponent(game.sport)}&eventId=${encodeURIComponent(game.id)}`)
        .then(r => r.json())
        .then(j => {
          if (!active) return;
          if (j?.success) {
            const curGame = gameRef.current;
            setData({
              statusState: j.statusState || curGame.statusState,
              statusDetail: j.statusDetail || curGame.statusDetail,
              awayScore: j.awayScore ?? '',
              homeScore: j.homeScore ?? '',
              awayColor: j.awayColor,
              awayAltColor: j.awayAltColor,
              homeColor: j.homeColor,
              homeAltColor: j.homeAltColor,
              stats: Array.isArray(j.stats) ? j.stats : [],
              awayLeaders: Array.isArray(j.awayLeaders) ? j.awayLeaders : [],
              homeLeaders: Array.isArray(j.homeLeaders) ? j.homeLeaders : [],
              awayGoals: Array.isArray(j.awayGoals) ? j.awayGoals : [],
              homeGoals: Array.isArray(j.homeGoals) ? j.homeGoals : [],
              awayBoxScore: j.awayBoxScore,
              homeBoxScore: j.homeBoxScore,
              awayNflBoxScore: j.awayNflBoxScore,
              homeNflBoxScore: j.homeNflBoxScore,
              awayNhlBoxScore: j.awayNhlBoxScore,
              homeNhlBoxScore: j.homeNhlBoxScore,
            });
            setError(null);
            loadedKeyRef.current = key;
            // Propagate fresher live score/status directly to the dashboard card behind the modal
            const awayNum = parseInt(String(j.awayScore ?? ''), 10);
            const homeNum = parseInt(String(j.homeScore ?? ''), 10);
            const nextState = (j.statusState || curGame.statusState) as Game['statusState'];
            const nextDetail = j.statusDetail || curGame.statusDetail;
            if (
              onLiveUpdateRef.current &&
              Number.isFinite(awayNum) &&
              Number.isFinite(homeNum) &&
              (nextState !== curGame.statusState ||
                nextDetail !== curGame.statusDetail ||
                awayNum !== curGame.liveScore?.away ||
                homeNum !== curGame.liveScore?.home)
            ) {
              onLiveUpdateRef.current({
                id: curGame.id,
                statusState: nextState,
                statusDetail: nextDetail,
                completed: nextState === 'post',
                liveScore: { home: homeNum, away: awayNum },
              });
            }
          } else {
            setError(j?.error || 'Live stats unavailable right now.');
          }
        })
        .catch(() => {
          if (active) setError('Could not load live game stats.');
        })
        .finally(() => {
          if (active && showSpinner) setLoading(false);
        });
    };

    load(isInitialLoad);

    // Silent background refresh every 30s while live (no spinner flash)
    const timer = isLive ? setInterval(() => load(false), 30_000) : null;
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [game.id, game.sport, isLive]);

  const awayCode = getShortTeamCode(game.awayTeam.name);
  const homeCode = getShortTeamCode(game.homeTeam.name);

  return (
    <div className="space-y-4">
      {showGoalSummary && (
        <SoccerGoalSummary
          game={game}
          awayGoals={data?.awayGoals || []}
          homeGoals={data?.homeGoals || []}
          awayColor={data?.awayColor}
          homeColor={data?.homeColor}
          awayAltColor={data?.awayAltColor}
          homeAltColor={data?.homeAltColor}
          loading={loading}
          statusLabel={data?.statusDetail || game.statusDetail}
          isLive={isLive}
          onTeamClick={onTeamClick}
        />
      )}

      {showBasketballFinal && (
        <div className={cn(['NBA', 'NCAAM', 'WNBA', 'NFL', 'NHL'].includes(game.sport.toUpperCase()) && 'hidden sm:block')}>
          <BasketballFinalSummary
            game={game}
            data={data}
            loading={loading}
            onTeamClick={onTeamClick}
          />
        </div>
      )}

      {['NBA', 'NCAAM', 'WNBA'].includes(game.sport.toUpperCase()) && (
        <NbaBoxScoreSection
          game={game}
          awayBoxScore={data?.awayBoxScore}
          homeBoxScore={data?.homeBoxScore}
          awayColor={data?.awayColor}
          awayAltColor={data?.awayAltColor}
          homeColor={data?.homeColor}
          homeAltColor={data?.homeAltColor}
          statusDetail={data?.statusDetail || game.statusDetail}
          loading={loading}
          isLive={(data?.statusState || game.statusState) === 'in'}
          selectedSide={selectedSide}
          onSelectSide={onSelectSide}
          sortBy={sortBy}
          onSortByChange={onSortByChange}
        />
      )}

      {(game.sport.toUpperCase() === 'NFL' || game.sport.toUpperCase() === 'NHL') && (
        <NflBoxScoreSection
          game={game}
          awayNflBoxScore={game.sport.toUpperCase() === 'NHL' ? data?.awayNhlBoxScore : data?.awayNflBoxScore}
          homeNflBoxScore={game.sport.toUpperCase() === 'NHL' ? data?.homeNhlBoxScore : data?.homeNflBoxScore}
          awayColor={data?.awayColor}
          awayAltColor={data?.awayAltColor}
          homeColor={data?.homeColor}
          homeAltColor={data?.homeAltColor}
          loading={loading}
          isLive={(data?.statusState || game.statusState) === 'in'}
          selectedSide={selectedSide}
          onSelectSide={onSelectSide}
        />
      )}

      <div
        className={cn(
          'space-y-3',
          !defaultCollapsed && 'border-t border-white/10 pt-5',
          ['NBA', 'NCAAM', 'WNBA', 'NFL', 'NHL'].includes(game.sport.toUpperCase()) &&
            'px-3 sm:px-0 mt-3 sm:mt-0'
        )}
      >
        {defaultCollapsed ? (
          <button
            type="button"
            onClick={() => setIsOpen(prev => !prev)}
            aria-expanded={isOpen}
            className="w-full flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.02] hover:bg-white/[0.04] px-4 py-3 text-left transition-colors"
          >
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-indigo-400" />
              <h3 className="text-sm font-semibold text-white">
                {isLive ? 'Live Game Stats' : 'Final Game Stats'}
              </h3>
            </div>
            <ChevronDown
              className={cn(
                'h-4 w-4 text-slate-400 transition-transform duration-150',
                isOpen && 'rotate-180 text-indigo-400'
              )}
            />
          </button>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-indigo-400" />
              <h3 className="text-sm font-semibold text-white">
                {isLive ? 'Live Game Stats' : 'Final Game Stats'}
              </h3>
              {isLive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse" />
                  Live
                </span>
              )}
            </div>
            <span className="text-xs text-slate-400 tabular-nums">
              {data?.statusDetail || game.statusDetail}
            </span>
          </div>
        )}

      {!isOpen ? null : loading ? (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.02] py-8 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
          <span>Loading {game.sport} game stats...</span>
        </div>
      ) : error || !data || data.stats.length === 0 ? (
        <div className="rounded-lg border border-dashed border-white/10 py-6 text-center text-sm text-slate-400">
          {error || 'Detailed team stats are not posted yet.'}
        </div>
      ) : (
        <div className={cn('grid grid-cols-1 gap-4', !showBasketballFinal && 'lg:grid-cols-[1.5fr_1fr]')}>
          {/* Team Stat Comparison Table */}
          <div className="rounded-lg border border-white/10 bg-white/[0.02] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-300 pb-2 border-b border-white/10">
              <span className="flex items-center gap-2">
                {game.awayTeam.logo && (
                  <Image src={game.awayTeam.logo} alt={game.awayTeam.name} width={18} height={18} unoptimized className="h-4 w-4 object-contain" />
                )}
                {awayCode}
              </span>
              <span className="text-slate-400">Key {game.sport} Stats</span>
              <span className="flex items-center gap-2">
                {homeCode}
                {game.homeTeam.logo && (
                  <Image src={game.homeTeam.logo} alt={game.homeTeam.name} width={18} height={18} unoptimized className="h-4 w-4 object-contain" />
                )}
              </span>
            </div>

            <div className="space-y-2.5">
              {data.stats.map(row => {
                const hasNums = row.awayNum !== null && row.homeNum !== null && (row.awayNum > 0 || row.homeNum > 0);
                const awayLeads =
                  hasNums &&
                  row.awayNum !== row.homeNum &&
                  (row.lowerIsBetter ? row.awayNum! < row.homeNum! : row.awayNum! > row.homeNum!);
                const homeLeads =
                  hasNums &&
                  row.awayNum !== row.homeNum &&
                  (row.lowerIsBetter ? row.homeNum! < row.awayNum! : row.homeNum! > row.awayNum!);
                const sum = hasNums ? Math.max(0.001, Math.abs(row.awayNum!) + Math.abs(row.homeNum!)) : 1;
                const awayPct = hasNums ? Math.min(92, Math.max(8, (Math.abs(row.awayNum!) / sum) * 100)) : 50;

                return (
                  <div key={row.key} className="space-y-1">
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm tabular-nums">
                      <span className={cn('font-mono', awayLeads ? 'font-bold text-white' : 'text-slate-300')}>
                        {row.away}
                      </span>
                      <span className="text-xs font-medium text-slate-400 text-center">
                        {row.label}
                      </span>
                      <span className={cn('font-mono text-right', homeLeads ? 'font-bold text-white' : 'text-slate-300')}>
                        {row.home}
                      </span>
                    </div>
                    {hasNums && (
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className={cn(
                            'h-full transition-all',
                            awayLeads ? 'bg-indigo-500' : 'bg-slate-600'
                          )}
                          style={{ width: `${awayPct}%` }}
                        />
                        <div
                          className={cn(
                            'h-full flex-1 transition-all',
                            homeLeads ? 'bg-emerald-500' : 'bg-slate-700'
                          )}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Key Leaders (hidden when already displayed above in finished basketball view) */}
          {!showBasketballFinal && (
          <div className="rounded-lg border border-white/10 bg-white/[0.02] p-4 space-y-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 pb-2 border-b border-white/10">
              Team Leaders
            </div>
            {data.awayLeaders.length === 0 && data.homeLeaders.length === 0 ? (
              <p className="text-xs text-slate-400">Player leaders will appear once stats update.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                {[
                  { team: game.awayTeam, code: awayCode, leaders: data.awayLeaders },
                  { team: game.homeTeam, code: homeCode, leaders: data.homeLeaders },
                ].map(({ team, code, leaders }) => (
                  <div key={code} className="space-y-2 min-w-0">
                    <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-semibold text-slate-200">
                      {team.logo && (
                        <Image src={team.logo} alt={team.name} width={16} height={16} unoptimized className="h-3.5 w-3.5 sm:h-4 sm:w-4 object-contain shrink-0" />
                      )}
                      <span className="truncate">{team.name}</span>
                    </div>
                    <div className="space-y-1.5">
                      {leaders.map(item => (
                        <div
                          key={`${code}-${item.category}`}
                          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2 rounded-md bg-white/[0.03] px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs"
                        >
                          <div className="min-w-0">
                            <span className="text-slate-400 mr-1.5 font-medium">{item.category}</span>
                            <span className="text-slate-100 font-semibold block sm:inline truncate">{item.player}</span>
                          </div>
                          <span className="font-mono font-bold text-indigo-300 tabular-nums shrink-0">
                            {item.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
}

function AlternateGameLinesSection({ game }: { game: Game }) {
  const { addPick, picks } = useBetSlip();
  const { formatOdds } = useOddsFormat();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'spreads' | 'totals'>('spreads');
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [spreads, setSpreads] = useState<AltSpreadRow[]>([]);
  const [totals, setTotals] = useState<AltTotalRow[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const canBet = game.statusState === 'pre';

  // Reset when switching games
  useEffect(() => {
    setOpen(false);
    setLoaded(false);
    setSpreads([]);
    setTotals([]);
    setMessage(null);
  }, [game.id]);

  const loadAltLines = () => {
    if (loaded || loading) return;
    setLoading(true);
    const params = new URLSearchParams({
      sport: game.sport,
      eventId: game.oddsApiId || game.id,
      homeTeam: game.homeTeam.name,
      awayTeam: game.awayTeam.name,
    });
    fetch(`/api/alt-game-lines?${params.toString()}`)
      .then(r => r.json())
      .then(j => {
        if (j?.success) {
          setSpreads(Array.isArray(j.spreads) ? j.spreads : []);
          setTotals(Array.isArray(j.totals) ? j.totals : []);
          setMessage(j.message || null);
        } else {
          setMessage(j?.error || 'Could not load alternate lines.');
        }
      })
      .catch(() => setMessage('Could not load alternate lines.'))
      .finally(() => {
        setLoading(false);
        setLoaded(true);
      });
  };

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !loaded) loadAltLines();
  };

  const isSelected = (betType: 'spread' | 'total', pick: string, lineKey: string) => {
    const marketId = `${game.id}-alt-${betType}-${lineKey}`;
    const pickId = `${marketId}-${pick.replace(/\s/g, '')}`;
    return picks.some(p => p.id === pickId);
  };

  const handlePickSpread = (teamName: string, pts: number, odds: number) => {
    const pick = `${teamName} ${formatSpreadLabel(pts)}`;
    addPick({
      game,
      pick,
      odds,
      betType: 'spread',
      marketId: `${game.id}-alt-spread-${pts}`,
    });
  };

  const handlePickTotal = (side: 'Over' | 'Under', pts: number, odds: number) => {
    const pick = `${side} ${pts}`;
    addPick({
      game,
      pick,
      odds,
      betType: 'total',
      marketId: `${game.id}-alt-total-${pts}`,
    });
  };

  const awayCode = getShortTeamCode(game.awayTeam.name);
  const homeCode = getShortTeamCode(game.homeTeam.name);

  if (!canBet) return null;

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] overflow-hidden">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.03] transition-colors"
      >
        <div>
          <div className="text-sm font-semibold text-white">
            Alternate Lines
          </div>
          <p className="text-xs text-slate-400">
            Extra spreads &amp; totals
          </p>
        </div>
        <ChevronDown
          className={cn(
            'h-4 w-4 text-slate-300 transition-transform duration-150 shrink-0',
            open && 'rotate-180 text-indigo-400'
          )}
        />
      </button>

      {open && (
        <div className="border-t border-white/10 p-4 space-y-3">
          {/* Sub-tabs */}
          <div className="inline-flex items-center rounded-lg border border-white/10 bg-[#0b0e17] p-0.5">
            <button
              type="button"
              onClick={() => setTab('spreads')}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors',
                tab === 'spreads' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
              )}
            >
              Alt Spreads {loaded ? `(${spreads.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setTab('totals')}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors',
                tab === 'totals' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
              )}
            >
              Alt Over/Unders {loaded ? `(${totals.length})` : ''}
            </button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              <span>Loading alternate game lines...</span>
            </div>
          ) : tab === 'spreads' ? (
            spreads.length === 0 ? (
              <div className="py-6 text-center text-sm text-slate-400">
                {message || 'No alternate spreads available for this game yet.'}
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto pr-1 space-y-1.5">
                <div className="grid grid-cols-[1fr_1fr] gap-2 px-1 text-xs font-medium text-slate-400">
                  <span>{awayCode} (Away)</span>
                  <span className="text-right">{homeCode} (Home)</span>
                </div>
                {spreads.map(row => {
                  const awayPickLabel = `${game.awayTeam.name} ${formatSpreadLabel(row.awayPoint)}`;
                  const homePickLabel = `${game.homeTeam.name} ${formatSpreadLabel(row.homePoint)}`;
                  const awayActive = isSelected('spread', awayPickLabel, String(row.awayPoint));
                  const homeActive = isSelected('spread', homePickLabel, String(row.homePoint));
                  return (
                    <div key={row.homePoint} className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={row.awayOdds === null}
                        onClick={() => row.awayOdds !== null && handlePickSpread(game.awayTeam.name, row.awayPoint, row.awayOdds)}
                        className={cn(
                          'flex items-center justify-between px-3 py-2 rounded-lg border text-sm tabular-nums transition-colors disabled:opacity-40',
                          awayActive
                            ? 'bg-indigo-600/25 border-indigo-400 text-white'
                            : 'bg-white/[0.03] border-white/10 text-slate-100 hover:border-white/25 hover:bg-white/[0.06]'
                        )}
                      >
                        <span className="font-semibold">{awayCode} {formatSpreadLabel(row.awayPoint)}</span>
                        <span className="font-mono text-indigo-300 font-semibold">
                          {row.awayOdds !== null ? formatOdds(row.awayOdds) : '—'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={row.homeOdds === null}
                        onClick={() => row.homeOdds !== null && handlePickSpread(game.homeTeam.name, row.homePoint, row.homeOdds)}
                        className={cn(
                          'flex items-center justify-between px-3 py-2 rounded-lg border text-sm tabular-nums transition-colors disabled:opacity-40',
                          homeActive
                            ? 'bg-indigo-600/25 border-indigo-400 text-white'
                            : 'bg-white/[0.03] border-white/10 text-slate-100 hover:border-white/25 hover:bg-white/[0.06]'
                        )}
                      >
                        <span className="font-semibold">{homeCode} {formatSpreadLabel(row.homePoint)}</span>
                        <span className="font-mono text-indigo-300 font-semibold">
                          {row.homeOdds !== null ? formatOdds(row.homeOdds) : '—'}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )
          ) : totals.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-400">
              {message || 'No alternate over/unders available for this game yet.'}
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto pr-1 space-y-1.5">
              <div className="grid grid-cols-[1fr_1fr] gap-2 px-1 text-xs font-medium text-slate-400">
                <span>Over</span>
                <span className="text-right">Under</span>
              </div>
              {totals.map(row => {
                const overActive = isSelected('total', `Over ${row.point}`, String(row.point));
                const underActive = isSelected('total', `Under ${row.point}`, String(row.point));
                return (
                  <div key={row.point} className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={row.overOdds === null}
                      onClick={() => row.overOdds !== null && handlePickTotal('Over', row.point, row.overOdds)}
                      className={cn(
                        'flex items-center justify-between px-3 py-2 rounded-lg border text-sm tabular-nums transition-colors disabled:opacity-40',
                        overActive
                          ? 'bg-indigo-600/25 border-indigo-400 text-white'
                          : 'bg-white/[0.03] border-white/10 text-slate-100 hover:border-white/25 hover:bg-white/[0.06]'
                      )}
                    >
                      <span className="font-semibold">O {row.point}</span>
                      <span className="font-mono text-indigo-300 font-semibold">
                        {row.overOdds !== null ? formatOdds(row.overOdds) : '—'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={row.underOdds === null}
                      onClick={() => row.underOdds !== null && handlePickTotal('Under', row.point, row.underOdds)}
                      className={cn(
                        'flex items-center justify-between px-3 py-2 rounded-lg border text-sm tabular-nums transition-colors disabled:opacity-40',
                        underActive
                          ? 'bg-indigo-600/25 border-indigo-400 text-white'
                          : 'bg-white/[0.03] border-white/10 text-slate-100 hover:border-white/25 hover:bg-white/[0.06]'
                      )}
                    >
                      <span className="font-semibold">U {row.point}</span>
                      <span className="font-mono text-indigo-300 font-semibold">
                        {row.underOdds !== null ? formatOdds(row.underOdds) : '—'}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TeamRecentGamesCard({
  team,
  sport,
  totalLine,
  gameCount,
}: {
  team: Team;
  sport: string;
  totalLine?: number;
  gameCount: 5 | 10;
}) {
  const cacheKey = `${sport}:${team.id || team.name}`;
  const [allGames, setAllGames] = useState<TrendGame[]>(() => TEAM_TRENDS_CACHE.get(cacheKey) || []);
  const [loading, setLoading] = useState<boolean>(() => !TEAM_TRENDS_CACHE.has(cacheKey));

  useEffect(() => {
    if (TEAM_TRENDS_CACHE.has(cacheKey)) {
      setAllGames(TEAM_TRENDS_CACHE.get(cacheKey)!);
      setLoading(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    const params = new URLSearchParams({ sport });
    if (team.id && /^\d+$/.test(String(team.id))) {
      params.set('teamId', String(team.id));
    } else {
      params.set('teamName', team.name);
    }

    fetch(`/api/team-trends?${params.toString()}`)
      .then(res => res.json())
      .then(data => {
        if (isMounted && data.success && Array.isArray(data.games)) {
          const last10: TrendGame[] = data.games.slice(-10).map((g: any) => ({
            id: String(g.id || Math.random()),
            date: g.date || '',
            opponent: g.opponent || '',
            teamScore: Number(g.teamScore) || 0,
            oppScore: Number(g.oppScore) || 0,
            result: g.result === 'W' ? 'W' : 'L',
          }));
          TEAM_TRENDS_CACHE.set(cacheKey, last10);
          setAllGames(last10);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [cacheKey, sport, team.id, team.name]);

  const games = allGames.slice(-gameCount);
  const FallbackIcon = sportIconMap[sport] || sportIconMap.Default;

  const wins = games.filter(g => g.result === 'W').length;
  const losses = games.length - wins;
  const combinedTotals = games.map(g => g.teamScore + g.oppScore);
  const avgTotal =
    combinedTotals.length > 0
      ? combinedTotals.reduce((a, b) => a + b, 0) / combinedTotals.length
      : null;
  const avgPts =
    games.length > 0 ? games.reduce((a, b) => a + b.teamScore, 0) / games.length : null;
  const hasLine = typeof totalLine === 'number' && totalLine > 0;
  const overCount = hasLine ? combinedTotals.filter(t => t > totalLine!).length : 0;

  return (
    <div className="flex flex-col rounded-lg border border-white/10 bg-white/[0.02] p-4 min-w-0">
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {team.logo ? (
            <Image
              src={team.logo}
              alt={team.name}
              width={22}
              height={22}
              unoptimized
              className="h-5 w-5 object-contain shrink-0"
            />
          ) : (
            <FallbackIcon className="h-4 w-4 text-slate-400 shrink-0" />
          )}
          <span className="truncate text-sm font-semibold text-slate-100">{team.name}</span>
          {games.length > 0 && (
            <span className="shrink-0 font-mono text-xs text-slate-300 tabular-nums">
              {wins}-{losses}
            </span>
          )}
        </div>

        {games.length > 0 && (
          <div className="flex items-center gap-0.5 shrink-0">
            {games.map(g => (
              <span
                key={g.id}
                className={cn(
                  'flex h-4 w-4 items-center justify-center rounded text-[9px] font-bold',
                  g.result === 'W'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-rose-500/15 text-rose-400'
                )}
              >
                {g.result}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Summary Stats Bar */}
      {games.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-white/5 py-2 text-xs tabular-nums">
          {hasLine ? (
            <span className="text-slate-300">
              Over {totalLine}:{' '}
              <span
                className={cn(
                  'font-mono font-semibold',
                  overCount >= Math.ceil(games.length / 2) ? 'text-emerald-400' : 'text-rose-400'
                )}
              >
                {overCount}/{games.length}
              </span>
            </span>
          ) : (
            <span className="text-slate-400">Last {games.length} games</span>
          )}
          <div className="flex items-center gap-3">
            {avgPts !== null && (
              <span className="text-slate-300">
                Avg Pts:{' '}
                <span className="font-mono font-semibold text-slate-100">
                  {avgPts.toFixed(1)}
                </span>
              </span>
            )}
            {avgTotal !== null && (
              <span className="text-slate-300">
                Avg Total:{' '}
                <span className="font-mono font-semibold text-white">
                  {avgTotal.toFixed(1)}
                </span>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Game Log Rows */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading last {gameCount}...</span>
        </div>
      ) : games.length === 0 ? (
        <div className="py-5 text-xs text-slate-400">No recent games found.</div>
      ) : (
        <div className="divide-y divide-white/5 border-t border-white/10">
          {[...games].reverse().map(g => {
            const combined = g.teamScore + g.oppScore;
            const ouStatus = !hasLine
              ? null
              : combined > totalLine!
                ? 'O'
                : combined < totalLine!
                  ? 'U'
                  : 'P';

            return (
              <div
                key={g.id}
                className="grid grid-cols-[minmax(0,1fr)_52px_20px_62px_40px_22px] items-center gap-2 py-2 text-xs tabular-nums"
              >
                <span className="truncate font-medium text-slate-200">{g.opponent}</span>
                <span className="text-right text-slate-400 text-[11px]">{g.date}</span>

                <span
                  className={cn(
                    'text-center text-[11px] font-bold',
                    g.result === 'W' ? 'text-emerald-400' : 'text-rose-400'
                  )}
                >
                  {g.result}
                </span>

                <span className="text-right font-mono text-slate-100">
                  {g.teamScore}-{g.oppScore}
                </span>

                <span className="text-right font-mono text-slate-300">{combined}</span>

                <div className="flex justify-end">
                  {ouStatus ? (
                    <span
                      className={cn(
                        'flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold',
                        ouStatus === 'O'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : ouStatus === 'U'
                            ? 'bg-rose-500/15 text-rose-400'
                            : 'bg-white/10 text-slate-300'
                      )}
                    >
                      {ouStatus}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function GameDetailModal({ game, isOpen, onClose, onLiveUpdate }: GameDetailModalProps) {
  const [isUpdatingFavorite, setIsUpdatingFavorite] = useState(false);
  const [trendCount, setTrendCount] = useState<5 | 10>(5);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [eplTableOpen, setEplTableOpen] = useState(false);
  const [inlineTableOpen, setInlineTableOpen] = useState(false);
  const [recentFormOpen, setRecentFormOpen] = useState(false);
  const [rosterTarget, setRosterTarget] = useState<{ name: string; teamId?: string } | null>(null);
  const [selectedBoxSide, setSelectedBoxSide] = useState<'away' | 'home'>('away');
  const [boxSortBy, setBoxSortBy] = useState<BoxSortKey>('pts');

  useEffect(() => {
    setInlineTableOpen(false);
    setRecentFormOpen(false);
    setSelectedBoxSide('away');
    setBoxSortBy('pts');
  }, [game?.id]);
  const { user } = useUser();
  const firestore = useFirestore();
  const { isPro } = useProAccess();

  const userProfileRef = useMemoFirebase(
    () => (user && firestore ? doc(firestore, 'users', user.uid) : null),
    [user, firestore]
  );
  const { data: userProfile } = useDoc<UserProfile>(userProfileRef);
  const favoriteTeams = userProfile?.favoriteTeams || [];

  const handleToggleFavorite = async (teamName: string) => {
    if (!userProfileRef) return;
    setIsUpdatingFavorite(true);
    const isCurrentlyFavorite = favoriteTeams.includes(teamName);
    try {
      await updateDoc(userProfileRef, {
        favoriteTeams: isCurrentlyFavorite ? arrayRemove(teamName) : arrayUnion(teamName),
      });
    } catch (error) {
      console.error('Failed to update favorites:', error);
    } finally {
      setIsUpdatingFavorite(false);
    }
  };

  if (!game) return null;

  const gameDate = new Date(game.startTime);
  const now = new Date();
  const isLive = game.statusState === 'in';
  const isFinal = game.statusState === 'post';
  const isToday =
    now.getFullYear() === gameDate.getFullYear() &&
    now.getMonth() === gameDate.getMonth() &&
    now.getDate() === gameDate.getDate();

  const shortDate = gameDate.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const gameTimeOrStatus =
    isLive || isFinal
      ? game.statusDetail
      : isToday
        ? `Today, ${gameDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
        : `${shortDate}, ${gameDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

  const FallbackIcon = sportIconMap[game.sport] || sportIconMap.Default;
  const totalLine = game.odds?.total?.points;
  const isAwayFav = favoriteTeams.includes(game.awayTeam.name);
  const isHomeFav = favoriteTeams.includes(game.homeTeam.name);
  const isSoccer = ['EPL', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1'].includes(game.sport.toUpperCase());
  const isFinalSoccer = isSoccer && (isLive || isFinal);
  const isBoxScoreSport = ['NBA', 'NCAAM', 'NFL', 'NHL'].includes(game.sport.toUpperCase());
  const isFinalRecap = isBoxScoreSport && (isLive || isFinal);
  const isCleanFinalView = isFinalSoccer || isFinalRecap;
  const hasMobileBoxTabs = isBoxScoreSport && (isLive || isFinal);
  const awayShortCode = getShortTeamCode(game.awayTeam.name);
  const homeShortCode = getShortTeamCode(game.homeTeam.name);
  const { awayHex: awayBrandHex, homeHex: homeBrandHex } = resolveMatchupTeamColors(
    game.awayTeam.name,
    game.homeTeam.name
  );
  const awayAccentText = getReadableTeamAccent(awayBrandHex);
  const homeAccentText = getReadableTeamAccent(homeBrandHex);
  const dualTeamGradient = buildDualTeamGradientStyle(awayBrandHex, homeBrandHex);

  const winProb = (() => {
    const awayMl = game.odds?.moneyline?.away;
    const homeMl = game.odds?.moneyline?.home;
    const drawMl = isSoccer ? game.odds?.moneyline?.draw : undefined;
    const pAway = americanToImpliedProb(awayMl);
    const pHome = americanToImpliedProb(homeMl);
    if (pAway === null || pHome === null) return null;
    const pDraw = drawMl ? americanToImpliedProb(drawMl) : null;
    const total = pAway + pHome + (pDraw ?? 0);
    if (total <= 0) return null;
    if (pDraw !== null && pDraw > 0) {
      const awayPct = Math.round((pAway / total) * 100);
      const drawPct = Math.round((pDraw / total) * 100);
      const homePct = Math.max(0, 100 - awayPct - drawPct);
      return { awayPct, drawPct, homePct };
    }
    const awayPct = Math.round((pAway / total) * 100);
    return { awayPct, drawPct: null as number | null, homePct: Math.max(0, 100 - awayPct) };
  })();

  return (
    <>
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        hideCloseButton
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="fixed inset-0 left-0 top-0 translate-x-0 translate-y-0 z-50 w-full max-w-none h-full max-h-full rounded-none border-0 bg-zinc-950 flex flex-col p-0 gap-0 overflow-hidden data-[state=open]:slide-in-from-left-0 data-[state=open]:slide-in-from-top-0 data-[state=closed]:slide-out-to-left-0 data-[state=closed]:slide-out-to-top-0 sm:inset-auto sm:left-[50%] sm:top-[50%] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:w-[95vw] sm:max-w-5xl xl:max-w-6xl sm:h-auto sm:max-h-[85vh] sm:rounded-2xl sm:border sm:border-white/10 sm:bg-[#0d111a] sm:data-[state=open]:slide-in-from-left-1/2 sm:data-[state=open]:slide-in-from-top-[48%] sm:data-[state=closed]:slide-out-to-left-1/2 sm:data-[state=closed]:slide-out-to-top-[48%] text-slate-100"
      >
        <DialogTitle className="sr-only">
          {game.awayTeam.name} @ {game.homeTeam.name}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Game lines, alternate lines, live game stats, model projection, and last 5 or last 10 games trends.
        </DialogDescription>

        {/* Mobile (< 640px): Slim Sticky Top Bar & Full-Width Team Switcher Tabs */}
        <div
          style={
            hasMobileBoxTabs
              ? {
                  backgroundImage: [
                    `radial-gradient(ellipse 65% 130% at 0% 100%, ${hexAlpha(awayBrandHex, 0.28)} 0%, transparent 70%)`,
                    `radial-gradient(ellipse 65% 130% at 100% 100%, ${hexAlpha(homeBrandHex, 0.28)} 0%, transparent 70%)`,
                  ].join(', '),
                }
              : undefined
          }
          className="sm:hidden shrink-0 bg-zinc-950 border-b border-white/[0.08] px-3 pt-[calc(env(safe-area-inset-top)_+_1rem)] pb-0"
        >
          <div className={cn('flex items-center justify-between gap-2', hasMobileBoxTabs ? 'pb-2.5' : 'pb-3')}>
            {!isCleanFinalView ? (
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="h-8 w-8 -ml-1 rounded-full text-zinc-200 hover:text-white hover:bg-white/10 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <span className="text-[17px] font-bold tracking-tight text-white truncate">
                  Game Preview
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <span className="rounded border border-white/15 bg-white/[0.05] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-200 shrink-0">
                  {game.sport}
                </span>
                {gameTimeOrStatus && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400 truncate tabular-nums">
                    {isLive && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />}
                    <span className="truncate">{gameTimeOrStatus}</span>
                  </span>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 shrink-0">
              {!isCleanFinalView ? (
                <span className="rounded-md border border-white/15 bg-white/[0.05] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-200 shrink-0">
                  {game.sport}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="h-8 w-8 rounded-full bg-white/[0.06] text-zinc-300 hover:text-white hover:bg-white/10 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {hasMobileBoxTabs && (
            <div className="grid grid-cols-2 -mx-3" role="tablist" aria-label="Switch team box score">
              {([
                {
                  side: 'away' as const,
                  team: game.awayTeam,
                  code: awayShortCode,
                  score: game.liveScore?.away,
                },
                {
                  side: 'home' as const,
                  team: game.homeTeam,
                  code: homeShortCode,
                  score: game.liveScore?.home,
                },
              ]).map(tab => {
                const active = selectedBoxSide === tab.side;
                return (
                  <button
                    key={tab.side}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedBoxSide(tab.side)}
                    className={cn(
                      'flex items-center justify-center gap-2 py-2.5 px-3 border-b-2 transition-colors cursor-pointer min-w-0',
                      active
                        ? 'border-teal-400 text-white'
                        : 'border-transparent text-zinc-400 hover:text-zinc-200'
                    )}
                  >
                    {tab.team.logo ? (
                      <Image
                        src={tab.team.logo}
                        alt={tab.team.name}
                        width={20}
                        height={20}
                        unoptimized
                        className="h-5 w-5 object-contain shrink-0"
                      />
                    ) : (
                      <FallbackIcon className="h-4 w-4 text-zinc-400 shrink-0" />
                    )}
                    <span className="text-sm font-bold uppercase tracking-wide shrink-0">
                      {tab.code}
                    </span>
                    {typeof tab.score === 'number' && (
                      <span
                        className={cn(
                          'font-mono text-sm font-bold tabular-nums shrink-0',
                          active ? 'text-white' : 'text-zinc-400'
                        )}
                      >
                        {tab.score}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop (sm+): Existing Header */}
        <div className="hidden sm:flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-white/10 pl-6 pr-5 py-3 shrink-0">
          <div className="min-w-0" />

          <div className="flex items-center gap-3 text-sm text-slate-300 tabular-nums shrink-0">
            <span className="rounded border border-white/15 bg-white/[0.05] px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-slate-200">
              {game.sport}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          className={cn(
            'flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] pb-[calc(env(safe-area-inset-bottom)_+_5rem)] sm:p-6 sm:pb-6 space-y-3',
            hasMobileBoxTabs ? 'p-0' : 'p-4'
          )}
        >
          {!isCleanFinalView && (
            <>
              {/* Dual-Team Gradient Matchup Hero Card (All Sports) */}
              <div
                style={dualTeamGradient}
                className="rounded-2xl border overflow-hidden"
              >
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-6 px-3.5 py-4 sm:px-6 sm:py-5">
                  {/* Away Team */}
                  <div className="flex flex-col items-center justify-center gap-1.5 sm:flex-row-reverse sm:justify-start sm:gap-3 min-w-0">
                    {game.awayTeam.logo ? (
                      <Image
                        src={game.awayTeam.logo}
                        alt={game.awayTeam.name}
                        width={48}
                        height={48}
                        unoptimized
                        className="h-12 w-12 sm:h-11 sm:w-11 object-contain shrink-0 drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)]"
                      />
                    ) : (
                      <FallbackIcon className="h-9 w-9 sm:h-8 sm:w-8 text-slate-400 shrink-0" />
                    )}
                    <div className="flex flex-col items-center sm:items-end min-w-0">
                      <button
                        type="button"
                        onClick={() => setRosterTarget({ name: game.awayTeam.name })}
                        title={`View ${game.awayTeam.name} roster`}
                        className="text-[13px] sm:text-lg font-bold text-white hover:underline decoration-white/40 underline-offset-4 text-center sm:text-right leading-tight break-words sm:truncate cursor-pointer"
                      >
                        {game.awayTeam.name}
                      </button>
                      {!isSoccer && game.awayTeam.record && (
                        <span
                          style={{ color: awayAccentText }}
                          className="mt-0.5 text-[11px] font-semibold tabular-nums"
                        >
                          {game.awayTeam.record}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Center @ + Start Time */}
                  <div className="flex flex-col items-center justify-center px-1 shrink-0">
                    <span className="h-7 w-7 rounded-md border border-white/10 bg-white/[0.06] flex items-center justify-center text-xs font-semibold text-slate-300">
                      @
                    </span>
                    <span className="mt-2 text-[11px] font-bold uppercase tracking-wide text-slate-200 whitespace-nowrap tabular-nums">
                      {gameTimeOrStatus}
                    </span>
                  </div>

                  {/* Home Team */}
                  <div className="flex flex-col items-center justify-center gap-1.5 sm:flex-row sm:justify-start sm:gap-3 min-w-0">
                    {game.homeTeam.logo ? (
                      <Image
                        src={game.homeTeam.logo}
                        alt={game.homeTeam.name}
                        width={48}
                        height={48}
                        unoptimized
                        className="h-12 w-12 sm:h-11 sm:w-11 object-contain shrink-0 drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)]"
                      />
                    ) : (
                      <FallbackIcon className="h-9 w-9 sm:h-8 sm:w-8 text-slate-400 shrink-0" />
                    )}
                    <div className="flex flex-col items-center sm:items-start min-w-0">
                      <button
                        type="button"
                        onClick={() => setRosterTarget({ name: game.homeTeam.name })}
                        title={`View ${game.homeTeam.name} roster`}
                        className="text-[13px] sm:text-lg font-bold text-white hover:underline decoration-white/40 underline-offset-4 text-center sm:text-left leading-tight break-words sm:truncate cursor-pointer"
                      >
                        {game.homeTeam.name}
                      </button>
                      {!isSoccer && game.homeTeam.record && (
                        <span
                          style={{ color: homeAccentText }}
                          className="mt-0.5 text-[11px] font-semibold tabular-nums"
                        >
                          {game.homeTeam.record}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Win Probability Bar */}
                {winProb && (
                  <div className="border-t border-white/[0.08] px-3.5 sm:px-6 pt-2.5 pb-3.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums">
                      <span className="text-white">
                        {awayShortCode}{' '}
                        <span style={{ color: awayAccentText }}>{winProb.awayPct}%</span>
                      </span>
                      <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        {winProb.drawPct !== null ? `Draw ${winProb.drawPct}%` : 'Win Probability'}
                      </span>
                      <span className="text-white">
                        <span style={{ color: homeAccentText }}>{winProb.homePct}%</span>{' '}
                        {homeShortCode}
                      </span>
                    </div>

                    <div className="relative h-2 w-full rounded-full overflow-hidden bg-white/[0.08] flex">
                      <div
                        style={{
                          width: `${winProb.awayPct}%`,
                          backgroundColor: awayBrandHex,
                        }}
                        className="h-full transition-all duration-300"
                      />
                      {winProb.drawPct !== null && winProb.drawPct > 0 && (
                        <div
                          style={{ width: `${winProb.drawPct}%` }}
                          className="h-full bg-slate-500/70 transition-all duration-300"
                        />
                      )}
                      <div
                        style={{
                          width: `${winProb.homePct}%`,
                          backgroundColor: homeBrandHex,
                        }}
                        className="h-full transition-all duration-300"
                      />
                      {winProb.drawPct === null && (
                        <span
                          aria-hidden="true"
                          style={{ left: `${winProb.awayPct}%` }}
                          className="pointer-events-none absolute -top-0.5 -bottom-0.5 w-[2.5px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]"
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <div className="sm:hidden px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                  Main Markets
                </div>
                <MainLinesView game={game} />
              </div>
            </>
          )}

          {!isCleanFinalView && (
            <ModelProjectionStrip game={game} isPro={isPro} onUpgrade={() => setUpgradeOpen(true)} />
          )}

          {game.sport === 'NBA' && !isFinalRecap && (
            <TeamOpportunityStrip
              gameId={game.oddsApiId || game.id}
              awayTeam={game.awayTeam.name}
              homeTeam={game.homeTeam.name}
              awayLogo={game.awayTeam.logo}
              homeLogo={game.homeTeam.logo}
            />
          )}

          {!isCleanFinalView && <AlternateGameLinesSection game={game} />}

          {(isLive || isFinal) && (
            <LiveBoxScoreSection
              game={game}
              defaultCollapsed={isCleanFinalView}
              showGoalSummary={isFinalSoccer}
              showBasketballFinal={isFinalRecap}
              onLiveUpdate={onLiveUpdate}
              onTeamClick={(name) => setRosterTarget({ name })}
              selectedSide={selectedBoxSide}
              onSelectSide={setSelectedBoxSide}
              sortBy={boxSortBy}
              onSortByChange={setBoxSortBy}
            />
          )}

          {game.sport === 'EPL' && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setInlineTableOpen(prev => !prev)}
                aria-expanded={inlineTableOpen}
                className="w-full flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.02] hover:bg-white/[0.04] px-4 py-3 text-left transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Trophy className="h-4 w-4 text-emerald-400 shrink-0" />
                  <div>
                    <h3 className="text-sm font-semibold text-white">Table</h3>
                    <p className="text-xs text-slate-400">Standings</p>
                  </div>
                </div>
                <ChevronDown
                  className={cn(
                    'h-4 w-4 text-slate-400 transition-transform duration-150 shrink-0',
                    inlineTableOpen && 'rotate-180 text-emerald-400'
                  )}
                />
              </button>
              {inlineTableOpen && (
                <EplStandingsInline
                  isOpen={inlineTableOpen}
                  highlightTeams={[game.awayTeam.name, game.homeTeam.name]}
                  onSelectTeam={(team) => setRosterTarget(team)}
                />
              )}
            </div>
          )}

          {!isCleanFinalView && (
            <div className="rounded-lg border border-white/10 bg-white/[0.02] overflow-hidden">
              <button
                type="button"
                onClick={() => setRecentFormOpen(prev => !prev)}
                aria-expanded={recentFormOpen}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.03] transition-colors"
              >
                <div>
                  <h3 className="text-sm font-semibold text-white">Recent Form</h3>
                  <p className="text-xs text-slate-400">Last 5 &amp; 10 games</p>
                </div>
                <ChevronDown
                  className={cn(
                    'h-4 w-4 text-slate-400 transition-transform duration-150 shrink-0',
                    recentFormOpen && 'rotate-180 text-indigo-400'
                  )}
                />
              </button>

              {recentFormOpen && (
                <div className="border-t border-white/10 p-4 space-y-3">
                  <div className="flex justify-end">
                    <div
                      className="inline-flex items-center rounded-lg border border-white/10 bg-[#0b0e17] p-0.5"
                      role="group"
                      aria-label="Recent games count"
                    >
                      {([5, 10] as const).map(n => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setTrendCount(n)}
                          className={cn(
                            'px-3 py-1 rounded-md text-xs font-semibold transition-colors',
                            trendCount === n
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-300 hover:text-white'
                          )}
                        >
                          Last {n}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <TeamRecentGamesCard
                      team={game.awayTeam}
                      sport={game.sport}
                      totalLine={totalLine}
                      gameCount={trendCount}
                    />
                    <TeamRecentGamesCard
                      team={game.homeTeam}
                      sport={game.sport}
                      totalLine={totalLine}
                      gameCount={trendCount}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
    <ProUpgradeModal isOpen={upgradeOpen} onClose={() => setUpgradeOpen(false)} />
    {game.sport === 'EPL' && (
      <EplTableModal
        isOpen={eplTableOpen}
        onClose={() => setEplTableOpen(false)}
        highlightTeams={[game.awayTeam.name, game.homeTeam.name]}
        onSelectTeam={(team) => setRosterTarget(team)}
      />
    )}
    <TeamRosterModal
      isOpen={!!rosterTarget}
      onClose={() => setRosterTarget(null)}
      sport={game.sport}
      teamName={rosterTarget?.name || null}
      teamId={rosterTarget?.teamId}
    />
    </>
  );
}
