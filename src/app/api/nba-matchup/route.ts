import { NextRequest, NextResponse } from 'next/server';
import { checkProOrInternal, proRequiredResponse } from '@/lib/server-pro';
import { buildNbaGameMatchupReport, findNbaTeamStats } from '@/lib/nba-matchup';
import { fetchLiveNbaLeagueBundle } from '@/lib/nba-live-stats';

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

    const bundle = await fetchLiveNbaLeagueBundle();

    if (all || (!awayTeam && !homeTeam)) {
      return NextResponse.json(
        {
          success: true,
          season: bundle.season,
          updatedAt: bundle.updatedAt,
          hasDvp: bundle.hasDvp,
          count: bundle.teams.length,
          byKey: bundle.byKey,
          dvp: bundle.dvp,
        },
        {
          headers: {
            'Cache-Control': 'private, max-age=1800, stale-while-revalidate=3600',
          },
        }
      );
    }

    const awayStats = findNbaTeamStats(bundle.byKey, awayTeam);
    const homeStats = findNbaTeamStats(bundle.byKey, homeTeam);

    if (!awayStats || !homeStats) {
      return NextResponse.json(
        {
          success: false,
          error: `Could not resolve NBA matchup stats for ${awayTeam} @ ${homeTeam}.`,
        },
        { status: 404 }
      );
    }

    const report = buildNbaGameMatchupReport(awayStats, homeStats, bundle);
    return NextResponse.json(
      {
        success: true,
        season: bundle.season,
        updatedAt: bundle.updatedAt,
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
        error: err?.message || 'Failed to load NBA matchup data.',
      },
      { status: 500 }
    );
  }
}
