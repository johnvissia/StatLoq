'use client';

import { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { normalizePlayerName, type ActivePropSport } from '@/lib/prop-utils';
import {
  GAMELOG_CACHE,
  getTrendStatValue,
  didStatHit,
  type PlayerMeta,
} from '@/lib/prop-shared';

export function TeamLogoImg({
  src,
  name,
  size = 'md',
  className,
}: {
  src: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const dim =
    className || (size === 'xs' ? 'w-3.5 h-3.5' : size === 'sm' ? 'w-5 h-5' : 'w-6 h-6');
  const initials = (name || '?')
    .split(/\s+/)
    .map(w => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (!src || failed) {
    return (
      <div
        className={`${dim} rounded-full bg-slate-800 flex items-center justify-center text-[7px] font-bold text-slate-400 shrink-0`}
      >
        {initials}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      className={`${dim} object-contain shrink-0`}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function resolveOpponentLogo(game: any, sport: ActivePropSport): string | null {
  if (game?.opponentLogo) return String(game.opponentLogo);
  const rawAbbr = String(game?.opponentAbbr || game?.opponent || '')
    .replace(/^(?:vs\.?|@)\s*/i, '')
    .trim();
  if (!rawAbbr || rawAbbr.toUpperCase() === 'OPP') return null;
  const sportSlug = sport === 'NBA' ? 'nba' : sport === 'NFL' ? 'nfl' : null;
  if (!sportSlug) return null;
  return `https://a.espncdn.com/i/teamlogos/${sportSlug}/500/${rawAbbr.toLowerCase()}.png`;
}

function getHexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0.2;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Clean FanDuel-style jersey SVG avatar with team primary + secondary trim colors,
 * player jersey number (when available), and overlapping miniature team logo badge.
 */
export function JerseyBadge({
  meta,
  fallbackLogo,
  size = 'default',
}: {
  meta?: PlayerMeta;
  fallbackLogo?: string | null;
  size?: 'default' | 'lg';
}) {
  const [logoFailed, setLogoFailed] = useState(false);
  const rawPrimary = (meta?.teamColor || '').replace('#', '');
  const rawAlt = (meta?.teamAltColor || '').replace('#', '');
  const hasValidPrimary = /^[0-9a-fA-F]{6}$/.test(rawPrimary);
  const primaryHex = hasValidPrimary ? `#${rawPrimary}` : '#334155';
  const primaryLum = getHexLuminance(primaryHex);
  // Lift ultra-dark team colors (e.g., #000000, #021018) so the jersey silhouette never disappears on dark cards
  const jerseyFill = primaryLum < 0.025 ? '#1e293b' : primaryHex;
  const altHex = /^[0-9a-fA-F]{6}$/.test(rawAlt) ? `#${rawAlt}` : '';
  const altLum = altHex ? getHexLuminance(altHex) : 0;
  // Ensure trim stroke has enough contrast against the dark card background
  const trimColor =
    altHex && altLum >= 0.08 ? altHex : 'rgba(226,232,240,0.68)';
  const numColor = getHexLuminance(jerseyFill) > 0.45 ? '#0f172a' : '#ffffff';
  const circleBg = primaryLum < 0.025 ? 'rgba(51,65,85,0.28)' : `${primaryHex}26`;
  const circleBorder = primaryLum < 0.025 ? 'rgba(148,163,184,0.45)' : `${primaryHex}88`;
  const badgeLogo = meta?.teamLogo || fallbackLogo || null;
  const jerseyNum = meta?.jersey ? String(meta.jersey).slice(0, 2) : '';

  useEffect(() => {
    setLogoFailed(false);
  }, [badgeLogo]);

  const isLg = size === 'lg';

  return (
    <div
      className={
        isLg
          ? 'relative w-[52px] h-[52px] shrink-0 flex items-center justify-center'
          : 'relative w-12 h-12 sm:w-11 sm:h-11 shrink-0 flex items-center justify-center'
      }
    >
      <div
        style={{ backgroundColor: circleBg, borderColor: circleBorder }}
        className={
          isLg
            ? 'w-[52px] h-[52px] rounded-xl border flex items-center justify-center overflow-hidden'
            : 'w-12 h-12 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center overflow-hidden'
        }
      >
        <svg viewBox="0 0 36 36" className={isLg ? 'w-10 h-10' : 'w-9 h-9 sm:w-8 sm:h-8'} aria-hidden="true">
          <path
            d="M11 6 L14.5 6 C15.2 8.2 16.4 9.2 18 9.2 C19.6 9.2 20.8 8.2 21.5 6 L25 6 L31 11.5 L27.2 15.5 L25 13.8 L25 30 L11 30 L11 13.8 L8.8 15.5 L5 11.5 Z"
            fill={jerseyFill}
            stroke={trimColor}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M14.5 6 C15.2 8.2 16.4 9.2 18 9.2 C19.6 9.2 20.8 8.2 21.5 6"
            fill="none"
            stroke={trimColor}
            strokeWidth="1.5"
          />
          {jerseyNum ? (
            <text
              x="18"
              y="22.8"
              textAnchor="middle"
              fill={numColor}
              fontSize={jerseyNum.length > 1 ? '10' : '11'}
              fontWeight="800"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {jerseyNum}
            </text>
          ) : null}
        </svg>
      </div>

      {badgeLogo && !logoFailed && (
        <div
          className={
            isLg
              ? 'absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#0b1118] ring-2 ring-[#0b1118] border border-slate-600/90 flex items-center justify-center overflow-hidden p-[2px]'
              : 'absolute -bottom-0.5 -right-0.5 w-[22px] h-[22px] sm:w-[19px] sm:h-[19px] rounded-full bg-[#0b1118] ring-2 ring-[#0b1118] border border-slate-600/90 flex items-center justify-center overflow-hidden p-[2px]'
          }
        >
          <img
            src={badgeLogo}
            alt=""
            className="w-full h-full object-contain"
            loading="lazy"
            onError={() => setLogoFailed(true)}
          />
        </div>
      )}
    </div>
  );
}

export function PlayerTrendPanel({
  athleteId,
  playerName,
  matchup,
  sport,
  marketKey,
  line,
  side = 'over',
  isAlt = false,
  initialGames,
  defaultGameCount = 10,
}: {
  athleteId?: string;
  playerName: string;
  matchup: string;
  sport: ActivePropSport;
  marketKey: string;
  line: number;
  side?: 'over' | 'under';
  isAlt?: boolean;
  initialGames?: any[];
  defaultGameCount?: number;
}) {
  const cacheKey = `${sport}:${athleteId || normalizePlayerName(playerName)}`;
  const seeded = initialGames && initialGames.length > 0 ? initialGames : GAMELOG_CACHE.get(cacheKey);
  const [games, setGames] = useState<any[]>(() => seeded || []);
  const [loading, setLoading] = useState<boolean>(() => !seeded);
  const [gameCount, setGameCount] = useState<number>(defaultGameCount);

  useEffect(() => {
    setGameCount(defaultGameCount);
  }, [defaultGameCount]);

  useEffect(() => {
    if (initialGames && initialGames.length > 0) {
      GAMELOG_CACHE.set(cacheKey, initialGames);
      setGames(initialGames);
      setLoading(false);
      return;
    }

    if (GAMELOG_CACHE.has(cacheKey)) {
      setGames(GAMELOG_CACHE.get(cacheKey)!);
      setLoading(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    const params = new URLSearchParams({ sport, playerName, matchup });
    if (athleteId) params.set('athleteId', athleteId);

    fetch(`/api/player-gamelog?${params.toString()}`)
      .then(r => r.json())
      .then(data => {
        if (isMounted && data.success && Array.isArray(data.games)) {
          GAMELOG_CACHE.set(cacheKey, data.games);
          setGames(data.games);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [cacheKey, sport, athleteId, playerName, matchup, initialGames]);

  if (loading) {
    return (
      <div className="bg-[#0b0e17] px-5 py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
        <span>Loading game logs...</span>
      </div>
    );
  }

  if (games.length === 0) {
    return (
      <div className="bg-[#0b0e17] px-5 py-5 text-center text-xs text-slate-500">
        No recent ESPN game log found for {playerName}.
      </div>
    );
  }

  const displayed = games.slice(-gameCount);
  const toggleOptions = Array.from(new Set([5, 10, defaultGameCount])).sort((a, b) => a - b);
  const isDense = displayed.length > 10;
  const values = displayed.map(g => getTrendStatValue(g, marketKey));
  const maxVal = Math.max(...values, line, 1) * 1.18;
  const lineBottomPct = Math.min(Math.max((line / maxVal) * 100, 4), 92);
  const hitCount = values.filter(v => didStatHit(v, line, side, isAlt)).length;
  const hitPct = displayed.length > 0 ? Math.round((hitCount / displayed.length) * 100) : 0;
  const avgVal = values.length > 0 ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1) : '0.0';

  return (
    <div className="bg-[#0b0e17] px-4 sm:px-6 pt-3 pb-4 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-3.5 sm:gap-4 text-xs">
          <span className="text-slate-400">
            Avg <span className="font-mono font-semibold text-white tabular-nums ml-0.5">{avgVal}</span>
          </span>
          <span className="text-slate-400">
            Line{' '}
            <span className="font-mono font-semibold text-white tabular-nums ml-0.5">
              {side === 'under' ? `U ${line}` : line}
            </span>
          </span>
          <span className="text-slate-400">
            Hit{' '}
            <span
              className={`font-mono font-semibold tabular-nums ml-0.5 ${
                hitPct >= 50 ? 'text-emerald-400/90' : 'text-rose-400/90'
              }`}
            >
              {hitCount}/{displayed.length} ({hitPct}%)
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1">
          {toggleOptions.map(n => (
            <button
              key={n}
              type="button"
              onClick={e => {
                e.stopPropagation();
                setGameCount(n);
              }}
              className={`text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors tabular-nums ${
                gameCount === n ? 'bg-slate-800 text-white' : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              {n}G
            </button>
          ))}
        </div>
      </div>

      <div className="pt-1">
        <div className={`relative h-28 pr-10 sm:pr-11 flex items-end justify-around ${isDense ? 'gap-1 sm:gap-1.5' : 'gap-1.5 sm:gap-2.5'} border-b border-slate-800/80`}>
          <div
            className="absolute left-0 right-0 h-0 border-t border-dashed border-slate-200/55 pointer-events-none z-30"
            style={{ bottom: `${lineBottomPct}%` }}
          >
            <span className="absolute right-0 top-0 -translate-y-1/2 rounded bg-[#131826] border border-slate-400/35 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-white tabular-nums leading-none shadow-sm">
              {line}
            </span>
          </div>

          {displayed.map((g, idx) => {
            const val = values[idx];
            const isHit = didStatHit(val, line, side, isAlt);
            const isPush = !isAlt && val === line;
            const heightPct = val === 0 ? 0 : Math.max((val / maxVal) * 100, 5);

            return (
              <div key={idx} className="flex-1 flex flex-col items-center justify-end h-full relative z-20">
                {val > 0 ? (
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={`w-full ${isDense ? 'max-w-[20px]' : displayed.length > 5 ? 'max-w-[28px]' : 'max-w-[44px]'} rounded-t-[3px] transition-all ${
                      isHit ? 'bg-emerald-500/70' : isPush ? 'bg-slate-500/70' : 'bg-rose-500/60'
                    }`}
                  />
                ) : (
                  <div
                    className={`w-full ${isDense ? 'max-w-[20px]' : 'max-w-[28px]'} h-[2px] rounded-full ${
                      isHit ? 'bg-emerald-500/70' : 'bg-rose-500/45'
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className={`pr-10 sm:pr-11 flex items-start justify-around ${isDense ? 'gap-1 sm:gap-1.5' : 'gap-1.5 sm:gap-2.5'} pt-2`}>
          {displayed.map((g, idx) => {
            const val = values[idx];
            const isHit = didStatHit(val, line, side, isAlt);
            const isPush = !isAlt && val === line;
            const oppAbbr = String(g.opponentAbbr || g.opponent || '')
              .replace(/^(?:vs\.?|@)\s*/i, '')
              .trim();
            const oppLogo = resolveOpponentLogo(g, sport);

            return (
              <div
                key={idx}
                title={g.opponent}
                className="flex-1 flex flex-col items-center min-w-0"
              >
                <span
                  className={`${isDense ? 'text-[9px] sm:text-[10px]' : 'text-[11px]'} font-mono font-semibold tabular-nums leading-tight ${
                    isHit ? 'text-emerald-400/90' : isPush ? 'text-slate-300' : 'text-rose-400/85'
                  }`}
                >
                  {val}
                </span>
                <div className="sm:hidden mt-1 flex items-center justify-center">
                  <TeamLogoImg
                    src={oppLogo}
                    name={oppAbbr || g.opponent || '?'}
                    className={isDense ? 'w-4 h-4' : 'w-5 h-5'}
                  />
                </div>
                <span className={`hidden sm:inline ${isDense ? 'text-[9px]' : 'text-[10px]'} text-slate-500 truncate max-w-full mt-0.5`}>
                  {g.opponent}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
