'use client';

import type { Game } from '@/lib/types';
import { useBetSlip } from '@/context/BetSlipContext';
import { useOddsFormat } from '@/context/OddsFormatContext';
import { useProAccess } from '@/hooks/use-pro-access';
import { sportIconMap } from '@/lib/team-logos';
import Image from 'next/image';
import { cn } from '@/lib/utils';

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
}) => (
  <button
    type="button"
    onClick={(e) => {
      e.stopPropagation();
      onClick(e);
    }}
    disabled={disabled}
    className={cn(
      'w-full h-12 rounded-lg border flex flex-col items-center justify-center px-2 text-xs leading-tight transition-colors disabled:opacity-40 disabled:pointer-events-none',
      isSelected
        ? 'bg-indigo-500/20 border-indigo-400/70 text-white'
        : isModelPick
          ? 'bg-emerald-500/10 border-emerald-500/60 text-emerald-300 hover:bg-emerald-500/15'
          : 'bg-white/[0.03] border-white/10 text-slate-100 hover:border-white/25 hover:bg-white/[0.06]'
    )}
  >
    {children}
  </button>
);

const normTeamKey = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function getPickedTeamName(game: Game): string | null {
  if (game.sport === 'NHL' || !game.modelPrediction) return null;
  const sig = (game.modelPrediction.betSignal || '').trim().toUpperCase();
  const rec = (game.modelPrediction.recommendedSide || '').trim();
  if (!rec || sig === 'NO PLAY' || sig === 'PASS') return null;
  const recN = normTeamKey(rec);
  const homeN = normTeamKey(game.homeTeam.name);
  const awayN = normTeamKey(game.awayTeam.name);
  if (recN && (recN.includes(homeN) || homeN.includes(recN))) return game.homeTeam.name;
  if (recN && (recN.includes(awayN) || awayN.includes(recN))) return game.awayTeam.name;
  return null;
}

const formatSpread = (pts?: number) => {
  if (pts === undefined || pts === null) return '-';
  if (pts === 0) return 'PK';
  return pts > 0 ? `+${pts}` : `${pts}`;
};

export function MainLinesView({ game }: { game: Game }) {
  const { addPick, picks } = useBetSlip();
  const { formatOdds } = useOddsFormat();
  const { isPro } = useProAccess();
  const { odds, homeTeam, awayTeam, sport, statusState } = game;
  const canBet = statusState === 'pre';
  const modelPickTeamName = isPro && canBet ? getPickedTeamName(game) : null;
  const isAwaySpreadModelPick = Boolean(modelPickTeamName && modelPickTeamName === awayTeam.name);
  const isHomeSpreadModelPick = Boolean(modelPickTeamName && modelPickTeamName === homeTeam.name);

  if (!odds) {
    return (
      <div className="rounded-lg border border-dashed border-white/10 py-6 text-center text-xs text-slate-500">
        Odds for this game are not available yet.
      </div>
    );
  }

  const handlePick = (
    pick: string,
    pickOdds: number,
    betType: 'moneyline' | 'spread' | 'total'
  ) => {
    addPick({
      game,
      pick,
      odds: pickOdds,
      betType,
      marketId: `${game.id}-${betType}`,
    });
  };

  const isPickInSlip = (betType: 'moneyline' | 'spread' | 'total', pick: string) => {
    const marketId = `${game.id}-${betType}`;
    const pickId = `${marketId}-${pick.replace(/\s/g, '')}`;
    return picks.some(p => p.id === pickId);
  };

  const homeSpreadPoints = odds.spread?.points ?? 0;
  const awaySpreadPoints = -homeSpreadPoints;
  const awaySpreadLabel = formatSpread(awaySpreadPoints);
  const homeSpreadLabel = formatSpread(homeSpreadPoints);
  const awaySpreadPick = `${awayTeam.name} ${awaySpreadLabel}`;
  const homeSpreadPick = `${homeTeam.name} ${homeSpreadLabel}`;

  const AwayIcon = sportIconMap[sport] || sportIconMap.Default;
  const HomeIcon = sportIconMap[sport] || sportIconMap.Default;
  const isSoccer = ['EPL', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1'].includes(sport);

  return (
    <div className="space-y-2.5 sm:space-y-2">
      {/* Column Headers */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(160px,1.15fr)_1fr] items-center gap-2 sm:gap-3 px-1">
        <div />
        <div className="grid grid-cols-[62px_62px_62px] sm:grid-cols-3 gap-1.5 sm:gap-2.5 text-center text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          <div>Spread</div>
          <div>Total</div>
          <div>ML</div>
        </div>
      </div>

      {/* Away Team Row */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(160px,1.15fr)_1fr] items-center gap-2 sm:gap-3 px-1">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          {awayTeam.logo ? (
            <Image
              src={awayTeam.logo}
              alt={awayTeam.name}
              width={26}
              height={26}
              unoptimized
              className="h-6 w-6 sm:h-5 sm:w-5 object-contain shrink-0"
            />
          ) : (
            <AwayIcon className="h-5 w-5 sm:h-4 sm:w-4 text-slate-500 shrink-0" />
          )}
          <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1.5 min-w-0">
            <span className="truncate text-[13px] sm:text-sm font-semibold sm:font-medium text-slate-100 leading-tight">
              {awayTeam.name}
            </span>
            {!isSoccer && awayTeam.record && (
              <span className="shrink-0 text-[11px] text-slate-400 sm:text-slate-500 tabular-nums leading-tight">
                {awayTeam.record}
              </span>
            )}
          </div>
        </div>
        <div className="grid grid-cols-[62px_62px_62px] sm:grid-cols-3 gap-1.5 sm:gap-2.5">
          {odds.spread && odds.spread.away !== undefined ? (
            <OddsButton
              onClick={() => handlePick(awaySpreadPick, odds.spread.away, 'spread')}
              disabled={!canBet || odds.spread.away === 0}
              isSelected={isPickInSlip('spread', awaySpreadPick)}
              isModelPick={isAwaySpreadModelPick}
            >
              <span
                className={cn(
                  'font-mono font-semibold tabular-nums',
                  isAwaySpreadModelPick && !isPickInSlip('spread', awaySpreadPick) && 'text-emerald-300'
                )}
              >
                {awaySpreadLabel}
              </span>
              <span className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                {formatOdds(odds.spread.away)}
              </span>
            </OddsButton>
          ) : (
            <div className="flex h-12 items-center justify-center rounded-lg border border-white/5 text-xs text-slate-600">
              -
            </div>
          )}

          {odds.total && odds.total.over !== undefined ? (
            <OddsButton
              onClick={() => handlePick(`Over ${odds.total.points}`, odds.total.over, 'total')}
              disabled={!canBet || odds.total.over === 0}
              isSelected={isPickInSlip('total', `Over ${odds.total.points}`)}
            >
              <span className="font-mono font-semibold tabular-nums whitespace-nowrap">O {odds.total.points}</span>
              <span className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                {formatOdds(odds.total.over)}
              </span>
            </OddsButton>
          ) : (
            <div className="flex h-12 items-center justify-center rounded-lg border border-white/5 text-xs text-slate-600">
              -
            </div>
          )}

          {odds.moneyline && odds.moneyline.away !== undefined ? (
            <OddsButton
              onClick={() => handlePick(awayTeam.name, odds.moneyline.away, 'moneyline')}
              disabled={!canBet || odds.moneyline.away === 0}
              isSelected={isPickInSlip('moneyline', awayTeam.name)}
            >
              <span className="font-mono font-semibold tabular-nums">
                {formatOdds(odds.moneyline.away)}
              </span>
            </OddsButton>
          ) : (
            <div className="flex h-12 items-center justify-center rounded-lg border border-white/5 text-xs text-slate-600">
              -
            </div>
          )}
        </div>
      </div>

      {/* Draw Row for Soccer 3-Way Markets */}
      {isSoccer && odds.moneyline?.draw !== undefined && odds.moneyline.draw !== 0 ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(160px,1.15fr)_1fr] items-center gap-2 sm:gap-3 px-1">
          <div className="pl-8 sm:pl-7 text-[13px] sm:text-sm font-medium text-slate-400">Draw</div>
          <div className="grid grid-cols-[62px_62px_62px] sm:grid-cols-3 gap-1.5 sm:gap-2.5">
            <div className="flex h-12 items-center justify-center rounded-lg border border-white/5 text-xs text-slate-600">
              -
            </div>
            <div className="flex h-12 items-center justify-center rounded-lg border border-white/5 text-xs text-slate-600">
              -
            </div>
            <OddsButton
              onClick={() => handlePick('Draw', odds.moneyline.draw!, 'moneyline')}
              disabled={!canBet}
              isSelected={isPickInSlip('moneyline', 'Draw')}
            >
              <span className="font-mono font-semibold tabular-nums">
                {formatOdds(odds.moneyline.draw)}
              </span>
            </OddsButton>
          </div>
        </div>
      ) : null}

      {/* Home Team Row */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(160px,1.15fr)_1fr] items-center gap-2 sm:gap-3 px-1">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          {homeTeam.logo ? (
            <Image
              src={homeTeam.logo}
              alt={homeTeam.name}
              width={26}
              height={26}
              unoptimized
              className="h-6 w-6 sm:h-5 sm:w-5 object-contain shrink-0"
            />
          ) : (
            <HomeIcon className="h-5 w-5 sm:h-4 sm:w-4 text-slate-500 shrink-0" />
          )}
          <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1.5 min-w-0">
            <span className="truncate text-[13px] sm:text-sm font-semibold sm:font-medium text-slate-100 leading-tight">
              {homeTeam.name}
            </span>
            {!isSoccer && homeTeam.record && (
              <span className="shrink-0 text-[11px] text-slate-400 sm:text-slate-500 tabular-nums leading-tight">
                {homeTeam.record}
              </span>
            )}
          </div>
        </div>
        <div className="grid grid-cols-[62px_62px_62px] sm:grid-cols-3 gap-1.5 sm:gap-2.5">
          {odds.spread && odds.spread.home !== undefined ? (
            <OddsButton
              onClick={() => handlePick(homeSpreadPick, odds.spread.home, 'spread')}
              disabled={!canBet || odds.spread.home === 0}
              isSelected={isPickInSlip('spread', homeSpreadPick)}
              isModelPick={isHomeSpreadModelPick}
            >
              <span
                className={cn(
                  'font-mono font-semibold tabular-nums',
                  isHomeSpreadModelPick && !isPickInSlip('spread', homeSpreadPick) && 'text-emerald-300'
                )}
              >
                {homeSpreadLabel}
              </span>
              <span className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                {formatOdds(odds.spread.home)}
              </span>
            </OddsButton>
          ) : (
            <div className="flex h-12 items-center justify-center rounded-lg border border-white/5 text-xs text-slate-600">
              -
            </div>
          )}

          {odds.total && odds.total.under !== undefined ? (
            <OddsButton
              onClick={() => handlePick(`Under ${odds.total.points}`, odds.total.under, 'total')}
              disabled={!canBet || odds.total.under === 0}
              isSelected={isPickInSlip('total', `Under ${odds.total.points}`)}
            >
              <span className="font-mono font-semibold tabular-nums whitespace-nowrap">U {odds.total.points}</span>
              <span className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                {formatOdds(odds.total.under)}
              </span>
            </OddsButton>
          ) : (
            <div className="flex h-12 items-center justify-center rounded-lg border border-white/5 text-xs text-slate-600">
              -
            </div>
          )}

          {odds.moneyline && odds.moneyline.home !== undefined ? (
            <OddsButton
              onClick={() => handlePick(homeTeam.name, odds.moneyline.home, 'moneyline')}
              disabled={!canBet || odds.moneyline.home === 0}
              isSelected={isPickInSlip('moneyline', homeTeam.name)}
            >
              <span className="font-mono font-semibold tabular-nums">
                {formatOdds(odds.moneyline.home)}
              </span>
            </OddsButton>
          ) : (
            <div className="flex h-12 items-center justify-center rounded-lg border border-white/5 text-xs text-slate-600">
              -
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
