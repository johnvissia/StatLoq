'use client';

import type { UserBet, ParlayLeg } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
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
import {
  Check,
  CheckCircle2,
  XCircle,
  Clock,
  MinusCircle,
  Trash2,
  Loader2,
} from 'lucide-react';
import { useMemo, useState, useEffect } from 'react';
import { JerseyBadge } from '@/components/props/PropRowPrimitives';
import type { PlayerMeta } from '@/lib/prop-shared';
import { findTeamLogo, normalizeLogoKey } from '@/lib/prop-shared';
import { normalizePlayerName } from '@/lib/prop-utils';
import { normalizeTeamName } from '@/lib/team-names';
import { nbaTeamNameToAbbreviation } from '@/lib/nba-data';
import { useRetroLogos } from '@/context/RetroLogosContext';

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

const NFL_ABBR_MAP: Record<string, string> = {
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

const NHL_ABBR_MAP: Record<string, string> = {
  'anaheim ducks': 'ANA', 'boston bruins': 'BOS', 'buffalo sabres': 'BUF',
  'calgary flames': 'CGY', 'carolina hurricanes': 'CAR', 'chicago blackhawks': 'CHI',
  'colorado avalanche': 'COL', 'columbus blue jackets': 'CBJ', 'dallas stars': 'DAL',
  'detroit red wings': 'DET', 'edmonton oilers': 'EDM', 'florida panthers': 'FLA',
  'los angeles kings': 'LAK', 'minnesota wild': 'MIN', 'montreal canadiens': 'MTL',
  'nashville predators': 'NSH', 'new jersey devils': 'NJD', 'new york islanders': 'NYI',
  'new york rangers': 'NYR', 'ottawa senators': 'OTT', 'philadelphia flyers': 'PHI',
  'pittsburgh penguins': 'PIT', 'san jose sharks': 'SJS', 'seattle kraken': 'SEA',
  'st. louis blues': 'STL', 'tampa bay lightning': 'TBL', 'toronto maple leafs': 'TOR',
  'utah mammoth': 'UTA', 'utah hockey club': 'UTA', 'vancouver canucks': 'VAN',
  'vegas golden knights': 'VGK', 'washington capitals': 'WSH', 'winnipeg jets': 'WPG',
};

const MLB_ABBR_MAP: Record<string, string> = {
  'arizona diamondbacks': 'ARI', 'atlanta braves': 'ATL', 'baltimore orioles': 'BAL',
  'boston red sox': 'BOS', 'chicago cubs': 'CHC', 'chicago white sox': 'CWS',
  'cincinnati reds': 'CIN', 'cleveland guardians': 'CLE', 'colorado rockies': 'COL',
  'detroit tigers': 'DET', 'houston astros': 'HOU', 'kansas city royals': 'KC',
  'los angeles angels': 'LAA', 'los angeles dodgers': 'LAD', 'miami marlins': 'MIA',
  'milwaukee brewers': 'MIL', 'minnesota twins': 'MIN', 'new york mets': 'NYM',
  'new york yankees': 'NYY', 'oakland athletics': 'OAK', 'athletics': 'ATH',
  'philadelphia phillies': 'PHI', 'pittsburgh pirates': 'PIT', 'san diego padres': 'SD',
  'san francisco giants': 'SF', 'seattle mariners': 'SEA', 'st. louis cardinals': 'STL',
  'tampa bay rays': 'TB', 'texas rangers': 'TEX', 'toronto blue jays': 'TOR',
  'washington nationals': 'WSH',
};

const NBA_ABBR_LOWER: Record<string, string> = Object.fromEntries(
  Object.entries(nbaTeamNameToAbbreviation).map(([k, v]) => [k.toLowerCase(), v])
);

function getTeamAbbrCompact(rawName: string, sport?: string): string {
  const cleaned = rawName.trim();
  if (!cleaned) return '';
  if (/^[A-Z]{2,4}$/.test(cleaned)) return cleaned;
  const lower = cleaned.toLowerCase();
  const s = (sport || '').toUpperCase();

  if (s === 'NBA' && NBA_ABBR_LOWER[lower]) return NBA_ABBR_LOWER[lower];
  if (s === 'NFL' && NFL_ABBR_MAP[lower]) return NFL_ABBR_MAP[lower];
  if (s === 'NHL' && NHL_ABBR_MAP[lower]) return NHL_ABBR_MAP[lower];
  if (s === 'MLB' && MLB_ABBR_MAP[lower]) return MLB_ABBR_MAP[lower];

  // Fallback lookup across all leagues if sport tag is missing
  if (NBA_ABBR_LOWER[lower]) return NBA_ABBR_LOWER[lower];
  if (NFL_ABBR_MAP[lower]) return NFL_ABBR_MAP[lower];
  if (NHL_ABBR_MAP[lower]) return NHL_ABBR_MAP[lower];
  if (MLB_ABBR_MAP[lower]) return MLB_ABBR_MAP[lower];

  const words = cleaned.replace(/^(FC|CF|AFC|SC|AC|AS)\s+/i, '').split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  // Use city word for compact display without trailing ellipsis
  return words[0].slice(0, 3).toUpperCase();
}

function formatCompactMatchup(matchup: string, sport?: string): string {
  const raw = (matchup || '').trim();
  if (!raw || raw === 'N/A') return '';
  const sepMatch = raw.match(/\s*(@|vs\.?)\s*/i);
  if (!sepMatch) return raw;
  const sep = sepMatch[1].toLowerCase().startsWith('vs') ? 'vs' : '@';
  const [left, right] = raw.split(sepMatch[0]);
  if (!left || !right) return raw;
  return `${getTeamAbbrCompact(left, sport)} ${sep} ${getTeamAbbrCompact(right, sport)}`;
}

function shortenMarketLabel(rawMarket: string): string {
  const cleaned = rawMarket.toLowerCase().trim().replace(/^player_/, '').replace(/_alternate$/, '');
  return SHORT_MARKET_MAP[cleaned] || rawMarket.trim();
}

function parseTicketPickDisplay(leg: ParlayLeg): { primary: string; propLine: string | null } {
  if (leg.betType !== 'player_prop') {
    return { primary: leg.pick, propLine: null };
  }

  const rawPick = (leg.pick || '').trim();
  const lower = rawPick.toLowerCase();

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

  const fullName = playerName.trim() || rawPick;
  const shortMarket = leg.market ? shortenMarketLabel(leg.market) : '';

  let line = typeof leg.line === 'number' && Number.isFinite(leg.line) ? leg.line : NaN;
  if (!Number.isFinite(line)) {
    const m = rawPick.match(/(\d+(?:\.\d+)?)/);
    if (m) line = parseFloat(m[1]);
  }

  if (lower.includes('anytime') || lower.includes('(yes)') || shortMarket === 'TD' || shortMarket === 'Goal') {
    const multiTdMatch = rawPick.match(/(\d+)\+\s*tds?/i);
    if (multiTdMatch) return { primary: fullName, propLine: `${multiTdMatch[1]}+ TDs` };
    if (shortMarket === 'Goal' || lower.includes('goal')) {
      return { primary: fullName, propLine: 'Anytime Goal' };
    }
    return { primary: fullName, propLine: 'Anytime TD' };
  }

  if (lower.includes('under') && Number.isFinite(line)) {
    return {
      primary: fullName,
      propLine: `U ${line}${shortMarket ? ` ${shortMarket}` : ''}`,
    };
  }

  if (lower.includes('over') && Number.isFinite(line)) {
    return {
      primary: fullName,
      propLine: `O ${line}${shortMarket ? ` ${shortMarket}` : ''}`,
    };
  }

  if (Number.isFinite(line)) {
    const threshold = Number.isInteger(line) ? line : Math.ceil(line);
    return {
      primary: fullName,
      propLine: `${threshold}+${shortMarket ? ` ${shortMarket}` : ''}`,
    };
  }

  return { primary: fullName, propLine: shortMarket || null };
}

function formatGameStartShort(iso: string): { compactDate: string; startsTime: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { compactDate: '', startsTime: '' };
  const compactDate = d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const startsTime = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return { compactDate, startsTime };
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

function getStatusPillProps(status: UserBet['status']): { label: string; className: string } {
  switch (status) {
    case 'won':
      return {
        label: 'Won',
        className: 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25',
      };
    case 'lost':
      return {
        label: 'Lost',
        className: 'bg-rose-500/15 text-rose-400 border border-rose-500/25',
      };
    case 'push':
      return {
        label: 'Push',
        className: 'bg-white/10 text-zinc-300 border border-white/10',
      };
    case 'pending':
    default:
      return {
        label: 'Pending',
        className: 'bg-white/10 text-zinc-300',
      };
  }
}

const LegProgressPill = ({
  legs,
  betId,
  liveProgress,
}: {
  legs: ParlayLeg[];
  betId: string;
  liveProgress?: Record<string, TicketLiveProgress>;
}) => {
  const totalLegs = legs.length;
  const wonLegs = legs.filter((leg, idx) => {
    const st = leg.legStatus || leg.status || 'pending';
    if (st === 'won') return true;
    if (st === 'pending' && leg.betType === 'player_prop') {
      return Boolean(liveProgress?.[`${betId}:${idx}`]?.hit);
    }
    return false;
  }).length;
  const isPerfect = wonLegs === totalLegs && totalLegs > 0;
  const isHeartbreaker = wonLegs === totalLegs - 1 && totalLegs > 1;

  const pillClass = isPerfect
    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
    : isHeartbreaker
      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
      : wonLegs > 0
        ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
        : 'bg-white/[0.06] text-zinc-300 border border-white/10';

  return (
    <span className={cn('text-[11px] font-medium px-2 py-0.5 rounded-full tabular-nums', pillClass)}>
      {wonLegs}/{totalLegs} Hit
    </span>
  );
};

export interface TicketLiveGameScore {
  awayName?: string;
  homeName?: string;
  awayLogo?: string;
  homeLogo?: string;
  awayLabel: string;
  homeLabel: string;
  awayScore: number;
  homeScore: number;
  statusDetail: string;
  isLive: boolean;
  isFinal: boolean;
}

export interface TicketGameLogoInfo {
  awayName?: string;
  homeName?: string;
  awayLogo?: string;
  homeLogo?: string;
}

type ResolvedPickLogo =
  | { kind: 'single'; name: string; logo: string }
  | { kind: 'matchup'; away: { name: string; logo: string }; home: { name: string; logo: string } };

function parseMatchupTeams(matchup?: string): { away: string; home: string } | null {
  const raw = (matchup || '').trim();
  if (!raw || raw === 'N/A') return null;
  const parts = raw.split(/\s+(?:@|vs\.?|v\.?)\s+/i);
  if (parts.length !== 2) return null;
  const away = parts[0].trim();
  const home = parts[1].trim();
  if (!away || !home) return null;
  return { away, home };
}

function extractPickedTeamCandidate(pick?: string): string | null {
  let raw = (pick || '').trim();
  if (!raw) return null;

  // Pure game totals or soccer draws do not refer to a single team
  if (/^(?:over|under|[ou])\s+\d+(?:\.\d+)?(?:\s*(?:pts|points|goals|runs))?$/i.test(raw)) {
    return null;
  }
  if (/^(?:draw|tie)(?:\s+no\s+bet)?$/i.test(raw)) {
    return null;
  }

  // Strip team-total suffix (e.g. "Los Angeles Lakers Under 112.5")
  raw = raw.replace(/\s+(?:over|under|[ou])\s+\d+(?:\.\d+)?.*$/i, '').trim();
  // Strip trailing spread / PK suffix (e.g. "Los Angeles Lakers -4.5", "Utah Mammoth PK")
  raw = raw.replace(/\s+(?:[-+]\d+(?:\.\d+)?|pk|pick(?:'em)?|ev|even)\s*$/i, '').trim();
  // Strip trailing moneyline qualifier (e.g. "Arsenal ML", "Arsenal (ML)")
  raw = raw.replace(/\s+(?:\(ml\)|ml|moneyline)\s*$/i, '').trim();
  // Strip leading/trailing punctuation
  raw = raw.replace(/^[-–—:]+|[-–—:]+$/g, '').trim();

  if (!raw || /^(?:over|under|draw|tie)$/i.test(raw)) return null;
  return raw;
}

function lookupTeamLogoUrl(teamName: string, logoIndex?: Map<string, string>): string | null {
  if (!teamName || !logoIndex || logoIndex.size === 0) return null;
  const normalized = normalizeTeamName(teamName);
  const normKey = normalizeLogoKey(normalized);
  if (normKey && logoIndex.has(normKey)) return logoIndex.get(normKey)!;

  const directKey = normalizeLogoKey(teamName);
  if (directKey && logoIndex.has(directKey)) return logoIndex.get(directKey)!;

  return findTeamLogo(normalized || teamName, logoIndex);
}

function doesCandidateMatchTeam(candidate: string, teamName: string, sport?: string): boolean {
  if (!candidate || !teamName) return false;
  const candNorm = normalizeLogoKey(normalizeTeamName(candidate));
  const candDirect = normalizeLogoKey(candidate);
  const teamNorm = normalizeLogoKey(normalizeTeamName(teamName));
  const teamDirect = normalizeLogoKey(teamName);

  if (
    (candNorm && (candNorm === teamNorm || candNorm === teamDirect)) ||
    (candDirect && (candDirect === teamNorm || candDirect === teamDirect))
  ) {
    return true;
  }

  const candAbbr = candidate.trim().toUpperCase();
  const teamAbbr = getTeamAbbrCompact(teamName, sport).toUpperCase();
  if (/^[A-Z]{2,4}$/.test(candAbbr) && candAbbr === teamAbbr) {
    return true;
  }

  if (candNorm.length >= 4 && teamNorm.length >= 4) {
    if (teamNorm.includes(candNorm) || candNorm.includes(teamNorm)) return true;
  }

  // Compare nickname/last word when unambiguous (e.g. "Lakers" vs "Los Angeles Lakers")
  const candTokens = candidate.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(Boolean);
  const teamTokens = teamName.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(Boolean);
  const candLast = candTokens[candTokens.length - 1] || '';
  const teamLast = teamTokens[teamTokens.length - 1] || '';
  if (candTokens.length === 1 && candLast.length >= 4 && candLast === teamLast) {
    return true;
  }

  return false;
}

function resolveGamePickLogos(
  leg: ParlayLeg,
  sport: string | undefined,
  gameScore: TicketLiveGameScore | undefined,
  gameLogoInfo: TicketGameLogoInfo | undefined,
  logoIndex: Map<string, string> | undefined,
  getTeamLogo: (teamName?: string | null, sport?: string | null, fallbackUrl?: string | null) => string
): ResolvedPickLogo | null {
  const matchupTeams = parseMatchupTeams(leg.matchup);
  const awayName = gameScore?.awayName || gameLogoInfo?.awayName || matchupTeams?.away || '';
  const homeName = gameScore?.homeName || gameLogoInfo?.homeName || matchupTeams?.home || '';
  const awayFallback = gameScore?.awayLogo || gameLogoInfo?.awayLogo || lookupTeamLogoUrl(awayName, logoIndex) || '';
  const homeFallback = gameScore?.homeLogo || gameLogoInfo?.homeLogo || lookupTeamLogoUrl(homeName, logoIndex) || '';

  const resolveFinalLogo = (name: string, fallback: string) =>
    getTeamLogo(name, sport, fallback) || fallback || '';

  const candidate = extractPickedTeamCandidate(leg.pick);

  if (candidate) {
    const matchesAway = awayName ? doesCandidateMatchTeam(candidate, awayName, sport) : false;
    const matchesHome = homeName ? doesCandidateMatchTeam(candidate, homeName, sport) : false;

    if (matchesAway && !matchesHome) {
      const logo = resolveFinalLogo(awayName, awayFallback);
      if (logo) return { kind: 'single', name: awayName, logo };
    }
    if (matchesHome && !matchesAway) {
      const logo = resolveFinalLogo(homeName, homeFallback);
      if (logo) return { kind: 'single', name: homeName, logo };
    }

    // Fallback: direct lookup of the candidate name (covers missing/N/A matchup)
    const directFallback = lookupTeamLogoUrl(candidate, logoIndex) || '';
    const resolvedName = normalizeTeamName(candidate) || candidate;
    const directLogo = resolveFinalLogo(resolvedName, directFallback);
    if (directLogo) {
      return { kind: 'single', name: resolvedName, logo: directLogo };
    }
  }

  // Game-level pick (e.g. "Over 220.5", "Under 220.5", "Draw") -> show matchup team logos
  const awayLogo = awayName ? resolveFinalLogo(awayName, awayFallback) : '';
  const homeLogo = homeName ? resolveFinalLogo(homeName, homeFallback) : '';
  if (awayLogo && homeLogo) {
    return {
      kind: 'matchup',
      away: { name: awayName, logo: awayLogo },
      home: { name: homeName, logo: homeLogo },
    };
  }
  if (awayLogo) return { kind: 'single', name: awayName, logo: awayLogo };
  if (homeLogo) return { kind: 'single', name: homeName, logo: homeLogo };

  return null;
}

function TicketTeamLogoBadge({
  resolved,
  legStatus,
  gameMissed,
  fallbackIcon,
}: {
  resolved: ResolvedPickLogo;
  legStatus: ParlayLeg['status'];
  gameMissed: boolean;
  fallbackIcon: React.ReactNode;
}) {
  const [singleFailed, setSingleFailed] = useState(false);
  const [awayFailed, setAwayFailed] = useState(false);
  const [homeFailed, setHomeFailed] = useState(false);

  const singleSrc = resolved.kind === 'single' ? resolved.logo : '';
  const awaySrc = resolved.kind === 'matchup' ? resolved.away.logo : '';
  const homeSrc = resolved.kind === 'matchup' ? resolved.home.logo : '';

  useEffect(() => {
    setSingleFailed(false);
  }, [singleSrc]);
  useEffect(() => {
    setAwayFailed(false);
  }, [awaySrc]);
  useEffect(() => {
    setHomeFailed(false);
  }, [homeSrc]);

  const showMissedCorner = gameMissed || legStatus === 'lost';
  const ringClass = showMissedCorner
    ? 'bg-rose-500/10 border-rose-500/30'
    : legStatus === 'won'
      ? 'bg-emerald-500/10 border-emerald-500/25'
      : 'bg-white/[0.04] border-white/[0.08]';

  if (resolved.kind === 'single') {
    if (!resolved.logo || singleFailed) return <>{fallbackIcon}</>;
    return (
      <>
        <div
          className={cn(
            'w-9 h-9 rounded-full border flex items-center justify-center overflow-hidden p-1.5 shrink-0',
            ringClass
          )}
        >
          <img
            src={resolved.logo}
            alt={resolved.name}
            className="w-full h-full object-contain"
            loading="lazy"
            onError={() => setSingleFailed(true)}
          />
        </div>
        {showMissedCorner && (
          <span
            className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full bg-zinc-950 flex items-center justify-center"
            aria-hidden="true"
          >
            <XCircle className="h-3.5 w-3.5 text-rose-400" />
          </span>
        )}
      </>
    );
  }

  const awayOk = Boolean(resolved.away.logo && !awayFailed);
  const homeOk = Boolean(resolved.home.logo && !homeFailed);
  if (!awayOk && !homeOk) return <>{fallbackIcon}</>;
  if (awayOk !== homeOk) {
    const only = awayOk ? resolved.away : resolved.home;
    return (
      <>
        <div
          className={cn(
            'w-9 h-9 rounded-full border flex items-center justify-center overflow-hidden p-1.5 shrink-0',
            ringClass
          )}
        >
          <img
            src={only.logo}
            alt={only.name}
            className="w-full h-full object-contain"
            loading="lazy"
            onError={() => (awayOk ? setAwayFailed(true) : setHomeFailed(true))}
          />
        </div>
        {showMissedCorner && (
          <span
            className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full bg-zinc-950 flex items-center justify-center"
            aria-hidden="true"
          >
            <XCircle className="h-3.5 w-3.5 text-rose-400" />
          </span>
        )}
      </>
    );
  }

  return (
    <>
      <div className="relative w-9 h-9 shrink-0">
        <div
          className={cn(
            'absolute top-0 left-0 w-[22px] h-[22px] rounded-full border flex items-center justify-center overflow-hidden p-0.5 bg-zinc-900',
            ringClass
          )}
        >
          <img
            src={resolved.away.logo}
            alt={resolved.away.name}
            className="w-full h-full object-contain"
            loading="lazy"
            onError={() => setAwayFailed(true)}
          />
        </div>
        <div
          className={cn(
            'absolute bottom-0 right-0 w-[22px] h-[22px] rounded-full border ring-2 ring-zinc-900 flex items-center justify-center overflow-hidden p-0.5 bg-zinc-900',
            ringClass
          )}
        >
          <img
            src={resolved.home.logo}
            alt={resolved.home.name}
            className="w-full h-full object-contain"
            loading="lazy"
            onError={() => setHomeFailed(true)}
          />
        </div>
      </div>
      {showMissedCorner && (
        <span
          className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full bg-zinc-950 flex items-center justify-center z-10"
          aria-hidden="true"
        >
          <XCircle className="h-3.5 w-3.5 text-rose-400" />
        </span>
      )}
    </>
  );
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

  if (leg.betType === 'total' || /^\s*(over|under)\s+\d/i.test(leg.pick || '')) {
    const total = score.awayScore + score.homeScore;
    const lineMatch = (leg.pick || '').match(/(\d+(?:\.\d+)?)/);
    const line =
      typeof leg.line === 'number' && Number.isFinite(leg.line)
        ? leg.line
        : lineMatch
          ? parseFloat(lineMatch[1])
          : NaN;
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

  let pickedSide: 'away' | 'home' | null = null;
  if (awayNorm && pickNorm.includes(awayNorm)) pickedSide = 'away';
  else if (homeNorm && pickNorm.includes(homeNorm)) pickedSide = 'home';
  else if (awayLabelNorm && pickNorm.includes(awayLabelNorm)) pickedSide = 'away';
  else if (homeLabelNorm && pickNorm.includes(homeLabelNorm)) pickedSide = 'home';

  if (!pickedSide) return { pickedSide: null, state: 'neutral' };

  const pickedScore = pickedSide === 'away' ? score.awayScore : score.homeScore;
  const oppScore = pickedSide === 'away' ? score.homeScore : score.awayScore;

  const spreadMatch = (leg.pick || '').match(/([-+]\d+(?:\.\d+)?)\s*$/);
  const spreadPts =
    leg.betType === 'spread'
      ? spreadMatch
        ? parseFloat(spreadMatch[1])
        : typeof leg.line === 'number'
          ? leg.line
          : 0
      : 0;

  const margin = pickedScore + spreadPts - oppScore;
  const state = margin > 0 ? 'leading' : margin < 0 ? 'trailing' : 'neutral';
  return { pickedSide, state };
}

export function isGamePickLiveLost(
  leg: ParlayLeg,
  score: TicketLiveGameScore
): boolean {
  const standing = evaluatePickStanding(leg, score);
  const pickLower = (leg.pick || '').toLowerCase();
  const isTotal = leg.betType === 'total' || /^\s*(over|under)\s+\d/i.test(leg.pick || '');

  if (isTotal) {
    const total = score.awayScore + score.homeScore;
    const lineMatch = (leg.pick || '').match(/(\d+(?:\.\d+)?)/);
    const line =
      typeof leg.line === 'number' && Number.isFinite(leg.line)
        ? leg.line
        : lineMatch
          ? parseFloat(lineMatch[1])
          : NaN;
    if (!Number.isFinite(line)) return false;
    if (pickLower.includes('under') && total > line) return true;
    if (pickLower.includes('over') && score.isFinal && total < line) return true;
    return false;
  }

  return score.isFinal && standing.state === 'trailing';
}

function lookupJerseyMeta(
  leg: ParlayLeg,
  fallbackSport: string | undefined,
  playerJerseys?: Record<string, PlayerMeta>
): PlayerMeta | undefined {
  if (!playerJerseys) return undefined;
  const sport = (leg.sport || fallbackSport || '').toUpperCase();
  if (leg.playerId && sport && playerJerseys[`${sport}:id:${leg.playerId}`]) {
    return playerJerseys[`${sport}:id:${leg.playerId}`];
  }
  if (leg.playerId && playerJerseys[`id:${leg.playerId}`]) {
    return playerJerseys[`id:${leg.playerId}`];
  }
  const parsedName = parseTicketPickDisplay(leg).primary;
  const rawName = (leg.playerName || parsedName || '').trim();
  const normKey = normalizePlayerName(rawName);
  if (!normKey) return undefined;
  return (sport ? playerJerseys[`${sport}:${normKey}`] : undefined) || playerJerseys[normKey];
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
  dnp?: boolean;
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
  return '#cbd5e1';
}

export function BetTicket({
  bet,
  canDelete = false,
  isDeleting = false,
  isRealMoneyMode = false,
  liveProgress,
  liveScores,
  playerJerseys,
  teamLogoIndex,
  gameLogos,
  onDelete,
}: {
  bet: UserBet;
  canDelete?: boolean;
  isDeleting?: boolean;
  isRealMoneyMode?: boolean;
  liveProgress?: Record<string, TicketLiveProgress>;
  liveScores?: Record<string, TicketLiveGameScore>;
  playerJerseys?: Record<string, PlayerMeta>;
  teamLogoIndex?: Map<string, string>;
  gameLogos?: Record<string, TicketGameLogoInfo>;
  onDelete?: (bet: UserBet) => void;
}) {
  const { getTeamLogo } = useRetroLogos();
  const isParlay = bet.betType === 'parlay';
  const ticketOdds = useMemo(() => bet.odds, [bet.odds]);

  const legs = useMemo((): ParlayLeg[] => {
    if (isParlay && bet.legs) {
      return bet.legs;
    }
    return [
      {
        gameId: bet.gameId,
        matchup: bet.matchup || 'N/A',
        commenceTime: bet.commenceTime || new Date().toISOString(),
        pick: bet.pick,
        betType: bet.betType as 'moneyline' | 'spread' | 'total' | 'player_prop',
        odds: bet.odds,
        status: bet.status,
        sport: bet.sport,
        playerId: bet.playerId,
        playerName: bet.playerName,
        market: bet.market,
        line: bet.line,
      },
    ];
  }, [bet, isParlay]);

  const hasMissedLeg = useMemo((): boolean => {
    if (bet.status === 'lost') return true;
    return legs.some((leg, index) => {
      const legState = leg.legStatus || leg.status;
      if (legState === 'lost') return true;
      if (legState !== 'pending') return false;
      const key = isParlay ? `${bet.id}:${index}` : `${bet.id}:0`;
      const prog = leg.betType === 'player_prop' ? liveProgress?.[key] : undefined;
      if (prog && !prog.dnp && (prog.busted || (prog.isFinal && !prog.hit))) return true;
      const score = leg.betType !== 'player_prop' ? liveScores?.[key] : undefined;
      if (score && isGamePickLiveLost(leg, score)) return true;
      return false;
    });
  }, [bet.id, bet.status, isParlay, legs, liveProgress, liveScores]);

  const displayStatus: UserBet['status'] =
    bet.status === 'pending' && hasMissedLeg ? 'lost' : bet.status;

  const missedLegSummaries = useMemo((): string[] => {
    if (!isParlay || displayStatus !== 'lost') return [];
    const missed: string[] = [];
    legs.forEach((leg, index) => {
      const rawStatus = leg.legStatus || leg.status || 'pending';
      const key = `${bet.id}:${index}`;
      const prog = leg.betType === 'player_prop' ? liveProgress?.[key] : undefined;
      const score = leg.betType !== 'player_prop' ? liveScores?.[key] : undefined;
      const isMissed =
        rawStatus === 'lost' ||
        Boolean(rawStatus === 'pending' && prog && !prog.dnp && (prog.busted || (prog.isFinal && !prog.hit))) ||
        Boolean(rawStatus === 'pending' && score && isGamePickLiveLost(leg, score));
      if (!isMissed) return;
      const { primary, propLine } = parseTicketPickDisplay(leg);
      const label = propLine ? `${primary} ${propLine}` : primary;
      missed.push(label);
    });
    return missed;
  }, [bet.id, displayStatus, isParlay, legs, liveProgress, liveScores]);

  const ticketLabel = isParlay ? bet.pick : 'Single Bet';
  const statusPill = getStatusPillProps(displayStatus);

  const toWinLabel = useMemo(() => {
    switch (displayStatus) {
      case 'won':
      case 'lost':
        return 'Payout';
      case 'push':
        return 'Refund';
      case 'pending':
      default:
        return 'To Win';
    }
  }, [displayStatus]);

  const toWinAmount = useMemo(() => {
    switch (displayStatus) {
      case 'won':
        return typeof bet.payout === 'number' && Number.isFinite(bet.payout) && bet.payout > 0
          ? bet.payout
          : bet.potentialWinnings;
      case 'pending':
        return bet.potentialWinnings;
      case 'push':
        return bet.stake;
      case 'lost':
      default:
        return 0;
    }
  }, [displayStatus, bet.payout, bet.potentialWinnings, bet.stake]);

  return (
    <Card
      className={cn(
        'relative rounded-2xl bg-zinc-900/70 border border-white/[0.08] overflow-hidden shadow-sm transition-colors',
        displayStatus === 'won' && 'border-emerald-500/25 bg-emerald-950/15',
        displayStatus === 'lost' && 'border-rose-500/20 bg-rose-950/10'
      )}
    >
      <CardContent className="!p-0">
        {/* Legs List */}
        <div className="divide-y divide-white/[0.06]">
          {legs.map((leg, index) => {
            const getLegIconDetails = (status: ParlayLeg['status']) => {
              switch (status) {
                case 'won':
                  return { Icon: CheckCircle2, color: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/20' };
                case 'lost':
                  return { Icon: XCircle, color: 'text-rose-400', bg: 'bg-rose-500/10 border-rose-500/20' };
                case 'push':
                  return { Icon: MinusCircle, color: 'text-zinc-400', bg: 'bg-white/[0.05] border-white/10' };
                default:
                  return { Icon: Clock, color: 'text-zinc-400', bg: 'bg-white/[0.04] border-white/[0.07]' };
              }
            };

            const rawLegStatus = leg.legStatus || leg.status || 'pending';
            const legStatus: ParlayLeg['status'] = rawLegStatus === 'void' ? 'push' : rawLegStatus;
            const { Icon, color: iconColor, bg: iconBg } = getLegIconDetails(legStatus);
            const { compactDate, startsTime } = formatGameStartShort(leg.commenceTime);
            const compactMatchup = formatCompactMatchup(leg.matchup, leg.sport || bet.sport);
            const { primary, propLine } = parseTicketPickDisplay(leg);

            const progressKey = isParlay ? `${bet.id}:${index}` : `${bet.id}:0`;
            const prog =
              leg.betType === 'player_prop'
                ? liveProgress?.[progressKey]
                : undefined;
            const gameScore =
              leg.betType !== 'player_prop' && legStatus === 'pending'
                ? liveScores?.[progressKey]
                : undefined;
            const gameLogoInfo =
              leg.betType !== 'player_prop' ? gameLogos?.[progressKey] : undefined;
            const isPlayerProp = leg.betType === 'player_prop';
            const resolvedTeamLogo = !isPlayerProp
              ? resolveGamePickLogos(
                  leg,
                  leg.sport || bet.sport,
                  gameScore,
                  gameLogoInfo,
                  teamLogoIndex,
                  getTeamLogo
                )
              : null;
            const pregameJersey = isPlayerProp
              ? lookupJerseyMeta(leg, bet.sport, playerJerseys)
              : undefined;
            const resolvedJerseyMeta: PlayerMeta | undefined = isPlayerProp
              ? prog && (prog.teamColor || prog.jersey || prog.teamLogo)
                ? {
                    athleteId: leg.playerId || pregameJersey?.athleteId || '',
                    jersey: prog.jersey || pregameJersey?.jersey || '',
                    position: pregameJersey?.position || '',
                    teamAbbr: prog.teamAbbr || pregameJersey?.teamAbbr || '',
                    teamName: prog.teamName || pregameJersey?.teamName || '',
                    teamColor: prog.teamColor || pregameJersey?.teamColor,
                    teamAltColor: prog.teamAltColor || pregameJersey?.teamAltColor,
                    teamLogo: prog.teamLogo || pregameJersey?.teamLogo || null,
                  }
                : pregameJersey || {
                    athleteId: leg.playerId || '',
                    jersey: '',
                    position: '',
                    teamAbbr: '',
                    teamName: '',
                    teamLogo: null,
                  }
              : undefined;

            const pct = prog
              ? Math.min(100, Math.max(0, (prog.current / Math.max(0.01, prog.target)) * 100))
              : 0;
            const jerseyFill = prog
              ? pickVisibleJerseyBarColor(prog.teamColor, prog.teamAltColor)
              : '#cbd5e1';
            const legDnp = Boolean(prog?.dnp);
            const legHit = !legDnp && (legStatus === 'won' || Boolean(prog?.hit && legStatus === 'pending'));
            const propMissed =
              !legDnp &&
              (legStatus === 'lost' ||
                Boolean(legStatus === 'pending' && prog && (prog.busted || (prog.isFinal && !prog.hit))));
            const gameMissed = Boolean(
              legStatus === 'pending' && gameScore && isGamePickLiveLost(leg, gameScore)
            );
            const legMissed = propMissed || gameMissed;
            const legPush = legStatus === 'push' || legDnp;
            const barClass = prog
              ? legPush
                ? 'bg-zinc-400/70'
                : legHit
                  ? 'bg-emerald-500'
                  : propMissed
                    ? 'bg-rose-500/80'
                    : prog.isUnder
                      ? pct >= 75
                        ? 'bg-amber-400/90'
                        : 'bg-emerald-500'
                      : ''
              : '';
            const useJerseyStyle = Boolean(prog && !prog.isUnder && !legHit && !propMissed && !legPush);
            const oddsText = leg.odds > 0 ? `+${leg.odds}` : String(leg.odds);
            const showSettledChip = (!prog && legStatus !== 'pending') || legDnp;
            const showMissedRowHighlight = isParlay && legMissed;

            return (
              <div
                key={index}
                className={cn(
                  'px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors',
                  showMissedRowHighlight && 'bg-rose-500/[0.08] border-l-2 border-l-rose-500/85'
                )}
              >
                <div className="flex items-start gap-3">
                  {/* Standardized Fixed-Width Avatar / Status Column */}
                  <div className="relative w-9 h-9 shrink-0 flex items-center justify-center mt-0.5">
                    {isPlayerProp && resolvedJerseyMeta ? (
                      <>
                        <JerseyBadge
                          meta={resolvedJerseyMeta}
                          fallbackLogo={resolvedJerseyMeta.teamLogo || null}
                        />
                        {legMissed && (
                          <span
                            className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full bg-zinc-950 flex items-center justify-center"
                            aria-hidden="true"
                          >
                            <XCircle className="h-3.5 w-3.5 text-rose-400" />
                          </span>
                        )}
                      </>
                    ) : resolvedTeamLogo ? (
                      <TicketTeamLogoBadge
                        resolved={resolvedTeamLogo}
                        legStatus={legStatus}
                        gameMissed={gameMissed}
                        fallbackIcon={
                          <div
                            className={cn(
                              'w-8 h-8 rounded-full border flex items-center justify-center shrink-0',
                              gameMissed
                                ? 'bg-rose-500/15 border-rose-500/30'
                                : iconBg
                            )}
                          >
                            {gameMissed ? (
                              <XCircle className="h-4 w-4 text-rose-400" />
                            ) : (
                              <Icon className={cn('h-4 w-4', iconColor)} />
                            )}
                          </div>
                        }
                      />
                    ) : (
                      <div
                        className={cn(
                          'w-8 h-8 rounded-full border flex items-center justify-center shrink-0',
                          gameMissed
                            ? 'bg-rose-500/15 border-rose-500/30'
                            : iconBg
                        )}
                      >
                        {gameMissed ? (
                          <XCircle className="h-4 w-4 text-rose-400" />
                        ) : (
                          <Icon className={cn('h-4 w-4', iconColor)} />
                        )}
                      </div>
                    )}
                  </div>

                  {/* Main Text Column */}
                  <div className="flex-1 min-w-0">
                    {/* Line 1: Player Name + Prop Line (left) | Odds (right) */}
                    <div className="flex items-baseline justify-between gap-2 min-w-0">
                      <p
                        title={leg.pick}
                        className={cn(
                          'min-w-0 truncate leading-snug',
                          legMissed && 'line-through decoration-rose-500 decoration-2'
                        )}
                      >
                        <span
                          className={cn(
                            'text-sm font-semibold',
                            showMissedRowHighlight ? 'text-rose-100' : 'text-white'
                          )}
                        >
                          {primary}
                        </span>
                        {propLine && (
                          <span
                            className={cn(
                              'text-sm font-medium ml-1.5',
                              showMissedRowHighlight ? 'text-rose-200/80' : 'text-zinc-300'
                            )}
                          >
                            {propLine}
                          </span>
                        )}
                      </p>
                      <span className="text-sm font-semibold text-zinc-100 font-mono tabular-nums shrink-0">
                        {oddsText}
                      </span>
                    </div>

                    {/* Line 2: Compact Matchup · Game Time (left) | Settled Chip fallback (right) */}
                    <div className="mt-0.5 flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate min-w-0">
                        {compactMatchup && <span className="shrink-0">{compactMatchup}</span>}
                        {compactMatchup && compactDate && (
                          <span className="text-zinc-600 shrink-0">·</span>
                        )}
                        {compactDate && <span className="truncate">{compactDate}</span>}
                        {!gameScore && !isPlayerProp && legStatus !== 'pending' && leg.finalScore && (
                          <>
                            <span className="text-zinc-600 shrink-0">·</span>
                            <span className="font-mono text-[11px] text-zinc-300 shrink-0 tabular-nums">
                              Final {leg.finalScore}
                            </span>
                          </>
                        )}
                      </div>
                      {showSettledChip && (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 whitespace-nowrap',
                            legStatus === 'won' && !legDnp && 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25',
                            legStatus === 'lost' && !legDnp && 'bg-rose-500/15 text-rose-400 border border-rose-500/25',
                            (legStatus === 'push' || legDnp) && 'bg-white/10 text-zinc-300 border border-white/10'
                          )}
                        >
                          {legStatus === 'won' && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                          {legStatus === 'lost' && <XCircle className="h-2.5 w-2.5" />}
                          {(legStatus === 'push' || legDnp) && <MinusCircle className="h-2.5 w-2.5" />}
                          <span>
                            {legDnp
                              ? 'DNP · Refund'
                              : legStatus === 'won'
                                ? 'Hit'
                                : legStatus === 'lost'
                                  ? 'Missed'
                                  : 'Push'}
                          </span>
                        </span>
                      )}
                    </div>

                    {/* Live / Final Game Score Row (spread / ML / total bets) */}
                    {gameScore && (() => {
                      const standing = evaluatePickStanding(leg, gameScore);
                      const isAwayPicked = standing.pickedSide === 'away';
                      const isHomePicked = standing.pickedSide === 'home';
                      const pickedScoreClass =
                        standing.state === 'leading'
                          ? 'text-emerald-400'
                          : standing.state === 'trailing'
                            ? 'text-rose-400'
                            : 'text-white';
                      const statusText = formatCompactStatus(gameScore.statusDetail, gameScore.isLive);

                      const pickedLabel = isAwayPicked ? gameScore.awayLabel : isHomePicked ? gameScore.homeLabel : null;
                      const pickedPts = isAwayPicked ? gameScore.awayScore : isHomePicked ? gameScore.homeScore : null;
                      const oppLabel = isAwayPicked ? gameScore.homeLabel : isHomePicked ? gameScore.awayLabel : null;
                      const oppPts = isAwayPicked ? gameScore.homeScore : isHomePicked ? gameScore.awayScore : null;

                      return (
                        <div className="mt-2 flex items-center justify-between gap-2 text-xs tabular-nums">
                          <span className="inline-flex items-center gap-1.5 text-zinc-400 whitespace-nowrap">
                            {gameScore.isLive && (
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span>{statusText}</span>
                          </span>

                          {pickedLabel !== null && oppLabel !== null ? (
                            <span className="font-mono text-xs whitespace-nowrap">
                              <span className="font-sans text-[11px] font-semibold text-white mr-1">
                                {pickedLabel}
                              </span>
                              <span className={cn('font-semibold', pickedScoreClass)}>{pickedPts}</span>
                              <span className="text-zinc-600 mx-1.5">–</span>
                              <span className="text-zinc-400">{oppPts}</span>
                              <span className="font-sans text-[11px] text-zinc-500 ml-1">
                                {oppLabel}
                              </span>
                            </span>
                          ) : (
                            <span className="font-mono text-xs whitespace-nowrap">
                              <span className="text-zinc-400">
                                {gameScore.awayLabel} {gameScore.awayScore} – {gameScore.homeScore} {gameScore.homeLabel}
                              </span>
                              {standing.totalNote && (
                                <span className={cn('ml-2 font-semibold', pickedScoreClass)}>
                                  {standing.totalNote}
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                      );
                    })()}

                    {/* Live / Final Player Prop Progress Bar (hidden when DNP/0 min) */}
                    {prog && !legDnp && (
                      <div className="mt-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                          <span className="inline-flex items-center gap-1.5 text-zinc-400 min-w-0 truncate">
                            {prog.isLive ? (
                              <>
                                <span
                                  className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="truncate">
                                  {formatCompactStatus(prog.statusDetail, true)}
                                </span>
                              </>
                            ) : (
                              <span>{prog.isFinal ? 'Final' : startsTime ? `Starts ${startsTime}` : 'Scheduled'}</span>
                            )}
                          </span>
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 font-mono text-xs shrink-0',
                              legHit
                                ? 'text-emerald-400 font-semibold'
                                : propMissed
                                  ? 'text-rose-400 font-semibold'
                                  : legPush
                                    ? 'text-zinc-400 font-semibold'
                                    : 'text-zinc-300'
                            )}
                          >
                            <span>
                              {prog.current} / {prog.displayTarget}
                            </span>
                            {legHit && (
                              <span className="inline-flex items-center justify-center h-4 w-4 rounded-full bg-emerald-500/15 text-emerald-400">
                                <Check className="h-2.5 w-2.5" strokeWidth={3} />
                              </span>
                            )}
                            {propMissed && (
                              <span className="inline-flex items-center justify-center h-4 w-4 rounded-full bg-rose-500/15 text-rose-400">
                                <XCircle className="h-3 w-3" />
                              </span>
                            )}
                            {legPush && (
                              <span className="text-[10px] font-sans font-semibold text-zinc-400">
                                Push
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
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
              </div>
            );
          })}
        </div>

        {/* Missed Leg Summary Strip on Failed Parlays */}
        {missedLegSummaries.length > 0 && (
          <div className="border-t border-rose-500/20 bg-rose-500/[0.08] px-3.5 py-2 flex items-center gap-1.5 text-xs text-rose-300 min-w-0">
            <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
            <span className="font-semibold shrink-0">
              Missed{missedLegSummaries.length > 1 ? ` (${missedLegSummaries.length})` : ''}:
            </span>
            <span className="truncate text-rose-200/90">
              {missedLegSummaries.join(' · ')}
            </span>
          </div>
        )}

        {/* Premium Subtle Parlay / Ticket Footer */}
        <div className="bg-white/[0.02] border-t border-white/[0.06] px-3.5 py-3 rounded-b-2xl">
          {/* Top Row: Ticket label + odds (left) | Status badge + Delete (right) */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-zinc-200 truncate">
                {ticketLabel}
              </span>
              <span className="text-xs text-zinc-400 font-mono tabular-nums shrink-0">
                {ticketOdds > 0 ? `+${ticketOdds}` : ticketOdds}
              </span>
              {isRealMoneyMode && bet.sportsbook && (
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                  {bet.sportsbook}
                </span>
              )}
              {isRealMoneyMode && bet.profitBoostPercent && bet.profitBoostPercent > 0 && (
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 tabular-nums shrink-0">
                  +{bet.profitBoostPercent}%
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {isParlay &&
                (bet.status !== 'pending' ||
                  legs.some((leg, idx) => {
                    const st = leg.legStatus || leg.status || 'pending';
                    if (st !== 'pending') return true;
                    return leg.betType === 'player_prop' && Boolean(liveProgress?.[`${bet.id}:${idx}`]?.hit);
                  })) && (
                  <LegProgressPill legs={legs} betId={bet.id} liveProgress={liveProgress} />
                )}
              <span
                className={cn(
                  'text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap',
                  statusPill.className
                )}
              >
                {statusPill.label}
              </span>
              {canDelete && onDelete && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <button
                      type="button"
                      disabled={isDeleting}
                      aria-label={`Delete ${isParlay ? 'parlay' : 'pick'} and refund ${bet.stake.toFixed(2)} coins`}
                      title="Delete pick & refund coins"
                      className="h-6 w-6 rounded-full bg-white/[0.05] text-zinc-400 hover:text-rose-400 hover:bg-rose-500/15 inline-flex items-center justify-center transition-colors disabled:opacity-50"
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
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

          {/* Bottom Row: 2-Column Risk / To Win */}
          <div className="grid grid-cols-2 gap-3 mt-3 pt-2.5 border-t border-white/[0.06]">
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                Risk
              </span>
              <span className="text-sm font-semibold text-white font-mono tabular-nums mt-0.5">
                {isRealMoneyMode ? `$${bet.stake.toFixed(2)}` : `${bet.stake.toFixed(2)} coins`}
              </span>
            </div>

            <div className="flex flex-col text-right">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                {toWinLabel}
              </span>
              <span className="text-sm font-bold text-emerald-400 font-mono tabular-nums mt-0.5">
                {isRealMoneyMode ? `$${toWinAmount.toFixed(2)}` : `${toWinAmount.toFixed(2)} coins`}
              </span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
