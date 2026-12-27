'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Loader2, Trophy } from 'lucide-react';
import { cn } from '@/lib/utils';

interface EplStandingRow {
  rank: number;
  teamId: string;
  name: string;
  shortName: string;
  logo: string;
  mp: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  gd: string;
  pts: number;
}

interface EplTableModalProps {
  isOpen: boolean;
  onClose: () => void;
  highlightTeams?: string[];
  onSelectTeam?: (team: { name: string; teamId?: string }) => void;
}

function normTeam(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function EplStandingsInline({
  isOpen,
  highlightTeams = [],
  onSelectTeam,
}: {
  isOpen: boolean;
  highlightTeams?: string[];
  onSelectTeam?: (team: { name: string; teamId?: string }) => void;
}) {
  const [rows, setRows] = useState<EplStandingRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoading(true);
    setError(null);

    fetch('/api/epl-standings')
      .then(async res => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data?.success) {
          setError(data?.error || 'Could not load Premier League table.');
          setRows([]);
        } else {
          setRows(Array.isArray(data.rows) ? data.rows : []);
        }
      })
      .catch(() => {
        if (active) setError('Could not load Premier League table.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen]);

  const highlightNorms = highlightTeams.map(normTeam).filter(Boolean);
  const isHighlighted = (row: EplStandingRow) => {
    const rName = normTeam(row.name);
    const rShort = normTeam(row.shortName);
    return highlightNorms.some(h => h && (rName.includes(h) || h.includes(rName) || rShort === h || h.includes(rShort)));
  };

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] overflow-hidden">
      <div className="overflow-x-auto max-h-96 overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading table…</span>
          </div>
        ) : error ? (
          <div className="py-10 px-6 text-center text-sm text-rose-400">{error}</div>
        ) : (
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 bg-[#0b0e17] border-b border-white/10 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2.5 pl-4 pr-2 text-left w-10">#</th>
                <th className="py-2.5 px-2 text-left">Team</th>
                <th className="py-2.5 px-2 text-center w-9">MP</th>
                <th className="py-2.5 px-2 text-center w-8">W</th>
                <th className="py-2.5 px-2 text-center w-8">D</th>
                <th className="py-2.5 px-2 text-center w-8">L</th>
                <th className="py-2.5 px-2 text-center w-11 hidden sm:table-cell">GD</th>
                <th className="py-2.5 pl-2 pr-4 text-right w-12">PTS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {rows.map(row => {
                const highlighted = isHighlighted(row);
                const zoneClass =
                  row.rank <= 4
                    ? 'border-l-2 border-l-emerald-500/80'
                    : row.rank === 5
                      ? 'border-l-2 border-l-amber-500/70'
                      : row.rank >= 18
                        ? 'border-l-2 border-l-rose-500/80'
                        : 'border-l-2 border-l-transparent';

                return (
                  <tr
                    key={row.teamId || row.name}
                    className={cn(
                      zoneClass,
                      'transition-colors',
                      highlighted
                        ? 'bg-emerald-500/[0.10] text-white'
                        : 'hover:bg-white/[0.03] text-slate-200'
                    )}
                  >
                    <td className="py-2.5 pl-3.5 pr-2 font-mono tabular-nums text-slate-400">
                      {row.rank}
                    </td>
                    <td className="py-2.5 px-2">
                      <button
                        type="button"
                        onClick={() => onSelectTeam?.({ name: row.name, teamId: row.teamId })}
                        className="flex items-center gap-2 text-left hover:underline decoration-white/30 underline-offset-2 cursor-pointer"
                        title={`View ${row.name} roster`}
                      >
                        {row.logo && (
                          <img
                            src={row.logo}
                            alt=""
                            className="h-4 w-4 object-contain shrink-0"
                          />
                        )}
                        <span className={cn('truncate', highlighted ? 'font-bold text-white' : 'font-medium')}>
                          {row.shortName || row.name}
                        </span>
                      </button>
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums text-slate-400">
                      {row.mp}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums text-slate-300">
                      {row.w}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums text-slate-400">
                      {row.d}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums text-slate-400">
                      {row.l}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums text-slate-300 hidden sm:table-cell">
                      {row.gd}
                    </td>
                    <td className="py-2.5 pl-2 pr-4 text-right font-mono font-bold tabular-nums text-white">
                      {row.pts}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-4 border-t border-white/10 bg-[#0b0e17] px-4 py-2 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-emerald-500/80" />
          Champions League (1–4)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-amber-500/70" />
          Europa League (5)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-rose-500/80" />
          Relegation (18–20)
        </span>
      </div>
    </div>
  );
}

export function EplTableModal({
  isOpen,
  onClose,
  highlightTeams = [],
  onSelectTeam,
}: EplTableModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="w-[95vw] max-w-2xl max-h-[85vh] flex flex-col p-0 gap-0 bg-[#0d111a] border border-white/10 text-slate-100 overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4 pr-12">
          <div className="flex items-center gap-2.5">
            <Trophy className="h-4 w-4 text-emerald-400" />
            <div>
              <DialogTitle className="text-base font-bold text-white leading-tight">
                Premier League Table
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-400 mt-0.5">
                Live standings from ESPN · Click any team for roster
              </DialogDescription>
            </div>
          </div>
        </div>
        <div className="overflow-y-auto flex-1 p-2">
          <EplStandingsInline
            isOpen={isOpen}
            highlightTeams={highlightTeams}
            onSelectTeam={onSelectTeam}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
