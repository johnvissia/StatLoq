import { NextRequest, NextResponse } from 'next/server';
import { checkProOrInternal, proRequiredResponse } from '@/lib/server-pro';
import { buildGameMatchupReport, findTeamStats } from '@/lib/nfl-matchup';
import { fetchLiveNflLeagueStats } from '@/lib/nfl-live-stats';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  if (!(await checkProOrInternal(request))) {
    return proRequiredResponse();
  }

  try {
    const searchParams = request.nextUrl.searchParams;
    const all = searchParams.get('all') === 'true';
    const awayTeam = searchParams.get('awayTeam') || '';
    const homeTeam = searchParams.get('homeTeam') || '';

    const league = await fetchLiveNflLeagueStats();

    if (all || (!awayTeam && !homeTeam)) {
      return NextResponse.json(
        {
          success: true,
          season: league.season,
          updatedAt: league.updatedAt,
          hasDvp: league.hasDvp,
          count: league.teams.length,
          teams: league.teams,
          byKey: league.byAbbr,
          dvp: league.dvp,
        },
        {
          headers: {
            'Cache-Control': 'private, max-age=1800, stale-while-revalidate=3600',
          },
        }
      );
    }

    const awayStats = findTeamStats(league.byAbbr, awayTeam);
    const homeStats = findTeamStats(league.byAbbr, homeTeam);

    if (!awayStats || !homeStats) {
      return NextResponse.json(
        {
          success: false,
          error: `Could not resolve NFL matchup stats for ${awayTeam} @ ${homeTeam}.`,
        },
        { status: 404 }
      );
    }

    const report = buildGameMatchupReport(
      awayStats,
      homeStats,
      league.season,
      league.updatedAt,
      league.dvp,
      league.hasDvp
    );
    return NextResponse.json(
      {
        success: true,
        season: league.season,
        updatedAt: league.updatedAt,
        report,
      },
      {
        headers: {
          'Cache-Control': 'private, max-age=1800, stale-while-revalidate=3600',
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to load NFL matchup data.',
      },
      { status: 500 }
    );
  }
}
