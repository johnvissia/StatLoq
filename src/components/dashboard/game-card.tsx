'use client';
import React from 'react';
import type { Game, Team } from '@/lib/types';
import { Card } from '@/components/ui/card';
import { Ticket } from 'lucide-react';
import { useBetSlip, type BetSlipPick } from '@/context/BetSlipContext';
import { useOddsFormat } from '@/context/OddsFormatContext';
import { useProAccess } from '@/hooks/use-pro-access';
import { sportIconMap } from '@/lib/team-logos';
import { nbaTeamNameToAbbreviation } from '@/lib/nba-data';
import { nflTeamNameToAbbreviation } from '@/lib/nfl-data';
import { isExcludedGradingSport, isTopPickSport } from '@/lib/top-picks';
import Image from 'next/image';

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

function getMobileTeamCode(name: string, sport: string): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return '---';
  if (/^[A-Z]{2,4}$/.test(trimmed)) return trimmed;

  const s = sport.toUpperCase();
  const lower = trimmed.toLowerCase();

  if (s === 'NBA' && nbaTeamNameToAbbreviation[trimmed]) return nbaTeamNameToAbbreviation[trimmed];
  if (s === 'NFL' && nflTeamNameToAbbreviation[trimmed]) return nflTeamNameToAbbreviation[trimmed];
  if (s === 'NHL' && NHL_ABBR_MAP[lower]) return NHL_ABBR_MAP[lower];
  if (s === 'MLB' && MLB_ABBR_MAP[lower]) return MLB_ABBR_MAP[lower];

  if (nbaTeamNameToAbbreviation[trimmed]) return nbaTeamNameToAbbreviation[trimmed];
  if (nflTeamNameToAbbreviation[trimmed]) return nflTeamNameToAbbreviation[trimmed];
  if (NHL_ABBR_MAP[lower]) return NHL_ABBR_MAP[lower];
  if (MLB_ABBR_MAP[lower]) return MLB_ABBR_MAP[lower];
  if (trimmed === 'LA Clippers') return 'LAC';
  if (trimmed === 'LA Lakers') return 'LAL';

  const cleaned = trimmed.replace(/^(AFC|FC|CF|SC|AC|AS)\s+/i, '');
  const firstWord = (cleaned.split(/\s+/)[0] || trimmed).replace(/[^a-zA-Z0-9]/g, '');
  return firstWord.slice(0, 3).toUpperCase();
}

function formatCompactGameStatus(raw?: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (/^halftime$/i.test(s)) return 'Half';

  // "8:20 - 1st" or "8:20 - 1st Quarter" -> "1Q 8:20"
  const quarterMatch = s.match(/^([\d:.]+)\s*-\s*([1-4])(?:st|nd|rd|th)(?:\s+quarter)?$/i);
  if (quarterMatch) return `${quarterMatch[2]}Q ${quarterMatch[1]}`;

  const otMatch = s.match(/^([\d:.]+)\s*-\s*(\d*)?\s*(?:overtime|ot)$/i);
  if (otMatch) return `${otMatch[2] || ''}OT ${otMatch[1]}`;

  const periodMatch = s.match(/^([\d:.]+)\s*-\s*([1-3])(?:st|nd|rd)(?:\s+period)?$/i);
  if (periodMatch) return `P${periodMatch[2]} ${periodMatch[1]}`;

  return s
    .replace(/\bHalftime\b/i, 'Half')
    .replace(/\s*-\s*1st\s+Quarter/i, ' 1Q')
    .replace(/\s*-\s*2nd\s+Quarter/i, ' 2Q')
    .replace(/\s*-\s*3rd\s+Quarter/i, ' 3Q')
    .replace(/\s*-\s*4th\s+Quarter/i, ' 4Q');
}

const OddsButton = ({
  onClick,
  children,
  disabled = false,
  isSelected = false,
  isModelPick = false,
}: {
  onClick: (e: React.MouseEvent) => void;
  children: React.ReactNode;
  disabled?: boolean;
  isSelected?: boolean;
  isModelPick?: boolean;
}) => {
  let stateClass =
    'bg-slate-900/70 border-slate-800 text-slate-200 hover:bg-slate-800/80 hover:border-slate-600';

  if (isSelected) {
    // Selected betslip pick: clean indigo border + subtle tinted fill (never solid yellow)
    stateClass = 'bg-indigo-600/20 border-indigo-500 text-white hover:bg-indigo-600/25';
  } else if (isModelPick) {
    // Model pick: crisp emerald border + subtle tinted fill
    stateClass = 'bg-emerald-500/10 border-emerald-500/60 text-emerald-300 hover:bg-emerald-500/15';
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`w-full h-11 rounded-md border flex flex-col items-center justify-center px-1 sm:px-1.5 text-[11px] sm:text-xs leading-tight transition-colors disabled:opacity-40 disabled:pointer-events-none ${stateClass}`}
    >
      {children}
    </button>
  );
};

const getAbbreviatedLeague = (game: Game): string => {
  const sport = (game.sport || '').toUpperCase();
  const ctx = (game.leagueContext || '').toLowerCase();

  if (sport === 'NHL' || ctx.includes('hockey')) return 'NHL';
  if (sport === 'NBA' || ctx.includes('basketball association')) return 'NBA';
  if (sport === 'NFL' || ctx.includes('football league')) return 'NFL';
  if (sport === 'MLB' || ctx.includes('baseball')) return 'MLB';
  if (sport === 'NCAAM' || ctx.includes('mens college') || ctx.includes('ncaa')) return 'NCAAM';
  if (sport === 'EPL' || ctx.includes('premier league') || ctx.includes('eng.1')) return 'EPL';
  if (sport === 'MLS' || ctx.includes('major league soccer') || ctx.includes('usa.1')) return 'MLS';
  if (sport === 'UCL' || ctx.includes('champions league') || ctx.includes('uefa')) return 'UCL';
  if (sport === 'WNBA') return 'WNBA';

  if (game.sport) return game.sport.toUpperCase();
  return (game.leagueContext || '').slice(0, 8).toUpperCase();
};

const getMascot = (fullName: string) => {
  if (!fullName) return '';
  if (fullName.includes('Red Sox')) return 'Red Sox';
  if (fullName.includes('White Sox')) return 'White Sox';
  if (fullName.includes('Blue Jays')) return 'Blue Jays';
  if (fullName.includes('Trail Blazers')) return 'Trail Blazers';
  if (fullName.includes('Golden Knights')) return 'Golden Knights';
  if (fullName.includes('Diamondbacks')) return 'D-Backs';
  if (fullName.includes('Demon Deacons')) return 'Demon Deacons';
  if (fullName.includes('Tar Heels')) return 'Tar Heels';
  if (fullName.includes('Blue Devils')) return 'Blue Devils';
  if (fullName.includes('Red Raiders')) return 'Red Raiders';
  if (fullName.includes('Horned Frogs')) return 'Horned Frogs';
  if (fullName.includes('Cornhuskers')) return 'Cornhuskers';

  const parts = fullName.trim().split(' ');
  return parts[parts.length - 1];
};

const getModelPick = (game: Game) => {
  if (game.sport === 'NHL' || getAbbreviatedLeague(game) === 'NHL') {
    return null;
  }

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const homeNorm = norm(game.homeTeam.name);
  const awayNorm = norm(game.awayTeam.name);

  const homeSpread =
    typeof game.odds?.spread?.points === 'number' && Number.isFinite(game.odds.spread.points)
      ? game.odds.spread.points
      : undefined;
  const awaySpread = homeSpread !== undefined ? -homeSpread : undefined;
  const sportUpper = (game.sport || '').toUpperCase();
  const isSoccer = sportUpper === 'EPL' || sportUpper === 'UCL';

  const formatPts = (pts?: number) => {
    if (pts === undefined) return '';
    if (pts === 0) return 'PK';
    return pts > 0 ? `+${pts}` : `${pts}`;
  };

  if (game.modelPrediction) {
    // Never show a green Model Pick badge for paused college leagues (e.g. NCAAM)
    if (isExcludedGradingSport(game.sport)) {
      return null;
    }

    // Stay completely blank until the second/official model run confirms the pick
    if (game.modelPrediction.pickStage !== 'official') {
      return null;
    }

    // Keep NBA & NFL dashboard badges synced with the top-30% slate rule
    if (isTopPickSport(game.sport) && game.modelPrediction.isTopPick === false) {
      return null;
    }

    // Never show a spread-based model pick when no real Vegas spread is posted yet
    if (!isSoccer && homeSpread === undefined) {
      return null;
    }

    const betSig = (game.modelPrediction.betSignal || '').trim().toUpperCase();
    const isExplicitNoPlay = betSig === 'NO PLAY' || betSig === 'PASS';
    const recSide = game.modelPrediction.recommendedSide ? norm(game.modelPrediction.recommendedSide) : '';

    if (isExplicitNoPlay || !recSide) {
      return null;
    }

    // Never highlight tiny/noise edges (e.g., 0.1 pts) as a green Model Pick
    if (!isSoccer && homeSpread !== undefined) {
      const mktSpread = Number(homeSpread);
      const projSpread = Number(game.modelPrediction.projectedSpread);
      if (Number.isFinite(mktSpread) && Number.isFinite(projSpread)) {
        const absEdge = Math.abs(mktSpread - projSpread);
        const minEdge = sportUpper === 'NBA' ? 0.7 : 0.25;
        if (absEdge < minEdge) {
          return null;
        }
      }
    }

    if (recSide.includes(homeNorm) || homeNorm.includes(recSide)) {
      const mascot = getMascot(game.homeTeam.name);
      const spreadText = formatPts(homeSpread);
      return {
        teamName: game.homeTeam.name,
        mascot,
        spreadText,
        text: `${mascot} ${spreadText}`.trim(),
      };
    } else if (recSide.includes(awayNorm) || awayNorm.includes(recSide)) {
      const mascot = getMascot(game.awayTeam.name);
      const spreadText = formatPts(awaySpread);
      return {
        teamName: game.awayTeam.name,
        mascot,
        spreadText,
        text: `${mascot} ${spreadText}`.trim(),
      };
    }
  }

  return null;
};

const formatSpread = (pts?: number) => {
  if (pts === undefined || pts === null) return '-';
  if (pts === 0) return 'PK';
  return pts > 0 ? `+${pts}` : `${pts}`;
};

export function GameCard({
  game,
  onGameClick,
  hasActiveBet,
}: {
  game: Game;
  onGameClick: (game: Game) => void;
  hasActiveBet: boolean;
}) {
  const { picks, addPick } = useBetSlip();
  const { formatOdds } = useOddsFormat();

  const isLive = game.statusState === 'in';
  const isFinal = game.statusState === 'post';
  const canBet = game.statusState === 'pre';
  const isSoccer = ['EPL', 'UCL', 'MLS'].includes((game.sport || '').toUpperCase());

  const isPickInSlip = (betType: BetSlipPick['betType'], pick: string) => {
    const marketId = `${game.id}-${betType}`;
    const pickId = `${marketId}-${pick.replace(/\s/g, '')}`;
    return picks.some(p => p.id === pickId);
  };

  const gameDate = new Date(game.startTime);
  const now = new Date();
  const isToday = now.toLocaleDateString('en-CA') === gameDate.toLocaleDateString('en-CA');

  const gameTimeOrStatus =
    isLive || isFinal
      ? game.statusDetail
      : isToday
        ? gameDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        : gameDate.toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          });

  const handleBetSelection = (
    e: React.MouseEvent,
    pick: string,
    odds: number,
    betType: 'moneyline' | 'spread' | 'total'
  ) => {
    e.stopPropagation();
    addPick({
      pick,
      odds,
      betType,
      game,
      marketId: `${game.id}-${betType}`,
    });
  };

  const { odds, liveScore } = game;
  const { isPro } = useProAccess();
  const homeSpreadPoints = odds?.spread?.points ?? 0;
  const awaySpreadPoints = -homeSpreadPoints;
  const modelPick = isPro ? getModelPick(game) : null;

  const TeamRow = ({
    team,
    score,
    mlOdds,
    spreadPoints,
    spreadOdds,
    totalType,
    totalPoints,
    totalOdds,
  }: {
    team: Team;
    score?: number;
    mlOdds?: number;
    spreadPoints?: number;
    spreadOdds?: number;
    totalType?: 'Over' | 'Under';
    totalPoints?: number;
    totalOdds?: number;
  }) => {
    const FallbackIcon = sportIconMap[game.sport] || sportIconMap.Default;
    const showScore = isLive || isFinal;
    const isSpreadModelPick = Boolean(canBet && modelPick && modelPick.teamName === team.name);

    const spreadPickStr = `${team.name} ${formatSpread(spreadPoints)}`;
    const totalPickStr = `${totalType} ${totalPoints}`;

    return (
      <div className="flex items-center gap-2 sm:gap-3 w-full min-w-0">
        {/* Team Identity */}
        <div className="flex-grow flex items-center gap-2 sm:gap-2.5 min-w-0">
          <div className={`${showScore ? 'w-6 h-6' : 'w-6 h-6 sm:w-7 sm:h-7'} flex-shrink-0 flex items-center justify-center`}>
            {team.logo ? (
              <Image
                src={team.logo}
                alt={team.name}
                width={showScore ? 24 : 28}
                height={showScore ? 24 : 28}
                unoptimized
                className={`${showScore ? 'w-6 h-6' : 'w-6 h-6 sm:w-7 sm:h-7'} object-contain`}
              />
            ) : (
              <FallbackIcon className={`${showScore ? 'w-4 h-4' : 'w-5 h-5'} text-slate-500`} />
            )}
          </div>
          <div className="flex flex-col min-w-0 flex-shrink">
            <div className="flex items-baseline gap-1.5 min-w-0">
              <span className={`${showScore ? 'text-xs' : 'text-[13px] sm:text-sm'} font-medium text-slate-100 truncate leading-tight`}>
                {team.name}
              </span>
              {!isSoccer && team.record && (
                <span className="hidden sm:inline shrink-0 text-[11px] font-medium text-slate-500 tabular-nums">
                  {team.record}
                </span>
              )}
            </div>
            {!isSoccer && team.record && (
              <span className="sm:hidden text-[10px] font-medium text-slate-500 tabular-nums leading-tight">
                {team.record}
              </span>
            )}
            {game.sport === 'MLB' && canBet && team.startingPitcher && (
              <span className="text-[11px] text-slate-500 truncate">
                {team.startingPitcher.name} ({team.startingPitcher.era} ERA)
              </span>
            )}
          </div>
          {showScore && typeof score === 'number' && (
            <span className="ml-auto text-lg font-semibold text-white tabular-nums pl-2">
              {score}
            </span>
          )}
        </div>

        {/* Odds Columns */}
        {canBet && odds ? (
          <div className="flex gap-1 sm:gap-2 flex-shrink-0">
            {/* Moneyline */}
            <div className="w-[52px] sm:w-[68px]">
              <OddsButton
                onClick={(e) => handleBetSelection(e, team.name, mlOdds!, 'moneyline')}
                isSelected={isPickInSlip('moneyline', team.name)}
                disabled={mlOdds === undefined || mlOdds === 0}
              >
                <span className="font-mono font-semibold tabular-nums">
                  {formatOdds(mlOdds)}
                </span>
              </OddsButton>
            </div>

            {/* Spread */}
            <div className="w-[60px] sm:w-[78px]">
              <OddsButton
                onClick={(e) => handleBetSelection(e, spreadPickStr, spreadOdds!, 'spread')}
                isSelected={isPickInSlip('spread', spreadPickStr)}
                isModelPick={isSpreadModelPick}
                disabled={spreadOdds === undefined || spreadOdds === 0}
              >
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    isSpreadModelPick && !isPickInSlip('spread', spreadPickStr) ? 'text-emerald-300' : ''
                  }`}
                >
                  {formatSpread(spreadPoints)}
                </span>
                <span className="text-[10px] font-mono text-slate-400 tabular-nums mt-0.5">
                  {formatOdds(spreadOdds)}
                </span>
              </OddsButton>
            </div>

            {/* Total */}
            <div className="w-[60px] sm:w-[78px]">
              <OddsButton
                onClick={(e) => handleBetSelection(e, totalPickStr, totalOdds!, 'total')}
                isSelected={isPickInSlip('total', totalPickStr)}
                disabled={totalOdds === undefined || totalOdds === 0}
              >
                <span className="font-mono font-semibold tabular-nums">
                  {totalType === 'Over' ? 'O' : 'U'} {totalPoints}
                </span>
                <span className="text-[10px] font-mono text-slate-400 tabular-nums mt-0.5">
                  {formatOdds(totalOdds)}
                </span>
              </OddsButton>
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  const awayScoreVal = typeof liveScore?.away === 'number' ? liveScore.away : undefined;
  const homeScoreVal = typeof liveScore?.home === 'number' ? liveScore.home : undefined;
  const awayLost = Boolean(
    isFinal &&
      awayScoreVal !== undefined &&
      homeScoreVal !== undefined &&
      awayScoreVal < homeScoreVal
  );
  const homeLost = Boolean(
    isFinal &&
      awayScoreVal !== undefined &&
      homeScoreVal !== undefined &&
      homeScoreVal < awayScoreVal
  );
  const mobileStatusText = isLive || isFinal
    ? formatCompactGameStatus(game.statusDetail) || (isLive ? 'Live' : 'Final')
    : gameDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const FallbackIcon = sportIconMap[game.sport] || sportIconMap.Default;

  // Compact 2-column mobile card for Live/Final games (keeps pre-game odds cards & sm+ untouched)
  if (isLive || isFinal) {
    const mobileTeams: Array<{ team: Team; score?: number; isLoser: boolean }> = [
      { team: game.awayTeam, score: awayScoreVal, isLoser: awayLost },
      { team: game.homeTeam, score: homeScoreVal, isLoser: homeLost },
    ];

    return (
      <>
        {/* Mobile (< 640px): Compact 2-column Real Sports style card */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onGameClick(game)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onGameClick(game);
            }
          }}
          className={`sm:hidden relative rounded-xl bg-zinc-900/70 border p-2.5 flex flex-col justify-between active:scale-[0.98] transition-transform cursor-pointer overflow-hidden ${
            isLive ? 'border-white/[0.14]' : 'border-white/[0.08]'
          }`}
        >
          {isLive && (
            <span
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-rose-500/70 via-rose-400/50 to-transparent"
            />
          )}

          {/* Header: Status + Teal Ticket Icon */}
          <div className="flex items-center justify-between gap-1 pb-2 mb-2 border-b border-white/[0.06]">
            <div className="flex items-center gap-1.5 min-w-0">
              {isLive && (
                <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
              )}
              <span
                className={`text-[11px] font-medium truncate tabular-nums ${
                  isLive ? 'text-rose-400' : 'text-zinc-400'
                }`}
              >
                {mobileStatusText}
              </span>
            </div>
            {hasActiveBet && (
              <Ticket className="h-3.5 w-3.5 text-teal-400 shrink-0" aria-label="Active pick on this game" />
            )}
          </div>

          {/* Team Rows */}
          <div className="space-y-2">
            {mobileTeams.map(({ team, score, isLoser }) => (
              <div key={team.id || team.name} className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  {team.logo ? (
                    <Image
                      src={team.logo}
                      alt={team.name}
                      width={24}
                      height={24}
                      unoptimized
                      className="w-6 h-6 shrink-0 object-contain"
                    />
                  ) : (
                    <FallbackIcon className="w-5 h-5 shrink-0 text-zinc-500" />
                  )}
                  <div className="flex flex-col leading-tight min-w-0">
                    <span
                      className={`text-sm font-bold truncate ${
                        isLoser ? 'text-zinc-400' : 'text-white'
                      }`}
                    >
                      {getMobileTeamCode(team.name, game.sport)}
                    </span>
                    {!isSoccer && team.record && (
                      <span className="text-[10px] text-zinc-500 tabular-nums truncate">
                        {team.record}
                      </span>
                    )}
                  </div>
                </div>

                {score !== undefined && (
                  <span
                    className={`text-base font-bold tabular-nums shrink-0 ${
                      isLoser ? 'text-zinc-400' : 'text-white'
                    }`}
                  >
                    {score}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Desktop (sm+): Existing card layout */}
        <Card
          className="hidden sm:flex group relative transition-colors cursor-pointer overflow-hidden rounded-xl border border-slate-800/90 bg-slate-900/40 hover:bg-slate-900/70 hover:border-slate-700 flex-col min-h-[104px]"
          onClick={() => onGameClick(game)}
        >
          {/* Minimal Card Header: Start Time + Quiet Model Pick Tag */}
          <div className="px-3.5 py-2 flex justify-between items-center gap-2 border-b border-slate-800/60">
            <div className="flex items-center gap-2 min-w-0">
              {isLive && <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse shrink-0" />}
              <span
                className={`text-[11px] font-medium tabular-nums truncate ${
                  isLive ? 'text-rose-400' : 'text-slate-400'
                }`}
              >
                {gameTimeOrStatus}
              </span>
              {hasActiveBet && (
                <Ticket className="h-3 w-3 text-teal-400 shrink-0" />
              )}
            </div>
          </div>

          {/* Body */}
          <div className="px-3.5 py-3 flex flex-col gap-2">
            <div className="space-y-2">
              <TeamRow
                team={game.awayTeam}
                score={liveScore?.away}
                mlOdds={odds?.moneyline?.away}
                spreadPoints={awaySpreadPoints}
                spreadOdds={odds?.spread?.away}
                totalType="Over"
                totalPoints={odds?.total?.points}
                totalOdds={odds?.total?.over}
              />
              <TeamRow
                team={game.homeTeam}
                score={liveScore?.home}
                mlOdds={odds?.moneyline?.home}
                spreadPoints={homeSpreadPoints}
                spreadOdds={odds?.spread?.home}
                totalType="Under"
                totalPoints={odds?.total?.points}
                totalOdds={odds?.total?.under}
              />
            </div>
          </div>
        </Card>
      </>
    );
  }

  return (
    <Card
      className={`group relative transition-colors cursor-pointer overflow-hidden rounded-xl border border-slate-800/90 bg-slate-900/40 hover:bg-slate-900/70 hover:border-slate-700 flex flex-col ${
        isLive || isFinal ? 'min-h-[104px]' : 'min-h-[144px]'
      }`}
      onClick={() => onGameClick(game)}
    >
      {/* Minimal Card Header: Start Time + Quiet Model Pick Tag */}
      <div className="px-2.5 sm:px-3.5 py-2 flex justify-between items-center gap-2 border-b border-slate-800/60">
        <div className="flex items-center gap-2 min-w-0">
          {isLive && <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse shrink-0" />}
          <span
            className={`text-[11px] font-medium tabular-nums truncate ${
              isLive ? 'text-rose-400' : 'text-slate-400'
            }`}
          >
            {gameTimeOrStatus}
          </span>
          {hasActiveBet && (
            <Ticket className="h-3 w-3 text-indigo-400 shrink-0" />
          )}
        </div>

        {canBet && modelPick && (
          <span className="text-[11px] font-medium text-emerald-400/90 truncate shrink-0 tabular-nums">
            Model Pick <span className="text-slate-600 mx-0.5">•</span> {modelPick.text}
          </span>
        )}
      </div>

      {/* Body */}
      <div className="px-2.5 sm:px-3.5 py-3 flex flex-col gap-2">
        {canBet && odds && (
          <div className="flex w-full justify-end pb-1">
            <div className="flex gap-1 sm:gap-2 text-[10px] font-medium text-slate-500 uppercase tracking-wider">
              <span className="w-[52px] sm:w-[68px] text-center">ML</span>
              <span className="w-[60px] sm:w-[78px] text-center">Spread</span>
              <span className="w-[60px] sm:w-[78px] text-center">Total</span>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <TeamRow
            team={game.awayTeam}
            score={liveScore?.away}
            mlOdds={odds?.moneyline?.away}
            spreadPoints={awaySpreadPoints}
            spreadOdds={odds?.spread?.away}
            totalType="Over"
            totalPoints={odds?.total?.points}
            totalOdds={odds?.total?.over}
          />
          <TeamRow
            team={game.homeTeam}
            score={liveScore?.home}
            mlOdds={odds?.moneyline?.home}
            spreadPoints={homeSpreadPoints}
            spreadOdds={odds?.spread?.home}
            totalType="Under"
            totalPoints={odds?.total?.points}
            totalOdds={odds?.total?.under}
          />
        </div>
      </div>
    </Card>
  );
}
