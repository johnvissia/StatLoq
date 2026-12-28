'use client';

import { useId } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';

export interface PerformanceChartPoint {
  date: string;
  units: number;
  betLabel?: string;
  betProfit?: number;
  betResult?: 'won' | 'lost';
  matchup?: string;
}

interface PerformanceChartProps {
  data: PerformanceChartPoint[];
  isRealMoneyMode?: boolean;
  mode?: 'date' | 'bet';
}

function formatAxisValue(value: number, isRealMoneyMode: boolean): string {
  if (!Number.isFinite(value)) return isRealMoneyMode ? '$0' : '0';
  const rounded = Math.round(value * 100) / 100;
  const display = Number.isInteger(rounded) ? `${Math.abs(rounded)}` : Math.abs(rounded).toFixed(2);
  if (isRealMoneyMode) {
    return rounded < 0 ? `-$${display}` : `$${display}`;
  }
  return rounded < 0 ? `-${display}` : display;
}

function formatTooltipValue(value: number, isRealMoneyMode: boolean): string {
  const abs = Math.abs(value).toFixed(2);
  if (isRealMoneyMode) {
    if (value < 0) return `-$${abs}`;
    if (value > 0) return `+$${abs}`;
    return '$0.00';
  }
  if (value < 0) return `-${abs} Coins`;
  if (value > 0) return `+${abs} Coins`;
  return '0.00 Coins';
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ value?: number; payload?: PerformanceChartPoint }>;
  label?: string;
  isRealMoneyMode?: boolean;
  mode?: 'date' | 'bet';
}

function ProfitTooltip({ active, payload, label, isRealMoneyMode = true, mode = 'date' }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  const value = Number(payload[0]?.value ?? 0);
  const colorClass = value > 0 ? 'text-emerald-400' : value < 0 ? 'text-rose-400' : 'text-slate-100';

  const hasBetDetail = mode === 'bet' && point && typeof point.betProfit === 'number';
  const betColorClass =
    point?.betResult === 'won'
      ? 'text-emerald-400'
      : point?.betResult === 'lost'
        ? 'text-rose-400'
        : 'text-slate-300';

  return (
    <div className="max-w-[220px] rounded-lg border border-white/10 bg-[#0b0f17]/95 px-3 py-2 shadow-xl backdrop-blur-sm">
      <div className="text-[11px] font-medium text-slate-400">
        {hasBetDetail ? `${point.betLabel || label} · ${point.date}` : label}
      </div>
      <div className={`mt-0.5 text-sm font-semibold tabular-nums ${colorClass}`}>
        {formatTooltipValue(value, isRealMoneyMode)}
      </div>
      {hasBetDetail && (
        <div className="mt-1.5 border-t border-white/10 pt-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-3">
            <span className={`font-semibold uppercase tracking-wide ${betColorClass}`}>
              {point.betResult === 'won' ? 'Won' : 'Lost'}
            </span>
            <span className={`font-mono font-medium tabular-nums ${betColorClass}`}>
              {formatTooltipValue(point.betProfit!, isRealMoneyMode)}
            </span>
          </div>
          {point.matchup && (
            <div className="mt-0.5 truncate text-[10px] text-slate-400">
              {point.matchup}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function computeNiceTicks(dataMin: number, dataMax: number): number[] {
  const minVal = Math.min(dataMin, 0);
  const maxVal = Math.max(dataMax, 0);
  const span = maxVal - minVal;

  if (span === 0) return [-5, 0, 5];

  const targetIntervals = 4;
  const roughStep = span / targetIntervals;
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;

  let step: number;
  if (norm <= 1) step = 1 * mag;
  else if (norm <= 2) step = 2 * mag;
  else if (norm <= 2.5) step = 2.5 * mag;
  else if (norm <= 5) step = 5 * mag;
  else step = 10 * mag;

  // Prefer clean integer multiples of 5 for typical coin/dollar ranges
  if (span >= 6 && step < 5) step = 5;
  if (step < 1) step = Math.ceil(roughStep * 2) / 2 || 1;

  const tickMin = Math.floor(minVal / step) * step;
  const tickMax = Math.ceil(maxVal / step) * step;

  const ticks: number[] = [];
  for (let t = tickMin; t <= tickMax + step * 0.001; t += step) {
    ticks.push(Math.round(t * 100) / 100);
  }
  return ticks;
}

export function PerformanceChart({ data, isRealMoneyMode = true, mode = 'date' }: PerformanceChartProps) {
  const uid = useId().replace(/:/g, '');
  const strokeGradId = `profit-stroke-${uid}`;
  const fillGradId = `profit-fill-${uid}`;

  if (!data || data.length === 0) {
    return (
      <div className="flex h-full min-h-[260px] w-full items-center justify-center rounded-lg border border-dashed border-white/[0.08] text-sm text-slate-500">
        No settled bets yet for this filter.
      </div>
    );
  }

  const values = data.map(d => d.units);
  const dataMax = Math.max(...values, 0);
  const dataMin = Math.min(...values, 0);
  const yTicks = computeNiceTicks(dataMin, dataMax);
  const yMin = yTicks[0];
  const yMax = yTicks[yTicks.length - 1];

  // Percentage from top (yMax) down to 0 so green sits strictly above 0 and red below 0
  const zeroOffset =
    yMax <= 0 ? 0 : yMin >= 0 ? 1 : yMax / (yMax - yMin);

  return (
    <div className="h-full min-h-[280px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
          <defs>
            <linearGradient id={strokeGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset={0} stopColor="#34d399" />
              <stop offset={zeroOffset} stopColor="#34d399" />
              <stop offset={zeroOffset} stopColor="#fb7185" />
              <stop offset={1} stopColor="#fb7185" />
            </linearGradient>
            <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset={0} stopColor="#34d399" stopOpacity={0.11} />
              <stop offset={zeroOffset} stopColor="#34d399" stopOpacity={0.01} />
              <stop offset={zeroOffset} stopColor="#fb7185" stopOpacity={0.01} />
              <stop offset={1} stopColor="#fb7185" stopOpacity={0.11} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="3 3"
            vertical={false}
            stroke="rgba(255,255,255,0.05)"
          />
          <XAxis
            dataKey={mode === 'bet' ? 'betLabel' : 'date'}
            axisLine={false}
            tickLine={false}
            tick={{ fill: '#64748b', fontSize: 11 }}
            dy={8}
            minTickGap={24}
          />
          <YAxis
            domain={[yMin, yMax]}
            ticks={yTicks}
            axisLine={false}
            tickLine={false}
            tick={{ fill: '#64748b', fontSize: 11 }}
            tickFormatter={v => formatAxisValue(Number(v), isRealMoneyMode)}
            width={48}
          />
          <Tooltip
            content={<ProfitTooltip isRealMoneyMode={isRealMoneyMode} mode={mode} />}
            cursor={{ stroke: 'rgba(255,255,255,0.12)', strokeWidth: 1, strokeDasharray: '3 3' }}
          />
          <ReferenceLine
            y={0}
            stroke="rgba(148,163,184,0.4)"
            strokeWidth={1}
            strokeDasharray="4 4"
            label={{
              value: '0',
              position: 'insideTopRight',
              fill: 'rgba(148,163,184,0.4)',
              fontSize: 10,
            }}
          />
          <Area
            type={mode === 'bet' ? 'linear' : 'monotone'}
            dataKey="units"
            baseValue={0}
            stroke={`url(#${strokeGradId})`}
            strokeWidth={2}
            fillOpacity={1}
            fill={`url(#${fillGradId})`}
            activeDot={{ r: 4, strokeWidth: 0, fill: '#f8fafc' }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
