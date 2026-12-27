'use client';

import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Loader2, Users } from 'lucide-react';
import { cn } from '@/lib/utils';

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

interface RosterResponse {
  team: {
    id: string;
    name: string;
    logo: string;
    record: string;
  };
  coach: string | null;
  players: RosterPlayer[];
}

interface TeamRosterModalProps {
  isOpen: boolean;
  onClose: () => void;
  sport: string;
  teamName: string | null;
  teamId?: string;
}

type SoccerPosGroup = 'ALL' | 'GK' | 'DEF' | 'MID' | 'FWD';

function getSoccerGroup(p: RosterPlayer): Exclude<SoccerPosGroup, 'ALL'> {
  const k = `${p.posAbbr} ${p.position}`.toLowerCase();
  if (/\bgk\b|^g\b|goalkeeper/.test(k)) return 'GK';
  if (/\bdef|^d\b|defender|back/.test(k)) return 'DEF';
  if (/\bmid|^m\b|midfielder/.test(k)) return 'MID';
  return 'FWD';
}

export function TeamRosterModal({
  isOpen,
  onClose,
  sport,
  teamName,
  teamId,
}: TeamRosterModalProps) {
  const [data, setData] = useState<RosterResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [posFilter, setPosFilter] = useState<SoccerPosGroup>('ALL');

  const isSoccer = ['EPL', 'UCL', 'MLS'].includes(sport.toUpperCase());
  const isBasketball = ['NBA', 'NCAAM', 'WNBA'].includes(sport.toUpperCase());

  useEffect(() => {
    if (!isOpen || (!teamName && !teamId)) return;
    let active = true;
    setLoading(true);
    setError(null);
    setPosFilter('ALL');

    const params = new URLSearchParams({ sport });
    if (teamId) params.set('teamId', teamId);
    if (teamName) params.set('teamName', teamName);

    fetch(`/api/team-roster?${params.toString()}`)
      .then(async res => {
        const json = await res.json();
        if (!active) return;
        if (!res.ok || !json?.success) {
          setError(json?.error || 'Could not load roster.');
          setData(null);
        } else {
          setData({
            team: json.team,
            coach: json.coach || null,
            players: Array.isArray(json.players) ? json.players : [],
          });
        }
      })
      .catch(() => {
        if (active) setError('Could not load roster.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, sport, teamName, teamId]);

  const filteredPlayers = useMemo(() => {
    const list = data?.players || [];
    if (!isSoccer || posFilter === 'ALL') return list;
    return list.filter(p => getSoccerGroup(p) === posFilter);
  }, [data, isSoccer, posFilter]);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        className={cn(
          'w-[95vw] max-h-[85vh] flex flex-col p-0 gap-0 bg-[#0d111a] border border-white/10 text-slate-100 overflow-hidden',
          isBasketball ? 'max-w-2xl' : 'max-w-xl'
        )}
      >
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4 pr-12">
          {data?.team?.logo ? (
            <img src={data.team.logo} alt="" className="h-8 w-8 object-contain shrink-0" />
          ) : (
            <Users className="h-5 w-5 text-slate-400 shrink-0" />
          )}
          <div className="min-w-0">
            <DialogTitle className="text-base font-bold text-white truncate">
              {data?.team?.name || teamName || 'Team Roster'}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400 mt-0.5 truncate">
              {sport}
              {data?.team?.record ? ` · ${data.team.record}` : ''}
            </DialogDescription>
          </div>
        </div>

        {isSoccer && data && data.players.length > 0 && (
          <div className="flex items-center gap-1 border-b border-white/10 bg-[#0b0e17] px-5 py-2">
            {(['ALL', 'GK', 'DEF', 'MID', 'FWD'] as const).map(tab => (
              <button
                key={tab}
                type="button"
                onClick={() => setPosFilter(tab)}
                className={cn(
                  'px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors',
                  posFilter === tab
                    ? 'bg-white/[0.12] text-white'
                    : 'text-slate-400 hover:text-white'
                )}
              >
                {tab === 'ALL' ? 'All' : tab}
              </button>
            ))}
          </div>
        )}

        <div className="overflow-y-auto overflow-x-auto flex-1">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Loading roster…</span>
            </div>
          ) : error ? (
            <div className="py-16 px-6 text-center text-sm text-rose-400">{error}</div>
          ) : filteredPlayers.length === 0 ? (
            <div className="py-16 px-6 text-center text-sm text-slate-500">
              No players found.
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-10 bg-[#0b0e17] border-b border-white/10 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2 pl-5 pr-2 text-left w-10">#</th>
                  <th className="py-2 px-2 text-left">Player</th>
                  <th className={cn('py-2 px-2', isBasketball ? 'text-left w-14' : 'pr-5 text-right w-16')}>Pos</th>
                  {isBasketball && (
                    <>
                      <th className="py-2 px-2 text-right w-14">PPG</th>
                      <th className="py-2 px-2 text-right w-14">APG</th>
                      <th className="py-2 px-2 text-right w-14">RPG</th>
                      <th className="py-2 pl-2 pr-5 text-right w-14">3PM</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredPlayers.map(player => (
                  <tr key={player.id || player.name} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-2.5 pl-5 pr-2 font-mono tabular-nums text-slate-400">
                      {player.jersey || '—'}
                    </td>
                    <td className="py-2.5 px-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium text-slate-100 truncate">{player.name}</span>
                        {player.injury && (
                          <span className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-400">
                            {player.injury}
                          </span>
                        )}
                      </div>
                      {player.country && (
                        <div className="text-[10px] text-slate-500">{player.country}</div>
                      )}
                    </td>
                    <td className={cn('py-2.5 px-2 text-slate-400', !isBasketball && 'pr-5 text-right')}>
                      {player.posAbbr || player.position || '—'}
                    </td>
                    {isBasketball && (
                      <>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums text-white">
                          {typeof player.ppg === 'number' ? player.ppg.toFixed(1) : '—'}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-300">
                          {typeof player.apg === 'number' ? player.apg.toFixed(1) : '—'}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-300">
                          {typeof player.rpg === 'number' ? player.rpg.toFixed(1) : '—'}
                        </td>
                        <td className="py-2.5 pl-2 pr-5 text-right font-mono tabular-nums text-slate-300">
                          {typeof player.threesPg === 'number' ? player.threesPg.toFixed(1) : '—'}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
