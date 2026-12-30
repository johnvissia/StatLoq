'use client';

import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { ArrowLeft, Loader2, Search, Star } from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { useUser, useFirestore, useDoc, useMemoFirebase } from '@/firebase';
import type { UserProfile } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  TeamDetailModal,
  type DirectorySport,
  type TeamDirectoryEntry,
} from '@/components/teams/TeamDetailModal';

const LEAGUES: Array<{
  sport: DirectorySport;
  label: string;
  fullName: string;
  sub?: string;
  logo: string;
  lightLogoBg?: boolean;
}> = [
  {
    sport: 'NFL',
    label: 'NFL',
    fullName: 'Football',
    logo: 'https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png',
  },
  {
    sport: 'NBA',
    label: 'NBA',
    fullName: 'Basketball',
    logo: 'https://a.espncdn.com/i/teamlogos/leagues/500/nba.png',
  },
  {
    sport: 'NCAAM',
    label: 'NCAAM',
    fullName: 'College Hoops',
    sub: 'Power 4',
    logo: 'https://a.espncdn.com/i/espn/misc_logos/500/ncaa.png',
  },
  {
    sport: 'MLB',
    label: 'MLB',
    fullName: 'Baseball',
    logo: 'https://a.espncdn.com/i/teamlogos/leagues/500/mlb.png',
  },
  {
    sport: 'NHL',
    label: 'NHL',
    fullName: 'Hockey',
    logo: 'https://a.espncdn.com/i/teamlogos/leagues/500/nhl.png',
  },
  {
    sport: 'EPL',
    label: 'EPL',
    fullName: 'Premier League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/23.png',
    lightLogoBg: true,
  },
  {
    sport: 'UCL',
    label: 'UCL',
    fullName: 'Champions League',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2.png',
    lightLogoBg: true,
  },
  {
    sport: 'LALIGA',
    label: 'La Liga',
    fullName: 'Spanish La Liga',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/15.png',
    lightLogoBg: true,
  },
  {
    sport: 'BUNDESLIGA',
    label: 'Bundesliga',
    fullName: 'German Bundesliga',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/10.png',
    lightLogoBg: true,
  },
  {
    sport: 'SERIE A',
    label: 'Serie A',
    fullName: 'Italian Serie A',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/12.png',
    lightLogoBg: true,
  },
  {
    sport: 'LIGUE 1',
    label: 'Ligue 1',
    fullName: 'French Ligue 1',
    logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/9.png',
    lightLogoBg: true,
  },
];

function LeagueLogoBadge({
  logo,
  label,
  lightBg,
  size = 'lg',
}: {
  logo: string;
  label: string;
  lightBg?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  const box =
    size === 'sm'
      ? 'h-6 w-6 p-0.5 rounded-md'
      : size === 'md'
        ? 'h-8 w-8 p-1 rounded-lg'
        : 'h-12 w-12 p-1.5 rounded-xl';
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center shrink-0',
        box,
        lightBg ? 'bg-white/95' : 'bg-white/[0.06]'
      )}
    >
      <img src={logo} alt={label} className="h-full w-full object-contain" />
    </span>
  );
}

export default function TeamsPage() {
  const { user } = useUser();
  const firestore = useFirestore();

  const userProfileRef = useMemoFirebase(
    () => (user && firestore ? doc(firestore, 'users', user.uid) : null),
    [user, firestore]
  );
  const { data: userProfile } = useDoc<UserProfile>(userProfileRef);

  const [localFavorites, setLocalFavorites] = useState<string[] | null>(null);
  const favoriteTeams = localFavorites ?? userProfile?.favoriteTeams ?? [];

  const [selectedLeague, setSelectedLeague] = useState<DirectorySport | null>(null);
  const [cacheBySport, setCacheBySport] = useState<Partial<Record<DirectorySport, TeamDirectoryEntry[]>>>({});
  const [loadingSport, setLoadingSport] = useState<DirectorySport | null>(null);
  const [errorSport, setErrorSport] = useState<string | null>(null);
  const inFlightRef = useRef<string | null>(null);

  const [search, setSearch] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState<TeamDirectoryEntry | null>(null);

  useEffect(() => {
    if (!selectedLeague) return;
    const cachedList = cacheBySport[selectedLeague];
    if (cachedList && cachedList.length > 0 && cachedList.some(t => Boolean(t.color))) return;
    if (inFlightRef.current === selectedLeague) return;

    let active = true;
    inFlightRef.current = selectedLeague;
    setLoadingSport(selectedLeague);
    setErrorSport(null);

    fetch(`/api/teams-directory?sport=${selectedLeague}&v=2`, { cache: 'no-store' })
      .then(async r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(d => {
        if (!active) return;
        if (d?.success && Array.isArray(d.teams)) {
          setCacheBySport(prev => ({ ...prev, [selectedLeague]: d.teams }));
        } else {
          setErrorSport(d?.error || `Could not load ${selectedLeague} teams.`);
        }
      })
      .catch(() => {
        if (active) setErrorSport(`Could not load ${selectedLeague} teams.`);
      })
      .finally(() => {
        inFlightRef.current = null;
        if (active) setLoadingSport(null);
      });

    return () => {
      active = false;
      inFlightRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLeague]);

  const handleToggleFavorite = useCallback(
    async (teamName: string) => {
      const current = localFavorites ?? userProfile?.favoriteTeams ?? [];
      const updated = current.includes(teamName)
        ? current.filter(t => t !== teamName)
        : [...current, teamName];
      setLocalFavorites(updated);
      if (user && firestore) {
        try {
          await setDoc(doc(firestore, 'users', user.uid), { favoriteTeams: updated }, { merge: true });
        } catch (err) {
          console.warn('Failed to update favoriteTeams:', err);
          setLocalFavorites(current);
        }
      }
    },
    [localFavorites, userProfile?.favoriteTeams, user, firestore]
  );

  const activeLeagueMeta = LEAGUES.find(l => l.sport === selectedLeague) || null;
  const activeTeams = selectedLeague ? cacheBySport[selectedLeague] || [] : [];

  const groupedByDivision = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = activeTeams.filter(t => {
      if (favoritesOnly && !favoriteTeams.includes(t.name)) return false;
      if (q && !t.name.toLowerCase().includes(q) && !t.abbr.toLowerCase().includes(q)) return false;
      return true;
    });

    const groups = new Map<string, TeamDirectoryEntry[]>();
    for (const team of filtered) {
      const div = team.division || team.conference || selectedLeague || 'Teams';
      if (!groups.has(div)) groups.set(div, []);
      groups.get(div)!.push(team);
    }

    return Array.from(groups.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([division, list]) => ({
        division,
        teams: list.sort((a, b) => b.winPct - a.winPct || a.name.localeCompare(b.name)),
      }));
  }, [activeTeams, search, favoritesOnly, favoriteTeams, selectedLeague]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {selectedLeague && (
            <button
              type="button"
              onClick={() => {
                setSelectedLeague(null);
                setSearch('');
                setFavoritesOnly(false);
                setErrorSport(null);
              }}
              className="h-9 w-9 rounded-lg border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] inline-flex items-center justify-center text-slate-300 hover:text-white transition-colors shrink-0"
              aria-label="Back to leagues"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          {activeLeagueMeta && (
            <LeagueLogoBadge
              logo={activeLeagueMeta.logo}
              label={activeLeagueMeta.label}
              lightBg={activeLeagueMeta.lightLogoBg}
              size="md"
            />
          )}
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
              {activeLeagueMeta ? activeLeagueMeta.label : 'Teams'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5 truncate">
              {activeLeagueMeta
                ? 'Tap a team to view offense, defense & roster.'
                : 'Pick a league to browse divisions and team profiles.'}
            </p>
          </div>
        </div>

        {selectedLeague && (
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-52">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search teams..."
                className="h-9 w-full rounded-lg border border-white/10 bg-white/[0.03] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-white/25 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setFavoritesOnly(prev => !prev)}
              className={cn(
                'h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors shrink-0',
                favoritesOnly
                  ? 'border-amber-400/40 bg-amber-400/10 text-amber-300'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]'
              )}
            >
              <Star className={cn('h-3.5 w-3.5', favoritesOnly && 'fill-amber-400 text-amber-400')} />
              <span>Favorites</span>
            </button>
          </div>
        )}
      </div>

      {/* View 1: Big League Logo Pills */}
      {!selectedLeague && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          {LEAGUES.map(lg => (
            <button
              key={lg.sport}
              type="button"
              onClick={() => setSelectedLeague(lg.sport)}
              className="group flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-6 sm:py-7 text-center hover:border-white/25 hover:bg-white/[0.05] transition-all"
            >
              <LeagueLogoBadge
                logo={lg.logo}
                label={lg.label}
                lightBg={lg.lightLogoBg}
                size="lg"
              />
              <div>
                <div className="text-base font-bold text-white group-hover:text-white">
                  {lg.label}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {lg.sub || lg.fullName}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* View 2: Division-Organized Team Pills */}
      {selectedLeague && (
        loadingSport === selectedLeague ? (
          <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span>Loading {selectedLeague} teams...</span>
          </div>
        ) : errorSport ? (
          <div className="py-16 text-center text-sm text-rose-400">{errorSport}</div>
        ) : groupedByDivision.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500">
            {favoritesOnly
              ? `No favorited ${selectedLeague} teams yet.`
              : `No ${selectedLeague} teams match your search.`}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {groupedByDivision.map(group => (
              <section key={group.division} className="space-y-2.5 min-w-0">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-1">
                  {group.division}
                </h2>
                <div
                  className={cn(
                    'grid gap-2',
                    selectedLeague === 'NFL'
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : selectedLeague === 'NBA'
                        ? 'grid-cols-1 sm:grid-cols-3'
                        : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'
                  )}
                >
                  {group.teams.map(team => {
                    const isFav = favoriteTeams.includes(team.name);
                    return (
                      <div
                        key={team.id}
                        className="flex items-center justify-between gap-2 rounded-full border border-white/10 bg-white/[0.025] hover:border-white/25 hover:bg-white/[0.05] pl-2.5 pr-3 py-2 transition-all"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedTeam(team)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          {team.logo && (
                            <img
                              src={team.logo}
                              alt=""
                              className="h-7 w-7 object-contain shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-semibold text-white truncate leading-tight">
                              {team.shortName || team.name}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 tabular-nums leading-tight">
                              <span>{team.record}</span>
                              {selectedLeague === 'NFL' && team.clincher && team.clincher.toLowerCase() !== 'e' && (
                                <span className="rounded bg-emerald-500/15 border border-emerald-400/30 px-1 py-px text-[9px] font-sans font-semibold uppercase tracking-wide text-emerald-300">
                                  {team.clincher.toLowerCase() === 'x' ? 'Clinched' : 'Div'}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            handleToggleFavorite(team.name);
                          }}
                          aria-label={isFav ? `Remove ${team.name} from favorites` : `Favorite ${team.name}`}
                          className="p-1 text-slate-500 hover:text-amber-400 transition-colors shrink-0"
                        >
                          <Star
                            className={cn(
                              'h-4 w-4',
                              isFav && 'fill-amber-400 text-amber-400'
                            )}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )
      )}

      {/* Transparent Team-Colored Detail Modal (Offense left, Defense right, no Team Profile) */}
      <TeamDetailModal
        sport={selectedLeague || 'NFL'}
        team={selectedTeam}
        totalTeams={activeTeams.length}
        isFavorite={selectedTeam ? favoriteTeams.includes(selectedTeam.name) : false}
        onToggleFavorite={handleToggleFavorite}
        onClose={() => setSelectedTeam(null)}
      />
    </div>
  );
}
