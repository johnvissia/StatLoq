'use client';

import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { useUser, useFirestore } from '@/firebase';
import { useAppMode } from '@/context/AppModeContext';
import { isRealMoneyBet } from '@/lib/bet-utils';
import { Skeleton } from '@/components/ui/skeleton';
import type { UserBet, SportName } from '@/lib/types';
import { PerformanceChart, type PerformanceChartPoint } from '@/components/dashboard/PerformanceChart';
import { americanToDecimal } from '@/context/OddsFormatContext';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import Image from 'next/image';

type BreakdownStats = {
  wins: number;
  losses: number;
  pushes: number;
  pending: number;
  betCount: number;
  totalWagered: number;
  netProfit: number;
};

const LEAGUE_LOGOS: Record<string, string> = {
  NBA: 'https://a.espncdn.com/i/teamlogos/leagues/500/nba.png',
  NFL: 'https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png',
  NHL: 'https://a.espncdn.com/i/teamlogos/leagues/500/nhl.png',
  MLB: 'https://a.espncdn.com/i/teamlogos/leagues/500/mlb.png',
  NCAAM: 'https://a.espncdn.com/redesign/assets/img/icons/NCAASports_MensBasketball.png',
  EPL: 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/23.png',
  UCL: 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2.png',
  LALIGA: 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/15.png',
  BUNDESLIGA: 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/10.png',
  'SERIE A': 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/12.png',
  'LIGUE 1': 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/9.png',
};

function formatAmount(val: number, isRealMoneyMode: boolean, showPlus = false, withUnit = false): string {
  const abs = Math.abs(val).toFixed(2);
  if (isRealMoneyMode) {
    if (val < 0) return `-$${abs}`;
    if (val > 0 && showPlus) return `+$${abs}`;
    return `$${abs}`;
  }
  const suffix = withUnit ? ' Coins' : '';
  if (val < 0) return `-${abs}${suffix}`;
  if (val > 0 && showPlus) return `+${abs}${suffix}`;
  return `${abs}${suffix}`;
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

type StatsRange = '30d' | '90d' | 'recent';
type ChartViewMode = 'date' | 'bet';
type TeamSortMode = 'most' | 'best' | 'worst';
type EdgeTab = 'teams' | 'betType' | 'odds';

interface TeamEdgeStats {
  team: string;
  bets: number;
  wins: number;
  losses: number;
  netProfit: number;
}

interface BucketStats {
  bets: number;
  wins: number;
  losses: number;
  wagered: number;
  netProfit: number;
}

function getBetNetProfit(bet: UserBet): number {
  if (bet.status === 'won') return bet.potentialWinnings - bet.stake;
  if (bet.status === 'lost') return -bet.stake;
  return 0;
}

function matchPickedTeam(pick: string, matchup?: string): string | null {
  if (!matchup) return null;
  const parts = matchup.split(/\s+@\s+|\s+vs\.?\s+|\s+at\s+/i).map(p => p.trim()).filter(Boolean);
  if (parts.length !== 2) return null;
  const pickLower = (pick || '').toLowerCase();
  const [away, home] = parts;
  const awayLower = away.toLowerCase();
  const homeLower = home.toLowerCase();
  const awayLast = awayLower.split(/\s+/).pop() || '';
  const homeLast = homeLower.split(/\s+/).pop() || '';

  const hitAway = pickLower.includes(awayLower) || (awayLast.length >= 4 && pickLower.includes(awayLast));
  const hitHome = pickLower.includes(homeLower) || (homeLast.length >= 4 && pickLower.includes(homeLast));
  if (hitAway && !hitHome) return away;
  if (hitHome && !hitAway) return home;
  return null;
}

function formatShortProfit(val: number, isRealMoneyMode: boolean): string {
  const abs = Math.abs(val).toFixed(2);
  if (isRealMoneyMode) {
    if (val < 0) return `-$${abs}`;
    if (val > 0) return `+$${abs}`;
    return `$0.00`;
  }
  if (val < 0) return `-${abs} Coins`;
  if (val > 0) return `+${abs} Coins`;
  return `0.00 Coins`;
}

function formatPlainAmount(val: number, isRealMoneyMode: boolean): string {
  const abs = Math.abs(val).toFixed(2);
  if (isRealMoneyMode) return `$${abs}`;
  return `${abs} Coins`;
}

function createEmptyBucket(): BucketStats {
  return { bets: 0, wins: 0, losses: 0, wagered: 0, netProfit: 0 };
}

function addBetToBucket(bucket: BucketStats, bet: UserBet) {
  bucket.bets++;
  if (bet.status === 'won') {
    bucket.wins++;
    bucket.wagered += bet.stake;
    bucket.netProfit += bet.potentialWinnings - bet.stake;
  } else if (bet.status === 'lost') {
    bucket.losses++;
    bucket.wagered += bet.stake;
    bucket.netProfit -= bet.stake;
  }
}

const STATS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const STATS_RANGE_CONFIG: Record<StatsRange, { label: string; subtitle: string; days: number | null; maxDocs: number }> = {
  '30d': { label: '30D', subtitle: 'Last 30 days', days: 30, maxDocs: 250 },
  '90d': { label: '90D', subtitle: 'Last 90 days', days: 90, maxDocs: 500 },
  recent: { label: 'Max', subtitle: 'Last 500 bets', days: null, maxDocs: 500 },
};

function readStatsCache(key: string): UserBet[] | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { fetchedAt: number; bets: UserBet[] };
    if (!parsed || !Array.isArray(parsed.bets)) return null;
    if (Date.now() - parsed.fetchedAt > STATS_CACHE_TTL_MS) return null;
    return parsed.bets;
  } catch {
    return null;
  }
}

function writeStatsCache(key: string, bets: UserBet[]): void {
  try {
    sessionStorage.setItem(key, JSON.stringify({ fetchedAt: Date.now(), bets }));
  } catch {
    // Ignore storage quota errors
  }
}

export default function StatsPage() {
  const { user, isUserLoading } = useUser();
  const { isRealMoneyMode } = useAppMode();
  const firestore = useFirestore();
  const [selectedSport, setSelectedSport] = useState<string>('ALL');
  const [range, setRange] = useState<StatsRange>('30d');
  const [bets, setBets] = useState<UserBet[] | null>(null);
  const [isLoadingBets, setIsLoadingBets] = useState(true);
  const [chartModeOverride, setChartModeOverride] = useState<ChartViewMode | null>(null);
  const [teamSortMode, setTeamSortMode] = useState<TeamSortMode>('most');
  const [edgeTab, setEdgeTab] = useState<EdgeTab>('teams');
  const [dismissedInsightKey, setDismissedInsightKey] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !firestore) {
      setBets(null);
      setIsLoadingBets(false);
      return;
    }

    let cancelled = false;
    const cacheKey = `statloq:stats:${user.uid}:${range}`;
    const cached = readStatsCache(cacheKey);
    if (cached) {
      setBets(cached);
      setIsLoadingBets(false);
      return;
    }

    const cfg = STATS_RANGE_CONFIG[range];
    setIsLoadingBets(true);

    const betsRef = collection(firestore, 'users', user.uid, 'bets');
    const q = cfg.days !== null
      ? query(
          betsRef,
          where('placedAt', '>=', new Date(Date.now() - cfg.days * 24 * 60 * 60 * 1000).toISOString()),
          orderBy('placedAt', 'desc'),
          limit(cfg.maxDocs)
        )
      : query(betsRef, orderBy('placedAt', 'desc'), limit(cfg.maxDocs));

    getDocs(q)
      .then(snap => {
        if (cancelled) return;
        const rows = snap.docs.map(d => ({ ...(d.data() as UserBet), id: d.id }));
        writeStatsCache(cacheKey, rows);
        setBets(rows);
      })
      .catch(err => {
        console.error('[StatsPage] Failed to load bets:', err);
        if (!cancelled) setBets([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingBets(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, firestore, range]);

  // Strictly isolate bets to the active mode (Live real-money vs Simulation)
  const modeBets = useMemo(() => {
    if (!bets) return [];
    return bets.filter(bet => isRealMoneyBet(bet) === isRealMoneyMode);
  }, [bets, isRealMoneyMode]);

  // Dynamically build sport filter tabs strictly from the active mode's bets
  const availableSports = useMemo(() => {
    if (modeBets.length === 0) return [];
    const counts = new Map<string, number>();
    for (const bet of modeBets) {
      if (bet.betType === 'parlay' && Array.isArray(bet.legs) && bet.legs.length > 0) {
        const seen = new Set<string>();
        for (const leg of bet.legs) {
          const sp = leg.sport?.trim().toUpperCase();
          if (sp && !seen.has(sp)) {
            seen.add(sp);
            counts.set(sp, (counts.get(sp) || 0) + 1);
          }
        }
      } else {
        const sp = bet.sport?.trim().toUpperCase();
        if (sp) counts.set(sp, (counts.get(sp) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([sp]) => sp);
  }, [modeBets]);

  const activeSportFilter =
    selectedSport === 'ALL' || availableSports.includes(selectedSport) ? selectedSport : 'ALL';

  const displayBets = useMemo(() => {
    if (activeSportFilter === 'ALL') return modeBets;
    return modeBets.filter(b => {
      if (b.betType === 'parlay') {
        return b.legs?.some(l => l.sport?.toUpperCase() === activeSportFilter);
      }
      return b.sport?.toUpperCase() === activeSportFilter;
    });
  }, [modeBets, activeSportFilter]);

  const loading = isUserLoading || isLoadingBets;

  const stats = useMemo(() => {
    const initialBreakdownStats = (): BreakdownStats => ({
      wins: 0,
      losses: 0,
      pushes: 0,
      pending: 0,
      betCount: 0,
      totalWagered: 0,
      netProfit: 0,
    });

    const overall = {
      wins: 0,
      losses: 0,
      pushes: 0,
      pending: 0,
      totalBets: 0,
      totalWagered: 0,
      netProfit: 0,
      activeStake: 0,
    };
    const breakdown: Record<string, BreakdownStats> = {};

    if (!displayBets || displayBets.length === 0) {
      return { overall, breakdown, winPercentage: 0, roiPercentage: 0, settledCount: 0 };
    }

    overall.totalBets = displayBets.length;

    for (const bet of displayBets) {
      if (bet.status !== 'pending' && bet.status !== 'push') {
        overall.totalWagered += bet.stake;
      }

      if (bet.status === 'won') {
        overall.wins++;
        overall.netProfit += bet.potentialWinnings - bet.stake;
      } else if (bet.status === 'lost') {
        overall.losses++;
        overall.netProfit -= bet.stake;
      } else if (bet.status === 'push') {
        overall.pushes++;
      } else {
        overall.pending++;
        overall.activeStake += bet.stake;
      }

      if (bet.betType === 'parlay') {
        const involvedSports = new Set<SportName>();
        if (bet.legs) {
          bet.legs.forEach(leg => {
            if (leg.sport) involvedSports.add(leg.sport);
          });
        }

        if (involvedSports.size > 0) {
          const profit =
            bet.status === 'won'
              ? bet.potentialWinnings - bet.stake
              : bet.status === 'lost'
                ? -bet.stake
                : 0;
          const profitPerSport = profit / involvedSports.size;
          const wagerPerSport = bet.stake / involvedSports.size;

          involvedSports.forEach(sport => {
            if (!breakdown[sport]) {
              breakdown[sport] = initialBreakdownStats();
            }
            const sportStats = breakdown[sport]!;
            sportStats.betCount++;

            if (bet.status !== 'pending' && bet.status !== 'push') {
              sportStats.totalWagered += wagerPerSport;
            }
            sportStats.netProfit += profitPerSport;

            switch (bet.status) {
              case 'won':
                sportStats.wins++;
                break;
              case 'lost':
                sportStats.losses++;
                break;
              case 'push':
                sportStats.pushes++;
                break;
              case 'pending':
                sportStats.pending++;
                break;
            }
          });
        }
      } else {
        const sport = bet.sport;
        if (!breakdown[sport]) {
          breakdown[sport] = initialBreakdownStats();
        }
        const sportStats = breakdown[sport]!;

        sportStats.betCount++;
        if (bet.status !== 'pending' && bet.status !== 'push') {
          sportStats.totalWagered += bet.stake;
        }

        switch (bet.status) {
          case 'won':
            sportStats.wins++;
            sportStats.netProfit += bet.potentialWinnings - bet.stake;
            break;
          case 'lost':
            sportStats.losses++;
            sportStats.netProfit -= bet.stake;
            break;
          case 'push':
            sportStats.pushes++;
            break;
          case 'pending':
            sportStats.pending++;
            break;
        }
      }
    }

    const settledCount = overall.wins + overall.losses;
    const winPercentage = settledCount > 0 ? (overall.wins / settledCount) * 100 : 0;
    const roiPercentage = overall.totalWagered > 0 ? (overall.netProfit / overall.totalWagered) * 100 : 0;

    return { overall, breakdown, winPercentage, roiPercentage, settledCount };
  }, [displayBets]);

  const { chartByDate, chartByBet, uniqueSettledDays } = useMemo(() => {
    const settledBets = displayBets
      .filter(bet => bet.status === 'won' || bet.status === 'lost')
      .sort((a, b) => new Date(a.placedAt).getTime() - new Date(b.placedAt).getTime());

    const dailyMap = new Map<string, number>();
    let cumulativeBet = 0;
    const byBet: PerformanceChartPoint[] = [];

    settledBets.forEach((bet, idx) => {
      const date = new Date(bet.placedAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
      const profit = getBetNetProfit(bet);
      dailyMap.set(date, (dailyMap.get(date) || 0) + profit);
      cumulativeBet += profit;
      byBet.push({
        date,
        betLabel: `#${idx + 1}`,
        units: Number(cumulativeBet.toFixed(2)),
        betProfit: Number(profit.toFixed(2)),
        betResult: bet.status === 'won' ? 'won' : 'lost',
        matchup: bet.pick || bet.matchup,
      });
    });

    let cumulativeDay = 0;
    const byDate: PerformanceChartPoint[] = Array.from(dailyMap.entries()).map(([date, dailyProfit]) => {
      cumulativeDay += dailyProfit;
      return { date, units: Number(cumulativeDay.toFixed(2)) };
    });

    return {
      chartByDate: byDate,
      chartByBet: byBet,
      uniqueSettledDays: dailyMap.size,
    };
  }, [displayBets]);

  // Reset chart toggle override when sport filter or range changes so small samples auto-default cleanly
  useEffect(() => {
    setChartModeOverride(null);
  }, [activeSportFilter, range]);

  const effectiveChartMode: ChartViewMode =
    chartModeOverride ?? (uniqueSettledDays > 0 && uniqueSettledDays <= 2 ? 'bet' : 'date');

  const activeChartData = effectiveChartMode === 'bet' ? chartByBet : chartByDate;

  const sortedBreakdown = useMemo(() => {
    return Object.entries(stats.breakdown).sort(([, a], [, b]) => {
      if (!a || !b) return 0;
      if (b.betCount !== a.betCount) return b.betCount - a.betCount;
      return b.netProfit - a.netProfit;
    });
  }, [stats.breakdown]);

  // Filter-aware "Edges & Leaks" analytics (0 extra Firestore reads)
  const edges = useMemo(() => {
    const teamMap = new Map<string, TeamEdgeStats>();
    const playersMap: Record<string, number> = {};
    const betTypesMap: Record<string, number> = {};

    const singles = createEmptyBucket();
    const parlays = createEmptyBucket();
    const favorites = createEmptyBucket();
    const tossUps = createEmptyBucket();
    const underdogs = createEmptyBucket();

    const agreedModel = createEmptyBucket();
    const fadedModel = createEmptyBucket();
    let hasModelTrackedBets = false;

    let winStakeSum = 0;
    let winCount = 0;
    let lossStakeSum = 0;
    let lossCount = 0;
    let biggestWin: number | null = null;
    let biggestLoss: number | null = null;

    const getOrCreateTeam = (rawName: string): TeamEdgeStats => {
      const name = rawName.trim();
      let entry = teamMap.get(name);
      if (!entry) {
        entry = { team: name, bets: 0, wins: 0, losses: 0, netProfit: 0 };
        teamMap.set(name, entry);
      }
      return entry;
    };

    const recordTeamResult = (teamName: string, status: UserBet['status'], profit: number) => {
      const entry = getOrCreateTeam(teamName);
      entry.bets++;
      if (status === 'won') {
        entry.wins++;
        entry.netProfit += profit;
      } else if (status === 'lost') {
        entry.losses++;
        entry.netProfit += profit;
      }
    };

    for (const bet of displayBets) {
      betTypesMap[bet.betType] = (betTypesMap[bet.betType] || 0) + 1;

      const profit = getBetNetProfit(bet);

      // Singles vs Parlays
      if (bet.betType === 'parlay') {
        addBetToBucket(parlays, bet);
      } else {
        addBetToBucket(singles, bet);
      }

      // Odds buckets (Favorites < 1.80x, Toss-Ups 1.80x–2.15x, Underdogs > 2.15x)
      const dec = americanToDecimal(bet.odds);
      if (Number.isFinite(dec) && dec > 1.001) {
        if (dec < 1.8) addBetToBucket(favorites, bet);
        else if (dec <= 2.15) addBetToBucket(tossUps, bet);
        else addBetToBucket(underdogs, bet);
      }

      // Model alignment (reads `followedModel?: boolean` if present on bet doc)
      if (typeof bet.followedModel === 'boolean' && (bet.status === 'won' || bet.status === 'lost')) {
        hasModelTrackedBets = true;
        if (bet.followedModel) addBetToBucket(agreedModel, bet);
        else addBetToBucket(fadedModel, bet);
      }

      // Stake discipline
      if (bet.status === 'won') {
        winStakeSum += bet.stake;
        winCount++;
        biggestWin = biggestWin === null ? profit : Math.max(biggestWin, profit);
      } else if (bet.status === 'lost') {
        lossStakeSum += bet.stake;
        lossCount++;
        biggestLoss = biggestLoss === null ? profit : Math.min(biggestLoss, profit);
      }

      // Team attribution (strictly settled bets/legs so teams never show `0-0 • —`)
      if (bet.betType === 'parlay' && Array.isArray(bet.legs) && bet.legs.length > 0) {
        const seenLegTeams = new Set<string>();
        for (const leg of bet.legs) {
          if (leg.playerName) playersMap[leg.playerName] = (playersMap[leg.playerName] || 0) + 1;
          const legStatus = leg.legStatus || leg.status;
          if (legStatus !== 'won' && legStatus !== 'lost') continue;
          const picked = matchPickedTeam(leg.pick, leg.matchup);
          if (picked && !seenLegTeams.has(picked)) {
            seenLegTeams.add(picked);
            const legEntry = getOrCreateTeam(picked);
            legEntry.bets++;
            if (legStatus === 'won') legEntry.wins++;
            else if (legStatus === 'lost') legEntry.losses++;
          }
        }
      } else {
        if (bet.playerName) playersMap[bet.playerName] = (playersMap[bet.playerName] || 0) + 1;
        if (bet.status === 'won' || bet.status === 'lost') {
          const picked = matchPickedTeam(bet.pick, bet.matchup);
          if (picked) {
            recordTeamResult(picked, bet.status, profit);
          }
        }
      }
    }

    const settledTeams = Array.from(teamMap.values()).filter(t => t.wins + t.losses > 0);
    const teamsMost = [...settledTeams]
      .sort((a, b) => b.bets - a.bets || b.netProfit - a.netProfit)
      .slice(0, 5);
    const teamsBest = [...settledTeams]
      .sort((a, b) => b.netProfit - a.netProfit || b.wins - a.wins)
      .slice(0, 5);
    const teamsWorst = [...settledTeams]
      .sort((a, b) => a.netProfit - b.netProfit || b.losses - a.losses)
      .slice(0, 5);

    const betTypes = Object.entries(betTypesMap)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5);

    const avgStakeWins = winCount > 0 ? winStakeSum / winCount : null;
    const avgStakeLosses = lossCount > 0 ? lossStakeSum / lossCount : null;

    return {
      teamsMost,
      teamsBest,
      teamsWorst,
      betTypes,
      singles,
      parlays,
      oddsBuckets: [
        { key: 'fav', label: 'Favorites', sub: '< 1.80x', data: favorites },
        { key: 'toss', label: 'Toss-Ups', sub: '1.80x – 2.15x', data: tossUps },
        { key: 'dog', label: 'Underdogs', sub: '> 2.15x', data: underdogs },
      ],
      stakeDiscipline: {
        avgStakeWins,
        avgStakeLosses,
        winCount,
        lossCount,
        biggestWin,
        biggestLoss,
      },
      modelComparison: {
        hasModelTrackedBets,
        agreed: agreedModel,
        faded: fadedModel,
      },
    };
  }, [displayBets]);

  const activeTeamsList =
    teamSortMode === 'best'
      ? edges.teamsBest
      : teamSortMode === 'worst'
        ? edges.teamsWorst
        : edges.teamsMost;

  // Priority-ordered plain-English "Quick Insight" banner
  const quickInsight = useMemo(() => {
    const { avgStakeWins, avgStakeLosses, winCount, lossCount } = edges.stakeDiscipline;
    if (
      winCount > 0 &&
      lossCount > 0 &&
      avgStakeWins !== null &&
      avgStakeLosses !== null &&
      avgStakeLosses > avgStakeWins * 1.15
    ) {
      const text = `You're winning ${stats.winPercentage.toFixed(1)}% of your bets, but your average stake on losses (${formatPlainAmount(avgStakeLosses, isRealMoneyMode)}) is higher than on wins (${formatPlainAmount(avgStakeWins, isRealMoneyMode)}).`;
      return { key: `stake:${activeSportFilter}:${range}`, tone: 'leak' as const, label: 'Sizing Leak', text };
    }

    const singlesSettled = edges.singles.wins + edges.singles.losses;
    const parlaysSettled = edges.parlays.wins + edges.parlays.losses;
    if (singlesSettled > 0 && parlaysSettled > 0 && edges.singles.netProfit > 0 && edges.parlays.netProfit < 0) {
      const text = `Your singles are ${formatShortProfit(edges.singles.netProfit, isRealMoneyMode)}, while parlays are ${formatShortProfit(edges.parlays.netProfit, isRealMoneyMode)}.`;
      return { key: `parlay:${activeSportFilter}:${range}`, tone: 'drag' as const, label: 'Parlay Drag', text };
    }

    if (activeSportFilter === 'ALL') {
      const bestSport = Object.entries(stats.breakdown)
        .filter(([, s]) => s && s.wins + s.losses > 0 && s.totalWagered > 0)
        .map(([sport, s]) => ({
          sport,
          wins: s.wins,
          losses: s.losses,
          roi: (s.netProfit / s.totalWagered) * 100,
          netProfit: s.netProfit,
        }))
        .sort((a, b) => b.roi - a.roi || b.netProfit - a.netProfit)[0];

      if (bestSport) {
        const text = `Your sharpest edge is ${bestSport.sport} at ${bestSport.roi >= 0 ? '+' : ''}${bestSport.roi.toFixed(1)}% ROI (${bestSport.wins}W - ${bestSport.losses}L).`;
        return {
          key: `sport:${bestSport.sport}:${range}`,
          tone: bestSport.roi >= 0 ? ('edge' as const) : ('leak' as const),
          label: bestSport.roi >= 0 ? 'Top Edge' : 'Best Spot',
          text,
        };
      }
    } else if (edges.teamsBest.length > 0) {
      const topTeam = edges.teamsBest[0];
      const text = `Your best ${activeSportFilter} team is ${topTeam.team} at ${formatShortProfit(topTeam.netProfit, isRealMoneyMode)} (${topTeam.wins}W - ${topTeam.losses}L).`;
      return {
        key: `team:${activeSportFilter}:${topTeam.team}:${range}`,
        tone: topTeam.netProfit >= 0 ? ('edge' as const) : ('leak' as const),
        label: 'Top Edge',
        text,
      };
    }

    return null;
  }, [edges, stats.winPercentage, stats.breakdown, activeSportFilter, range, isRealMoneyMode]);

  const recordText =
    stats.overall.pushes > 0
      ? `${stats.overall.wins}W - ${stats.overall.losses}L - ${stats.overall.pushes}P`
      : `${stats.overall.wins}W - ${stats.overall.losses}L`;

  const hasAnyEdges = displayBets.length > 0;

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-8">
        <Skeleton className="h-9 w-48" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Skeleton className="h-80 w-full rounded-xl lg:col-span-2" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-7xl px-3 py-4 sm:p-6 md:p-8">
      {/* Header */}
      <header className="mb-4 sm:mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-50 md:text-3xl truncate">
            My Stats
          </h1>
          <span
            className={cn(
              'shrink-0 text-[11px] sm:text-xs inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg border font-medium whitespace-nowrap',
              isRealMoneyMode
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-indigo-500/10 border-indigo-500/30 text-indigo-300'
            )}
          >
            <span
              className={cn(
                'w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0',
                isRealMoneyMode ? 'bg-emerald-400' : 'bg-indigo-400'
              )}
            />
            <span className="sm:hidden">{isRealMoneyMode ? 'Live' : 'Sim'}</span>
            <span className="hidden sm:inline">{isRealMoneyMode ? 'Live Mode' : 'Simulation Mode'}</span>
          </span>
        </div>
        <div className="grid grid-cols-3 sm:inline-flex items-center rounded-lg border border-white/10 bg-[#0d111a] p-0.5 w-full sm:w-auto">
          {(['30d', '90d', 'recent'] as StatsRange[]).map(r => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={cn(
                'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors text-center whitespace-nowrap',
                range === r
                  ? 'bg-white/10 font-semibold text-white'
                  : 'text-slate-400 hover:text-slate-100'
              )}
            >
              {STATS_RANGE_CONFIG[r].label}
            </button>
          ))}
        </div>
      </header>

      {/* Dynamic Sport Filter Pills */}
      <div className="mb-4 sm:mb-5 -mx-3 px-3 sm:mx-0 sm:px-0 flex items-center gap-1.5 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        {['ALL', ...availableSports].map(sport => {
          const isActive = activeSportFilter === sport;
          return (
            <button
              key={sport}
              type="button"
              onClick={() => setSelectedSport(sport)}
              className={cn(
                'shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                isActive
                  ? 'border-white/20 bg-white text-slate-950 font-semibold'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:text-slate-100'
              )}
            >
              {sport === 'ALL' ? 'All Sports' : sport}
            </button>
          );
        })}
      </div>

      {/* KPI Row */}
      <section className="mb-4 sm:mb-5 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4 lg:gap-4">
        <div className="rounded-xl border border-white/10 bg-[#0d111a] px-3.5 py-3.5 sm:px-4 sm:py-4 md:px-5 min-w-0">
          <span className="text-[10px] sm:text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Net Profit
          </span>
          <div
            className={cn(
              'mt-1 text-lg sm:text-2xl font-semibold tracking-tight tabular-nums leading-tight truncate md:text-[26px]',
              stats.overall.netProfit > 0
                ? 'text-emerald-400'
                : stats.overall.netProfit < 0
                  ? 'text-rose-400'
                  : 'text-slate-100'
            )}
          >
            {formatAmount(stats.overall.netProfit, isRealMoneyMode, true, true)}
          </div>
          <span className="mt-1 block text-[11px] sm:text-xs text-slate-500 truncate">
            {activeSportFilter === 'ALL'
              ? STATS_RANGE_CONFIG[range].subtitle
              : `${activeSportFilter} · ${STATS_RANGE_CONFIG[range].label}`}
          </span>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d111a] px-3.5 py-3.5 sm:px-4 sm:py-4 md:px-5 min-w-0">
          <span className="text-[10px] sm:text-[11px] font-medium uppercase tracking-wider text-slate-400">
            ROI
          </span>
          <div
            className={cn(
              'mt-1 text-lg sm:text-2xl font-semibold tracking-tight tabular-nums leading-tight truncate md:text-[26px]',
              stats.roiPercentage > 0
                ? 'text-emerald-400'
                : stats.roiPercentage < 0
                  ? 'text-rose-400'
                  : 'text-slate-100'
            )}
          >
            {stats.roiPercentage > 0 ? '+' : ''}
            {stats.roiPercentage.toFixed(1)}%
          </div>
          <span className="mt-1 block text-[11px] sm:text-xs text-slate-500 tabular-nums truncate">
            {pluralize(stats.settledCount, 'settled bet')}
          </span>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d111a] px-3.5 py-3.5 sm:px-4 sm:py-4 md:px-5 min-w-0">
          <span className="text-[10px] sm:text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Win Rate
          </span>
          <div className="mt-1 text-lg sm:text-2xl font-semibold tracking-tight text-slate-100 tabular-nums leading-tight truncate md:text-[26px]">
            {stats.winPercentage.toFixed(1)}%
          </div>
          <div className="mt-1.5 sm:mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className={cn(
                'h-full rounded-full transition-all',
                stats.winPercentage >= 50 ? 'bg-emerald-400' : 'bg-rose-400'
              )}
              style={{ width: `${Math.min(100, Math.max(0, stats.winPercentage))}%` }}
            />
          </div>
          <span className="mt-1.5 block text-[11px] sm:text-xs text-slate-500 tabular-nums truncate">{recordText}</span>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d111a] px-3.5 py-3.5 sm:px-4 sm:py-4 md:px-5 min-w-0">
          <span className="text-[10px] sm:text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Open Bets
          </span>
          <div className="mt-1 text-lg sm:text-2xl font-semibold tracking-tight text-slate-100 tabular-nums leading-tight truncate md:text-[26px]">
            {formatAmount(stats.overall.activeStake, isRealMoneyMode, false, true)}
          </div>
          <span className="mt-1 block text-[11px] sm:text-xs text-slate-500 tabular-nums truncate">
            {pluralize(stats.overall.pending, 'pending bet')}
          </span>
        </div>
      </section>

      {/* Auto-Generated Quick Insight Banner */}
      {quickInsight && dismissedInsightKey !== quickInsight.key && (
        <div
          className={cn(
            'mb-5 flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0d111a] px-4 py-2.5 text-xs sm:text-sm',
            quickInsight.tone === 'edge' ? 'border-l-2 border-l-emerald-400' : 'border-l-2 border-l-rose-400'
          )}
        >
          <p className="leading-snug text-slate-300 min-w-0">
            <span
              className={cn(
                'mr-2 text-[11px] font-semibold uppercase tracking-wider',
                quickInsight.tone === 'edge' ? 'text-emerald-400' : 'text-rose-400'
              )}
            >
              {quickInsight.label}
            </span>
            {quickInsight.text}
          </p>
          <button
            type="button"
            onClick={() => setDismissedInsightKey(quickInsight.key)}
            aria-label="Dismiss insight"
            className="shrink-0 rounded-md p-1 text-slate-500 hover:text-slate-200 transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Chart + Edges & Leaks */}
      <section className="mb-4 sm:mb-5 grid grid-cols-1 items-stretch gap-3.5 sm:gap-4 lg:grid-cols-3">
        <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#0d111a] p-3.5 sm:p-5 lg:col-span-2">
          <div className="mb-3 sm:mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">Profit Over Time</h2>
            <div className="inline-flex items-center gap-1">
              {([
                { value: 'date' as const, label: 'By Date' },
                { value: 'bet' as const, label: 'By Bet #' },
              ]).map(opt => {
                const active = effectiveChartMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setChartModeOverride(opt.value)}
                    className={cn(
                      'rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap',
                      active
                        ? 'bg-white/[0.09] text-white'
                        : 'text-slate-500 hover:text-slate-300'
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex-1 min-h-[220px] sm:min-h-[280px]">
            <PerformanceChart
              data={activeChartData}
              isRealMoneyMode={isRealMoneyMode}
              mode={effectiveChartMode}
            />
          </div>
        </div>

        <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#0d111a] p-3.5 sm:p-5">
          {/* Card Header + Clean Single Tab Bar */}
          <div className="mb-3 sm:mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Edges &amp; Leaks</h2>
            <div className="grid grid-cols-3 sm:inline-flex items-center gap-0.5 rounded-lg bg-white/[0.03] sm:bg-transparent p-0.5 sm:p-0">
              {([
                { key: 'teams' as const, label: 'Teams' },
                { key: 'betType' as const, label: 'Bet Type' },
                { key: 'odds' as const, label: 'Odds' },
              ]).map(t => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setEdgeTab(t.key)}
                  className={cn(
                    'rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap text-center',
                    edgeTab === t.key
                      ? 'bg-white/[0.09] text-white'
                      : 'text-slate-500 hover:text-slate-300'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1">
            {!hasAnyEdges ? (
              <p className="py-6 text-sm text-slate-500">No settled bets yet.</p>
            ) : edgeTab === 'teams' ? (
              <div className="space-y-3">
                <div className="inline-flex items-center gap-1">
                  {([
                    { key: 'most' as const, label: 'Most Bet' },
                    { key: 'best' as const, label: 'Best' },
                    { key: 'worst' as const, label: 'Worst' },
                  ]).map(opt => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setTeamSortMode(opt.key)}
                      className={cn(
                        'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap',
                        teamSortMode === opt.key
                          ? 'bg-white/[0.08] text-slate-100'
                          : 'text-slate-500 hover:text-slate-300'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {activeTeamsList.length === 0 ? (
                  <p className="py-4 text-xs text-slate-500">No settled team bets yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {activeTeamsList.map(entry => (
                      <li
                        key={`${teamSortMode}-${entry.team}`}
                        className="flex items-baseline justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-200">{entry.team}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {pluralize(entry.bets, 'bet')} · {entry.wins}-{entry.losses}
                          </div>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 whitespace-nowrap text-xs font-semibold tabular-nums',
                            entry.netProfit > 0
                              ? 'text-emerald-400'
                              : entry.netProfit < 0
                                ? 'text-rose-400'
                                : 'text-slate-400'
                          )}
                        >
                          {formatShortProfit(entry.netProfit, isRealMoneyMode)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : edgeTab === 'betType' ? (
              <div className="space-y-5">
                {/* Singles vs. Parlays — clean borderless rows */}
                <div className="space-y-3.5">
                  {([
                    { label: 'Singles', data: edges.singles },
                    { label: 'Parlays', data: edges.parlays },
                  ]).map(row => {
                    const settled = row.data.wins + row.data.losses;
                    const wr = settled > 0 ? (row.data.wins / settled) * 100 : null;
                    return (
                      <div key={row.label} className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="font-medium text-slate-200">
                            {row.label}
                            <span className="ml-1.5 text-xs font-normal text-slate-500 tabular-nums">
                              {settled > 0 ? `${row.data.wins}-${row.data.losses}` : '—'}
                            </span>
                          </span>
                          <span
                            className={cn(
                              'text-xs font-semibold tabular-nums',
                              settled === 0
                                ? 'text-slate-500'
                                : row.data.netProfit > 0
                                  ? 'text-emerald-400'
                                  : row.data.netProfit < 0
                                    ? 'text-rose-400'
                                    : 'text-slate-300'
                            )}
                          >
                            {settled > 0 ? formatShortProfit(row.data.netProfit, isRealMoneyMode) : '—'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                            <div
                              className={cn(
                                'h-full rounded-full transition-all',
                                wr === null ? 'bg-slate-700' : wr >= 50 ? 'bg-emerald-400' : 'bg-rose-400'
                              )}
                              style={{ width: `${wr !== null ? Math.min(100, Math.max(0, wr)) : 0}%` }}
                            />
                          </div>
                          <span className="w-10 text-right text-[11px] text-slate-500 tabular-nums">
                            {wr !== null ? `${wr.toFixed(0)}%` : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Merged Market Types */}
                {edges.betTypes.length > 0 && (
                  <div className="space-y-2.5 border-t border-white/[0.06] pt-4">
                    {edges.betTypes.map(([type, count]) => (
                      <div key={type} className="flex items-center justify-between gap-3 text-xs">
                        <span className="capitalize text-slate-300">{type.replace(/_/g, ' ')}</span>
                        <span className="text-slate-500 tabular-nums">{pluralize(count, 'bet')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <ul className="space-y-3.5 pt-1">
                {edges.oddsBuckets.map(bucket => {
                  const settled = bucket.data.wins + bucket.data.losses;
                  return (
                    <li
                      key={bucket.key}
                      className="flex items-baseline justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-200">{bucket.label}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {bucket.sub}
                          {settled > 0 && ` · ${bucket.data.wins}-${bucket.data.losses}`}
                        </div>
                      </div>
                      <span
                        className={cn(
                          'shrink-0 whitespace-nowrap text-xs font-semibold tabular-nums',
                          settled === 0
                            ? 'text-slate-500'
                            : bucket.data.netProfit > 0
                              ? 'text-emerald-400'
                              : bucket.data.netProfit < 0
                                ? 'text-rose-400'
                                : 'text-slate-300'
                        )}
                      >
                        {settled > 0 ? formatShortProfit(bucket.data.netProfit, isRealMoneyMode) : '—'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Single Clean Inline Stake Summary Footer */}
          <div className="mt-4 border-t border-white/[0.06] pt-3 text-[11px] text-slate-500 tabular-nums">
            Avg Stake:{' '}
            <span className="text-slate-300">
              {edges.stakeDiscipline.avgStakeWins !== null
                ? `${isRealMoneyMode ? '$' : ''}${edges.stakeDiscipline.avgStakeWins.toFixed(2)}W`
                : '—'}
            </span>
            <span className="mx-1.5 text-slate-700">/</span>
            <span className="text-slate-300">
              {edges.stakeDiscipline.avgStakeLosses !== null
                ? `${isRealMoneyMode ? '$' : ''}${edges.stakeDiscipline.avgStakeLosses.toFixed(2)}L`
                : '—'}
            </span>
          </div>
        </div>
      </section>

      {/* With vs. Against the Model */}
      {/* TODO: Populate `followedModel?: boolean` on placed bets in `/api/bets/place/route.ts` to activate live data here. */}
      <section className="mb-4 sm:mb-5 rounded-xl border border-white/[0.08] bg-[#0d111a] p-3.5 sm:p-5">
        <div className="mb-3 sm:mb-4 flex flex-wrap items-center justify-between gap-1.5">
          <h2 className="text-sm font-semibold text-slate-100">With vs. Against the Model</h2>
          {!edges.modelComparison.hasModelTrackedBets && (
            <span className="text-[11px] sm:text-xs text-slate-500">No model-tracked bets yet</span>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-white/[0.06]">
          {([
            {
              key: 'agreed',
              label: 'Agreed with Model',
              data: edges.modelComparison.agreed,
              labelColor: 'text-emerald-400',
            },
            {
              key: 'faded',
              label: 'Faded the Model',
              data: edges.modelComparison.faded,
              labelColor: 'text-rose-400',
            },
          ]).map((side, idx) => {
            const settled = side.data.wins + side.data.losses;
            const wr = settled > 0 ? `${((side.data.wins / settled) * 100).toFixed(1)}%` : '—';
            const roi =
              side.data.wagered > 0
                ? `${side.data.netProfit > 0 ? '+' : ''}${((side.data.netProfit / side.data.wagered) * 100).toFixed(1)}%`
                : '—';
            const profitStr =
              settled > 0 ? formatShortProfit(side.data.netProfit, isRealMoneyMode) : '—';
            const recordStr = settled > 0 ? `${side.data.wins}W - ${side.data.losses}L` : '—';

            return (
              <div
                key={side.key}
                className={cn(
                  idx === 0 ? 'sm:pr-6' : 'border-t border-white/[0.06] pt-4 sm:border-t-0 sm:pt-0 sm:pl-6'
                )}
              >
                <div className="mb-2.5 sm:mb-3 flex items-baseline justify-between gap-2">
                  <span
                    className={cn(
                      'text-xs font-semibold',
                      edges.modelComparison.hasModelTrackedBets ? side.labelColor : 'text-slate-400'
                    )}
                  >
                    {side.label}
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">{recordStr}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 sm:gap-3 tabular-nums">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-500">Win Rate</div>
                    <div className="mt-0.5 text-sm sm:text-base font-semibold text-slate-100 whitespace-nowrap">{wr}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-500">ROI</div>
                    <div
                      className={cn(
                        'mt-0.5 text-sm sm:text-base font-semibold whitespace-nowrap',
                        settled === 0
                          ? 'text-slate-500'
                          : side.data.netProfit > 0
                            ? 'text-emerald-400'
                            : side.data.netProfit < 0
                              ? 'text-rose-400'
                              : 'text-slate-200'
                      )}
                    >
                      {roi}
                    </div>
                  </div>
                  <div className="text-right min-w-0">
                    <div className="text-[11px] text-slate-500">Net Profit</div>
                    <div
                      className={cn(
                        'mt-0.5 text-sm sm:text-base font-semibold truncate',
                        settled === 0
                          ? 'text-slate-500'
                          : side.data.netProfit > 0
                            ? 'text-emerald-400'
                            : side.data.netProfit < 0
                              ? 'text-rose-400'
                              : 'text-slate-200'
                      )}
                    >
                      {profitStr}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Performance by Sport Table (Desktop) & Stacked Cards (Mobile) */}
      <section className="overflow-hidden rounded-xl border border-white/10 bg-[#0d111a]">
        <div className="border-b border-white/10 px-3.5 py-3 sm:px-5 sm:py-4">
          <h2 className="text-sm font-semibold text-slate-100">Performance by Sport</h2>
        </div>

        {/* Mobile (< 640px): Clean stacked rows with zero horizontal scroll */}
        <div className="sm:hidden divide-y divide-white/[0.06]">
          {sortedBreakdown.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No settled bets to display.
            </p>
          ) : (
            sortedBreakdown.map(([sport, sportStats]) => {
              if (!sportStats) return null;
              const settledCount = sportStats.wins + sportStats.losses;
              const winRate = settledCount > 0 ? (sportStats.wins / settledCount) * 100 : 0;
              const avgStake =
                settledCount > 0
                  ? sportStats.totalWagered / settledCount
                  : sportStats.betCount > 0
                    ? sportStats.totalWagered / sportStats.betCount
                    : 0;
              const roi =
                sportStats.totalWagered > 0
                  ? (sportStats.netProfit / sportStats.totalWagered) * 100
                  : 0;

              return (
                <div key={sport} className="px-3.5 py-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      {LEAGUE_LOGOS[sport.toUpperCase()] && (
                        <Image
                          src={LEAGUE_LOGOS[sport.toUpperCase()]}
                          alt={`${sport} logo`}
                          width={20}
                          height={20}
                          unoptimized
                          className="h-5 w-5 shrink-0 object-contain"
                        />
                      )}
                      <span className="text-sm font-semibold text-slate-100 truncate">{sport}</span>
                      <span className="text-xs text-slate-500 tabular-nums shrink-0">
                        · {pluralize(sportStats.betCount, 'bet')}
                      </span>
                    </div>
                    <span
                      className={cn(
                        'text-sm font-semibold tabular-nums whitespace-nowrap shrink-0',
                        sportStats.netProfit > 0
                          ? 'text-emerald-400'
                          : sportStats.netProfit < 0
                            ? 'text-rose-400'
                            : 'text-slate-400'
                      )}
                    >
                      {formatAmount(sportStats.netProfit, isRealMoneyMode, true)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                    <div className="flex items-center gap-2 text-slate-400 min-w-0">
                      <span>Win {winRate.toFixed(1)}%</span>
                      <span className="text-slate-600">·</span>
                      <span className="truncate">Avg {formatAmount(avgStake, isRealMoneyMode)}</span>
                    </div>
                    <span
                      className={cn(
                        'inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium shrink-0',
                        roi > 0
                          ? 'bg-emerald-500/10 text-emerald-400'
                          : roi < 0
                            ? 'bg-rose-500/10 text-rose-400'
                            : 'bg-white/5 text-slate-400'
                      )}
                    >
                      {roi > 0 ? '+' : ''}
                      {roi.toFixed(1)}% ROI
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-white/10 bg-white/[0.02] text-[11px] font-medium uppercase tracking-wide text-slate-400">
                <th className="px-5 py-2.5">Sport</th>
                <th className="px-5 py-2.5 text-right">Bets</th>
                <th className="px-5 py-2.5 text-right">Win Rate</th>
                <th className="px-5 py-2.5 text-right">Avg Stake</th>
                <th className="px-5 py-2.5 text-right">ROI</th>
                <th className="px-5 py-2.5 text-right">Profit / Loss</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 text-sm">
              {sortedBreakdown.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                    No settled bets to display.
                  </td>
                </tr>
              ) : (
                sortedBreakdown.map(([sport, sportStats]) => {
                  if (!sportStats) return null;
                  const settledCount = sportStats.wins + sportStats.losses;
                  const winRate = settledCount > 0 ? (sportStats.wins / settledCount) * 100 : 0;
                  const avgStake =
                    settledCount > 0
                      ? sportStats.totalWagered / settledCount
                      : sportStats.betCount > 0
                        ? sportStats.totalWagered / sportStats.betCount
                        : 0;
                  const roi =
                    sportStats.totalWagered > 0
                      ? (sportStats.netProfit / sportStats.totalWagered) * 100
                      : 0;

                  return (
                    <tr
                      key={sport}
                      className="transition-colors hover:bg-white/[0.03]"
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          {LEAGUE_LOGOS[sport.toUpperCase()] && (
                            <Image
                              src={LEAGUE_LOGOS[sport.toUpperCase()]}
                              alt={`${sport} logo`}
                              width={20}
                              height={20}
                              unoptimized
                              className="h-5 w-5 shrink-0 object-contain"
                            />
                          )}
                          <span className="font-semibold text-slate-100">{sport}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right text-slate-400 tabular-nums">
                        {sportStats.betCount}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        <div className="inline-flex items-center justify-end gap-2.5">
                          <div className="h-1 w-14 overflow-hidden rounded-full bg-white/10">
                            <div
                              className={cn(
                                'h-full rounded-full',
                                settledCount === 0
                                  ? 'bg-slate-500'
                                  : winRate >= 50
                                    ? 'bg-emerald-400'
                                    : 'bg-rose-400'
                              )}
                              style={{ width: `${Math.min(100, Math.max(0, winRate))}%` }}
                            />
                          </div>
                          <span className="w-11 text-right text-slate-300">
                            {winRate.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right text-slate-400 tabular-nums">
                        {formatAmount(avgStake, isRealMoneyMode)}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium',
                            roi > 0
                              ? 'bg-emerald-500/10 text-emerald-400'
                              : roi < 0
                                ? 'bg-rose-500/10 text-rose-400'
                                : 'bg-white/5 text-slate-400'
                          )}
                        >
                          {roi > 0 ? '+' : ''}
                          {roi.toFixed(1)}%
                        </span>
                      </td>
                      <td
                        className={cn(
                          'px-5 py-3 text-right font-semibold tabular-nums',
                          sportStats.netProfit > 0
                            ? 'text-emerald-400'
                            : sportStats.netProfit < 0
                              ? 'text-rose-400'
                              : 'text-slate-400'
                        )}
                      >
                        {formatAmount(sportStats.netProfit, isRealMoneyMode, true)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
