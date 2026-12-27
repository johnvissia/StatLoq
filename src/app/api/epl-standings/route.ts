import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export interface EplStandingRow {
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

interface StandingsCache {
  expiresAt: number;
  season: string;
  rows: EplStandingRow[];
}

let CACHE: StandingsCache | null = null;
const TTL_MS = 10 * 60 * 1000;

function statVal(stats: any[], name: string): number {
  const found = stats.find(s => s?.name === name);
  const n = Number(found?.value ?? found?.displayValue ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function statDisplay(stats: any[], name: string, fallback = '0'): string {
  const found = stats.find(s => s?.name === name);
  return found?.displayValue !== undefined && found?.displayValue !== null
    ? String(found.displayValue)
    : fallback;
}

export async function GET() {
  try {
    const now = Date.now();
    if (CACHE && CACHE.expiresAt > now) {
      return NextResponse.json(
        { success: true, season: CACHE.season, rows: CACHE.rows },
        { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } }
      );
    }

    const res = await fetch('https://site.api.espn.com/apis/v2/sports/soccer/eng.1/standings', {
      cache: 'no-store',
    });
    if (!res.ok) {
      return NextResponse.json(
        { success: false, rows: [], error: `ESPN standings unavailable (HTTP ${res.status})` },
        { status: 502 }
      );
    }

    const data = await res.json();
    const league = data?.children?.[0];
    const entries: any[] = league?.standings?.entries || [];
    const season = String(league?.standings?.seasonDisplayName || data?.season?.displayName || 'Premier League');

    const rows: EplStandingRow[] = entries
      .map((entry: any) => {
        const stats: any[] = Array.isArray(entry?.stats) ? entry.stats : [];
        const team = entry?.team || {};
        const rank = statVal(stats, 'rank');
        return {
          rank,
          teamId: String(team.id || ''),
          name: String(team.displayName || ''),
          shortName: String(team.shortDisplayName || team.name || team.displayName || ''),
          logo: String(team.logos?.[0]?.href || ''),
          mp: statVal(stats, 'gamesPlayed'),
          w: statVal(stats, 'wins'),
          d: statVal(stats, 'ties'),
          l: statVal(stats, 'losses'),
          gf: statVal(stats, 'pointsFor'),
          ga: statVal(stats, 'pointsAgainst'),
          gd: statDisplay(stats, 'pointDifferential', '0'),
          pts: statVal(stats, 'points'),
        };
      })
      .filter(r => r.name)
      .sort((a, b) => a.rank - b.rank || b.pts - a.pts);

    CACHE = { expiresAt: now + TTL_MS, season, rows };

    return NextResponse.json(
      { success: true, season, rows },
      { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } }
    );
  } catch {
    return NextResponse.json(
      { success: false, rows: [], error: 'Failed to load Premier League table.' },
      { status: 500 }
    );
  }
}
