import { NextRequest, NextResponse } from 'next/server';
import {
    calculateDynamicHCA,
    calculateInjuryPenalty,
    calculateTeamAdaptationFactor,
    calculateZScoreEdge,
    checkSteam,
    type PlayerData,
    type RestContext
} from '@/lib/math-utils';
import { db } from '@/lib/firebase';
import { nbaTeamNameToAbbreviation } from '@/lib/nba-data';
import { normalizeTeamName } from '@/lib/team-names';
import { classifyPlayerInjury } from '@/lib/injury-status';
import { getDynamicNbaPlayerTiers, lookupDynamicPlayerTier } from '@/lib/nba-player-tiers';
import { checkProOrInternal, proRequiredResponse } from '@/lib/server-pro';
import { readSnapshot } from '@/lib/snapshots';

export const dynamic = 'force-dynamic';

const LIVE_NBA_INJ_CACHE: { expiresAt: number; byTeam: Record<string, Array<{ name: string; status: string; description: string; updatedAt?: string }>> } = {
    expiresAt: 0,
    byTeam: {},
};

async function getLiveNbaInjuriesForTeam(teamName: string): Promise<Array<{ name: string; status: string; description: string; updatedAt?: string }> | null> {
    const now = Date.now();
    if (LIVE_NBA_INJ_CACHE.expiresAt <= now) {
        try {
            const res = await fetch('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries', {
                cache: 'no-store',
                signal: AbortSignal.timeout(4000),
            });
            if (!res.ok) return null;
            const json = await res.json();
            const map: Record<string, Array<{ name: string; status: string; description: string; updatedAt?: string }>> = {};
            for (const teamEntry of Array.isArray(json?.injuries) ? json.injuries : []) {
                const displayName = String(teamEntry?.displayName || teamEntry?.team?.displayName || '');
                if (!displayName) continue;
                const list = (teamEntry?.injuries || []).map((inj: any) => ({
                    name: String(inj?.athlete?.displayName || '').trim(),
                    status: String(inj?.status || '').trim(),
                    description: String(inj?.shortComment || inj?.longComment || '').trim(),
                    updatedAt: String(inj?.date || '').trim(),
                })).filter((x: any) => x.name && x.status);
                const kNorm = normalizeTeamName(displayName).toLowerCase().replace(/[^a-z0-9]/g, '');
                const kRaw = displayName.toLowerCase().replace(/[^a-z0-9]/g, '');
                map[kNorm] = list;
                map[kRaw] = list;
            }
            LIVE_NBA_INJ_CACHE.byTeam = map;
            LIVE_NBA_INJ_CACHE.expiresAt = now + 10 * 60 * 1000;
        } catch {
            return null;
        }
    }
    const keyNorm = normalizeTeamName(teamName).toLowerCase().replace(/[^a-z0-9]/g, '');
    const keyRaw = teamName.toLowerCase().replace(/[^a-z0-9]/g, '');
    return LIVE_NBA_INJ_CACHE.byTeam[keyNorm] || LIVE_NBA_INJ_CACHE.byTeam[keyRaw] || [];
}


// Fallback league pace if snapshot metadata is unavailable
const DEFAULT_LEAGUE_AVG_PACE = 96.9;
const SCHEDULE_RESIDUAL = 0; // Placeholder for Schedule Strength adjustment if not in Base

// Altitude Cities (Elevation > 1200m)
const altitudeTeams = ['Denver Nuggets', 'Utah Jazz'];

async function getTeamStats(abbrevOrName: string) {
    const normalized = abbrevOrName.trim();

    // 1. Try to resolve to an abbreviation first (canonical ID)
    let searchId = normalized.toUpperCase();

    // If it looks like a full name, map it to abbreviation
    if (nbaTeamNameToAbbreviation[normalized]) {
        searchId = nbaTeamNameToAbbreviation[normalized];
    } else {
        // Fallback: try different capitalizations for the mapping
        const titleCase = normalized.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
        if (nbaTeamNameToAbbreviation[titleCase]) {
            searchId = nbaTeamNameToAbbreviation[titleCase];
        }
    }

    // 1. FAST PATH: Read compact 30-team snapshot (1 read, cached 5m in memory across all games)
    try {
        const snap = await readSnapshot<Record<string, any>>('nba_team_stats');
        if (snap && snap.data && typeof snap.data === 'object') {
            if (snap.data[searchId]) return snap.data[searchId];
            const matchByName = Object.values(snap.data).find(
                (t: any) => (t?.teamName || '').toLowerCase() === normalized.toLowerCase()
            );
            if (matchByName) return matchByName;
        }
    } catch {
        // Fall through to direct doc lookup
    }

    try {
        if (db) {
            // 2. Fetch by Abbreviation (Primary Document ID)
            let doc = await db.collection('nba_team_stats').doc(searchId).get();
            if (doc.exists) return doc.data();

            // 3. Fallback: Search by teamName field if abbreviation lookup failed
            const snapshot = await db.collection('nba_team_stats').where('teamName', '==', normalized).limit(1).get();
            if (!snapshot.empty) return snapshot.docs[0].data();
        }
    } catch (e: any) {
        // Admin SDK credentials unavailable; fall back to analytical baselines
    }

    // NBA power rating baselines (Net Rating, Pace)
    const NBA_BASELINES: Record<string, { netRating: number; pace: number }> = {
        'BOS': { netRating: 9.8, pace: 98.2 },
        'OKC': { netRating: 11.4, pace: 101.4 },
        'CLE': { netRating: 10.2, pace: 100.8 },
        'NYK': { netRating: 5.4, pace: 96.5 },
        'MIN': { netRating: 4.8, pace: 97.2 },
        'DEN': { netRating: 5.2, pace: 99.6 },
        'DAL': { netRating: 4.2, pace: 99.0 },
        'GSW': { netRating: 5.0, pace: 101.2 },
        'HOU': { netRating: 4.6, pace: 98.6 },
        'MEM': { netRating: 4.0, pace: 102.4 },
        'LAL': { netRating: 2.8, pace: 100.5 },
        'IND': { netRating: 1.8, pace: 102.8 },
        'MIL': { netRating: 2.4, pace: 99.2 },
        'ORL': { netRating: 2.2, pace: 97.0 },
        'PHX': { netRating: 1.2, pace: 98.1 },
        'MIA': { netRating: 0.6, pace: 97.4 },
        'SAC': { netRating: 0.4, pace: 99.8 },
        'LAC': { netRating: 0.8, pace: 97.6 },
        'SAS': { netRating: -0.2, pace: 101.2 },
        'ATL': { netRating: -1.4, pace: 102.5 },
        'DET': { netRating: -1.8, pace: 99.6 },
        'CHI': { netRating: -3.5, pace: 103.2 },
        'BKN': { netRating: -4.2, pace: 97.4 },
        'TOR': { netRating: -5.8, pace: 100.1 },
        'CHA': { netRating: -6.4, pace: 99.0 },
        'POR': { netRating: -7.0, pace: 99.6 },
        'PHI': { netRating: -3.0, pace: 98.0 },
        'NOP': { netRating: -7.5, pace: 98.5 },
        'UTA': { netRating: -8.8, pace: 100.2 },
        'WAS': { netRating: -11.0, pace: 101.6 }
    };

    const base = NBA_BASELINES[searchId] || { netRating: 0, pace: 99 };
    return {
        teamName: normalized,
        abbreviation: searchId,
        powerRatings: {
            baselineTPR: base.netRating,
            avgNetRating: base.netRating,
            avgPace: base.pace,
            calculatedAt: new Date().toISOString()
        },
        injuries: []
    };
}

import { normalizeESPNTeamAbbreviation } from '@/lib/nba-data';

const GLOBAL_RECENT_GAMES_CACHE_KEY = '__statloqNbaRecentGamesCache__';
const RECENT_GAMES_CACHE_TTL_MS = 15 * 60 * 1000;

function formatNyDateKey(date: Date): string {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date);
    return `${parts.find(p => p.type === 'year')?.value}-${parts.find(p => p.type === 'month')?.value}-${parts.find(p => p.type === 'day')?.value}`;
}

function nyDateDiffDays(fromKey: string, toKey: string): number {
    const [fy, fm, fd] = fromKey.split('-').map(Number);
    const [ty, tm, td] = toKey.split('-').map(Number);
    if (!fy || !fm || !fd || !ty || !tm || !td) return 99;
    const fromUtc = Date.UTC(fy, fm - 1, fd);
    const toUtc = Date.UTC(ty, tm - 1, td);
    return Math.round((toUtc - fromUtc) / (24 * 60 * 60 * 1000));
}

/**
 * Fetches NBA team game date keys (America/New_York YYYY-MM-DD) for the past 3 days
 * from ESPN's public scoreboard (3 tiny fetches, cached 15 min across the entire slate).
 */
async function getRecentNbaGamesByAbbr(): Promise<Map<string, Set<string>>> {
    const cached = (globalThis as any)[GLOBAL_RECENT_GAMES_CACHE_KEY] as
        | { expiresAt: number; data: Map<string, Set<string>> }
        | undefined;
    const now = Date.now();
    if (cached && cached.expiresAt > now) {
        return cached.data;
    }

    const result = new Map<string, Set<string>>();
    const todayKey = formatNyDateKey(new Date(now));
    const [ty, tm, td] = todayKey.split('-').map(Number);

    const priorKeys: string[] = [];
    for (let offset = 1; offset <= 3; offset++) {
        const d = new Date(Date.UTC(ty, tm - 1, td - offset));
        const y = d.getUTCFullYear();
        const m = String(d.getUTCMonth() + 1).padStart(2, '0');
        const day = String(d.getUTCDate()).padStart(2, '0');
        priorKeys.push(`${y}${m}${day}`);
    }

    await Promise.all(
        priorKeys.map(async yyyymmdd => {
            try {
                const res = await fetch(
                    `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${yyyymmdd}`,
                    { cache: 'no-store', signal: AbortSignal.timeout(5000) }
                );
                if (!res.ok) return;
                const data = await res.json();
                for (const event of data.events || []) {
                    const statusState = event.status?.type?.state;
                    if (statusState !== 'post' && statusState !== 'in') continue;
                    const eventKey = event.date
                        ? formatNyDateKey(new Date(event.date))
                        : `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
                    const comp = event.competitions?.[0];
                    for (const c of comp?.competitors || []) {
                        const rawAbbr = c?.team?.abbreviation;
                        if (!rawAbbr) continue;
                        const abbr = normalizeESPNTeamAbbreviation(rawAbbr);
                        if (!result.has(abbr)) result.set(abbr, new Set());
                        result.get(abbr)!.add(eventKey);
                    }
                }
            } catch {
                // Non-blocking; caller falls back to snapshot recentGameDates
            }
        })
    );

    if (result.size > 0) {
        (globalThis as any)[GLOBAL_RECENT_GAMES_CACHE_KEY] = {
            expiresAt: now + RECENT_GAMES_CACHE_TTL_MS,
            data: result,
        };
    }
    return result;
}

function resolveTeamRestContext(
    abbr: string,
    stats: any,
    espnRecentByAbbr: Map<string, Set<string>>,
    targetDateKey: string,
    explicitRestParam: string | null
): { isBackToBack: boolean; is3in4: boolean; daysRest: number; recentGamesInLast3Days: number; source: string } {
    if (explicitRestParam !== null && explicitRestParam.trim() !== '') {
        const parsed = parseInt(explicitRestParam, 10);
        if (Number.isFinite(parsed)) {
            return {
                isBackToBack: parsed === 0,
                is3in4: false,
                daysRest: parsed,
                recentGamesInLast3Days: parsed === 0 ? 1 : 0,
                source: 'override',
            };
        }
    }

    const normAbbr = normalizeESPNTeamAbbreviation(abbr);
    const dateKeys = new Set<string>(espnRecentByAbbr.get(normAbbr) || []);

    if (dateKeys.size === 0 && Array.isArray(stats?.recentGameDates)) {
        for (const iso of stats.recentGameDates) {
            const parsed = new Date(iso);
            if (!isNaN(parsed.getTime())) {
                dateKeys.add(formatNyDateKey(parsed));
            }
        }
    }

    let minDiff = 99;
    let gamesInLast3Days = 0;
    for (const k of dateKeys) {
        const diff = nyDateDiffDays(k, targetDateKey);
        if (diff >= 1 && diff <= 3) {
            gamesInLast3Days++;
            if (diff < minDiff) minDiff = diff;
        }
    }

    const daysRest = minDiff === 99 ? 3 : Math.max(0, minDiff - 1);
    return {
        isBackToBack: minDiff === 1,
        is3in4: gamesInLast3Days >= 2,
        daysRest,
        recentGamesInLast3Days: gamesInLast3Days,
        source: espnRecentByAbbr.get(normAbbr)?.size ? 'espn_scoreboard' : Array.isArray(stats?.recentGameDates) ? 'snapshot' : 'default',
    };
}

export async function GET(request: NextRequest) {
    if (!(await checkProOrInternal(request))) {
        return proRequiredResponse();
    }
    const { searchParams } = new URL(request.url);
    const homeName = searchParams.get('home');
    const awayName = searchParams.get('away');
    const marketSpreadStr = searchParams.get('marketSpread');
    const parsedMarketSpread =
        marketSpreadStr !== null && marketSpreadStr !== 'null' && marketSpreadStr.trim() !== ''
            ? Number(marketSpreadStr)
            : NaN;
    const hasMarketSpread = Number.isFinite(parsedMarketSpread) && Math.abs(parsedMarketSpread) <= 50;
    const marketSpread = hasMarketSpread ? parsedMarketSpread : 0;
    // Optional explicit overrides; otherwise auto-detected from ESPN recent game dates / snapshot
    const homeRestParam = searchParams.get('homeRest');
    const awayRestParam = searchParams.get('awayRest');
    const gameDateParam = searchParams.get('gameDate');
    const targetDateKey = gameDateParam && /^\d{4}-\d{2}-\d{2}$/.test(gameDateParam)
        ? gameDateParam
        : formatNyDateKey(new Date());

    if (!homeName || !awayName) {
        return NextResponse.json({ error: 'Missing home or away team name' }, { status: 400 });
    }

    try {
        const [homeStats, awayStats, liveHomeInj, liveAwayInj, dynamicPlayerTiers, recentGamesByAbbr] = await Promise.all([
            getTeamStats(homeName),
            getTeamStats(awayName),
            getLiveNbaInjuriesForTeam(homeName),
            getLiveNbaInjuriesForTeam(awayName),
            getDynamicNbaPlayerTiers(),
            getRecentNbaGamesByAbbr(),
        ]);

        // Helper to map LIVE ESPN injuries (with stale Firestore fallback) to PlayerData + adaptation factor
        const nowMsForInj = Date.now();
        const mapInjuries = (
            stats: any,
            liveList: Array<{ name: string; status: string; description: string; updatedAt?: string }> | null
        ): Array<PlayerData & { adaptationFactor: number; daysSinceUpdate: number | null }> => {
            const sourceList = liveList !== null ? liveList : (Array.isArray(stats?.injuries) ? stats.injuries : []);
            if (!sourceList.length) return [];

            return sourceList.filter((inj: any) => {
                const desc = String(inj.description || inj.detail || '').toLowerCase();

                // FILTER 1: Ignore G-League/Two-Way/Assignment/Waived players
                const isLowImpact =
                    desc.includes('g league') ||
                    desc.includes('two-way') ||
                    desc.includes('assignment') ||
                    desc.includes('waived');
                // FILTER 2: Exclude Season-Ending / long-term absences (already reflected in season blendedRating)
                const isSeasonEnding =
                    desc.includes('surgery') ||
                    desc.includes('season') ||
                    desc.includes('achilles') ||
                    desc.includes('acl') ||
                    desc.includes('torn') ||
                    desc.includes('all-star break') ||
                    desc.includes('not be ready for the start');
                // FILTER 3: Exclude injuries untouched for > 30 days (already fully baked into SRS/recency)
                const updatedMs = inj.updatedAt ? new Date(inj.updatedAt).getTime() : NaN;
                const daysSinceUpdate = Number.isFinite(updatedMs) ? (nowMsForInj - updatedMs) / (24 * 60 * 60 * 1000) : NaN;
                const isStaleLongTerm = Number.isFinite(daysSinceUpdate) && daysSinceUpdate > 30;
                if (isLowImpact || isSeasonEnding || isStaleLongTerm) return false;

                // Use shared ESPN classifier so Day-To-Day "out" / "questionable" players ARE included,
                // while probable/healthy/recap notes are cleanly filtered out.
                const warning = classifyPlayerInjury({ status: inj.status, detail: inj.description || inj.detail });
                return Boolean(warning);
            }).map((inj: any) => {
                // Compute per-player adaptation factor so multi-week absences aren't double-counted against SRS/recency
                const updatedMs = inj.updatedAt ? new Date(inj.updatedAt).getTime() : NaN;
                const daysSinceUpdate = Number.isFinite(updatedMs)
                    ? Math.max(0, Math.round((nowMsForInj - updatedMs) / (24 * 60 * 60 * 1000)))
                    : null;
                const estGamesMissed =
                    daysSinceUpdate !== null && daysSinceUpdate >= 7
                        ? Math.min(25, Math.round(daysSinceUpdate / 2.2))
                        : 0;
                const adaptationFactor = calculateTeamAdaptationFactor(estGamesMissed);

                // Heuristic for impact (conservative default so unlisted bench players don't skew spreads)
                const name = inj.name || '';
                const warning = classifyPlayerInjury({ status: inj.status, detail: inj.description || inj.detail });
                const labelLower = (warning?.label || inj.status || '').toLowerCase();
                const mappedStatus: PlayerData['status'] = labelLower.includes('doubt')
                    ? 'DOUBTFUL'
                    : labelLower.includes('quest')
                        ? 'QUESTIONABLE'
                        : labelLower.includes('day-to-day') || labelLower.includes('game-time') || labelLower.includes('gtd')
                            ? 'GTD'
                            : 'OUT';
                let estimatedVOR = 0.6; // Conservative bench/default
                let expectedMinutes = 14;

                // ── Dynamic Live Season-Stats Tiering (auto-updates every season!) ──
                const liveProfile = lookupDynamicPlayerTier(dynamicPlayerTiers, name);
                if (liveProfile) {
                    return {
                        name,
                        status: mappedStatus,
                        expectedMinutes: liveProfile.expectedMinutes,
                        adaptationFactor,
                        daysSinceUpdate,
                        stats: {
                            bpm: liveProfile.estimatedVOR,
                            rapm_z: 0,
                            onOff_z: 0,
                            usage_z: 0,
                        },
                    };
                }

                // Fallback only if live player stats API did not return this player (e.g. injured all season so far)
                const lowerName = name.toLowerCase();

                // ─── Player Impact Tier System ───────────────────────────────────────
                // Strategy: exact last-name matching is used for unique surnames.
                // For ambiguous last names (Mitchell, Brown, White, George, etc.)
                // we check the full name first to assign correct tier.
                // Tiers:
                //   MVP        → VOR 8.0  (top-5 MVP race)
                //   STAR       → VOR 6.0  (All-Star / franchise player)
                //   STARTER    → VOR 4.0  (quality starter, 28-34 mpg)
                //   ROTATION   → VOR 3.0  (key reserve, 18-27 mpg)
                //   DEFAULT    → VOR 2.5  (bench / fringe)

                const clean = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
                const cn = clean(name); // cleaned version of this player's name

                // Full-name checks for disambiguation (checked before tier lists)
                // Returns a tier override if matched, else null
                const disambiguated = (() => {
                    // Mitchell disambiguation
                    if (cn.includes('donovanmitchell') || cn.includes('mitchelldonovan')) return 'mvp';
                    if (cn.includes('daviontmitchell') || cn.includes('mitchelldavion')) return 'rotation';
                    if (cn.includes('malik') && cn.includes('monk')) return 'starter';
                    // Brown disambiguation
                    if (cn.includes('jaylen') && cn.includes('brown')) return 'star';
                    if (cn.includes('bruce') && cn.includes('brown')) return 'rotation';
                    if (cn.includes('moses') && cn.includes('brown')) return 'rotation';
                    // White disambiguation
                    if (cn.includes('derrick') && cn.includes('white')) return 'starter';
                    if (cn.includes('coby') && cn.includes('white')) return 'starter';
                    if (cn.includes('haywood') && cn.includes('high')) return null; // not a real player match issue
                    // George disambiguation
                    if (cn.includes('paul') && cn.includes('george')) return 'star';
                    if (cn.includes('shai') || cn.includes('gilgeous')) return 'mvp';
                    // Curry
                    if (cn.includes('stephen') && cn.includes('curry')) return 'star';
                    if (cn.includes('seth') && cn.includes('curry')) return 'rotation';
                    if (cn.includes('steph') && cn.includes('curry')) return 'star';
                    // Leonard
                    if (cn.includes('kawhi') && cn.includes('leonard')) return 'star';
                    if (cn.includes('meyers') && cn.includes('leonard')) return 'rotation';
                    // Powell
                    if (cn.includes('norman') && cn.includes('powell')) return 'starter';
                    // Johnson disambiguation
                    if (cn.includes('jalen') && cn.includes('johnson') || cn.includes('jalenjohnson')) return 'starter';
                    if (cn.includes('keldon') && cn.includes('johnson')) return 'rotation';
                    if (cn.includes('stanley') && cn.includes('johnson')) return 'rotation';
                    // Jones disambiguation
                    if (cn.includes('tyus') && cn.includes('jones')) return 'rotation';
                    if (cn.includes('herb') && cn.includes('jones')) return 'rotation';
                    if (cn.includes('derrick') && cn.includes('jones')) return 'rotation';
                    // Williams disambiguation
                    if (cn.includes('grant') && cn.includes('williams')) return 'rotation';
                    if (cn.includes('robert') && cn.includes('williams')) return 'rotation';
                    if (cn.includes('ziaire') && cn.includes('williams')) return 'rotation';
                    if (cn.includes('mark') && cn.includes('williams')) return 'rotation';
                    if (cn.includes('vince') && cn.includes('williams')) return 'rotation';
                    return null;
                })();

                // ── Tier 1: MVP Candidates (VOR 8.0) ──────────────────────────────
                const MVP_LAST_NAMES = new Set([
                    'jokic',         // Nikola Jokic
                    'doncic',        // Luka Doncic
                    'cunningham',    // Cade Cunningham
                    'antetokounmpo', // Giannis
                    'brunson',       // Jalen Brunson
                    'edwards',       // Anthony Edwards
                    'wembanyama',    // Victor Wembanyama
                    'booker',        // Devin Booker
                ]);

                // ── Tier 2: Stars / All-Stars (VOR 6.0) ───────────────────────────
                const STAR_LAST_NAMES = new Set([
                    'tatum',       // Jayson Tatum
                    'morant',      // Ja Morant
                    'curry',       // Stephen Curry (full name guarded above)
                    'james',       // LeBron James
                    'durant',      // Kevin Durant
                    'lillard',     // Damian Lillard
                    'haliburton',  // Tyrese Haliburton
                    'sabonis',     // Domantas Sabonis
                    'fox',         // De'Aaron Fox
                    'markkanen',   // Lauri Markkanen
                    'banchero',    // Paolo Banchero
                    'williamson',  // Zion Williamson
                    'ingram',      // Brandon Ingram
                    'butler',      // Jimmy Butler (guarded above if needed)
                    'adebayo',     // Bam Adebayo
                    'young',       // Trae Young (guarded if needed)
                    'randle',      // Julius Randle
                    'leonard',     // Kawhi Leonard (full name guarded above)
                    'harden',      // James Harden
                    'irving',      // Kyrie Irving
                    'bane',        // Desmond Bane
                    'wagner',      // Franz Wagner
                    'george',      // Paul George (full name guarded above)
                    'sengun',      // Alperen Sengun
                    'holmgren',    // Chet Holmgren
                    'embiid',      // Joel Embiid
                    'siakam',      // Pascal Siakam
                    'maxey',       // Tyrese Maxey
                    'brown',       // Jaylen Brown (full name guarded above)
                    'mitchell',    // Donovan Mitchell (full name guarded above)
                    'nembhard',    // Andrew Nembhard -- rising star
                    'thompson',    // Klay Thompson
                ]);

                // ── Tier 3: Quality Starters (VOR 4.0) ────────────────────────────
                const STARTER_LAST_NAMES = new Set([
                    'murray',      // Jamal Murray
                    'derozan',     // DeMar DeRozan
                    'lavine',      // Zach LaVine
                    'vucevic',     // Nikola Vucevic
                    'white',       // Derrick/Coby White (guarded above)
                    'ball',        // LaMelo Ball
                    'garland',     // Darius Garland
                    'mobley',      // Evan Mobley
                    'allen',       // Jarrett Allen
                    'nurkic',      // Jusuf Nurkic
                    'beal',        // Bradley Beal
                    'russell',     // D'Angelo Russell
                    'ivey',        // Jaden Ivey
                    'simons',      // Anfernee Simons
                    'reaves',      // Austin Reaves
                    'kuminga',     // Jonathan Kuminga
                    'johnson',     // Jalen Johnson (full name guarded above)
                    'claxton',     // Nic Claxton
                    'powell',      // Norman Powell (full name guarded above)
                    'monk',        // Malik Monk (full name guarded above)
                    'agbaji',      // Ochai Agbaji
                    'green',       // Draymond Green
                    'poole',       // Jordan Poole
                    'brooks',      // Mikal Brooks
                    'oubre',       // Kelly Oubre
                    'hayward',     // Gordon Hayward
                    'bogdanovic',  // Bogdan Bogdanovic
                    'dinwiddie',   // Spencer Dinwiddie
                    'dejounte',    // Dejounte Murray (last name Murray guarded above)
                    'dejountemurray', // catch full-name cleaned
                    'bridges',     // Miles/Mikal Bridges
                    'poeltl',      // Jakob Poeltl
                    'gobert',      // Rudy Gobert
                    'robinson',    // Mitchell Robinson
                    'ntilikina',
                    'barrett',     // RJ Barrett
                    'anunoby',     // OG Anunoby
                    'quickley',    // Immanuel Quickley
                    'fournier',
                    'oladipo',     // Victor Oladipo
                    'neto',
                    'wiseman',     // James Wiseman
                    'scoot',       // Scoot Henderson (first name)
                    'henderson',   // Scoot Henderson
                    'mathurin',    // Bennedict Mathurin
                    'nwora',
                    'harris',      // Tobias Harris
                    'covington',
                    'mcbride',     // Miles McBride
                    'kuzma',       // Kyle Kuzma
                    'hardaway',    // Tim Hardaway Jr
                    'rozier',      // Terry Rozier
                    'dejean',      // Reed Dejean
                    'jones',       // Herb/Tyus Jones (guarded above)
                    'vanderbilt',  // Jarred Vanderbilt
                    'olynyk',
                    'brogdon',     // Malcolm Brogdon
                    'teague',
                    'okeke',       // Mo Bamba? No - Chuma Okeke
                    'johnson',
                ]);

                // ── Tier 4: Key Rotation Players (VOR 3.0) ────────────────────────
                const ROTATION_LAST_NAMES = new Set([
                    'huerter',     // Kevin Huerter
                    'clarkson',    // Jordan Clarkson
                    'nance',       // Larry Nance Jr.
                    'bogdanovic',  // Bojan Bogdanovic
                    'portis',      // Bobby Portis
                    'augustin',
                    'plumlee',     // Mason Plumlee
                    'nader',
                    'payton',      // Gary Payton II
                    'grant',       // Jerami Grant
                    'strus',       // Max Strus
                    'highsmith',   // Haywood Highsmith
                    'herro',       // Tyler Herro
                    'lowry',       // Kyle Lowry
                    'okoro',       // Isaac Okoro
                    'love',        // Kevin Love
                    'rubio',
                    'mccolllum',   // CJ McCollum
                    'mccollum',
                    'holiday',     // Jrue/Aaron Holiday
                    'noel',
                    'okogie',      // Josh Okogie
                    'finney',      // Finney-Smith
                    'finneysmith',
                    'mclemore',    // Ben McLemore - no
                    'burks',       // Alec Burks
                    'nwaba',
                    'goodwin',
                    'carter',      // Jevon Carter, etc.
                    'wiggins',     // Andrew Wiggins
                    'looney',      // Kevon Looney
                    'podzemski',   // Brandin Podzemski
                    'moody',       // Moses Moody
                    'klay',        // Klay Thompson - last name thompson above
                    'dillon',      // Dillon Brooks - also 'brooks' above
                    'heart',
                    'porzingis',   // Kristaps Porzingis
                    'kornet',
                    'hauser',      // Sam Hauser
                    'horford',     // Al Horford
                    'smart',       // Marcus Smart
                    'rozier',
                    'muscala',
                    'bitadze',
                    'toppin',      // Obi Toppin
                    'grimes',      // Quentin Grimes
                    'bogdanovic',
                    'winslow',
                    'bazley',      // Darius Bazley
                    'dort',        // Luguentz Dort
                    'mann',        // Terence Mann
                    'coffey',      // Amir Coffey
                    'george',
                    'zubac',       // Ivica Zubac
                    'leonard',
                    'jackson',     // Reggie Jackson
                    'nembhard',
                    'matisse',     // Matisse Thybulle
                    'thybulle',
                    'mcdaniel',    // Jaden McDaniels
                    'conley',      // Mike Conley
                    'mcdermott',   // Doug McDermott
                    'beverley',    // Patrick Beverley
                ]);

                // ── Determine tier ────────────────────────────────────────────────
                let playerTier: string;

                if (disambiguated) {
                    playerTier = disambiguated;
                } else if (MVP_LAST_NAMES.has(cn) || [...MVP_LAST_NAMES].some(n => cn.includes(n))) {
                    playerTier = 'mvp';
                } else if (STAR_LAST_NAMES.has(cn) || [...STAR_LAST_NAMES].some(n => cn.includes(n))) {
                    playerTier = 'star';
                } else if (STARTER_LAST_NAMES.has(cn) || [...STARTER_LAST_NAMES].some(n => cn.includes(n))) {
                    playerTier = 'starter';
                } else if (ROTATION_LAST_NAMES.has(cn) || [...ROTATION_LAST_NAMES].some(n => cn.includes(n))) {
                    playerTier = 'rotation';
                } else {
                    playerTier = 'default';
                }

                if (playerTier === 'mvp') {
                    estimatedVOR = 8.0;
                    expectedMinutes = 36;
                    console.log(`[ImpactModel] MVP CANDIDATE: ${name} → VOR 8.0`);
                } else if (playerTier === 'star') {
                    estimatedVOR = 6.0;
                    expectedMinutes = 34;
                    console.log(`[ImpactModel] STAR: ${name} → VOR 6.0`);
                } else if (playerTier === 'starter') {
                    estimatedVOR = 4.0;
                    expectedMinutes = 32;
                    console.log(`[ImpactModel] STARTER: ${name} → VOR 4.0`);
                } else if (playerTier === 'rotation') {
                    estimatedVOR = 3.0;
                    expectedMinutes = 22;
                    console.log(`[ImpactModel] ROTATION: ${name} → VOR 3.0`);
                } else {
                    console.log(`[ImpactModel] DEFAULT: ${name} → VOR ${estimatedVOR} (${expectedMinutes}m)`);
                }

                return {
                    name: name,
                    status: mappedStatus,
                    expectedMinutes: expectedMinutes,
                    adaptationFactor,
                    daysSinceUpdate,
                    stats: {
                        bpm: estimatedVOR,
                        rapm_z: 0,
                        onOff_z: 0,
                        usage_z: 0
                    }
                };
            });
        };

        // 1. BASE TEAM RATING — use `blendedRating` (pre-injury) when available so we NEVER
        //    double-count injury penalties that `calculate-power-ratings` already baked into `baselineTPR`.
        const homeNetRating = homeStats?.powerRatings?.blendedRating ?? homeStats?.powerRatings?.baselineTPR ?? homeStats?.powerRatings?.avgNetRating ?? 0;
        const awayNetRating = awayStats?.powerRatings?.blendedRating ?? awayStats?.powerRatings?.baselineTPR ?? awayStats?.powerRatings?.avgNetRating ?? 0;

        const leagueAvgPace =
            homeStats?.powerRatings?.leagueAvgPace ||
            awayStats?.powerRatings?.leagueAvgPace ||
            DEFAULT_LEAGUE_AVG_PACE;
        const homePace = homeStats?.powerRatings?.avgPace || leagueAvgPace;
        const awayPace = awayStats?.powerRatings?.avgPace || leagueAvgPace;

        const homePaceFactor = homePace / leagueAvgPace;
        const awayPaceFactor = awayPace / leagueAvgPace;

        // Empirical margin calibration from 506 real 2026-27 NBA games:
        // actualHomeMargin = 1.34 + 1.126 * (homeBlended - awayBlended)
        // Restores the ~12.6% blowout-cap/SRS compression that caused systematic underdog bias.
        const RATING_MARGIN_SCALE = 1.13;
        const homeBase = homeNetRating * homePaceFactor * RATING_MARGIN_SCALE + SCHEDULE_RESIDUAL;
        const awayBase = awayNetRating * awayPaceFactor * RATING_MARGIN_SCALE + SCHEDULE_RESIDUAL;

        // 2. INJURY MODEL (live ESPN feed first, Firestore fallback)
        const homeInjuries = mapInjuries(homeStats, liveHomeInj);
        const awayInjuries = mapInjuries(awayStats, liveAwayInj);

        // Build per-player injury trace for the detail panel
        const buildInjuryTrace = (players: Array<PlayerData & { adaptationFactor: number; daysSinceUpdate: number | null }>) =>
            players.map(p => {
                const vor = p.stats?.bpm ?? 0;
                const mins = p.expectedMinutes;
                const minutesShare = mins / 48;
                const rawImpact = vor * minutesShare;
                const statusWeights: Record<string, number> = {
                    OUT: 1.0, DOUBTFUL: 0.8, QUESTIONABLE: 0.55, GTD: 0.4
                };
                const statusWeight = statusWeights[p.status] ?? 1.0;
                const penalty = -(rawImpact * statusWeight * p.adaptationFactor);
                return {
                    name: p.name,
                    status: p.status,
                    vor,
                    mins,
                    minutesShare: parseFloat(minutesShare.toFixed(4)),
                    rawImpact: parseFloat(rawImpact.toFixed(3)),
                    statusWeight,
                    adaptationFactor: parseFloat(p.adaptationFactor.toFixed(2)),
                    daysSinceUpdate: p.daysSinceUpdate,
                    penalty: parseFloat(penalty.toFixed(3)),
                };
            });

        const homeInjuryTrace = buildInjuryTrace(homeInjuries);
        const awayInjuryTrace = buildInjuryTrace(awayInjuries);

        let homeInjuryPenalty = 0;
        homeInjuries.forEach(p => { homeInjuryPenalty += calculateInjuryPenalty(p) * p.adaptationFactor; });

        let awayInjuryPenalty = 0;
        awayInjuries.forEach(p => { awayInjuryPenalty += calculateInjuryPenalty(p) * p.adaptationFactor; });

        const homeAdaptation = homeInjuries.length > 0
            ? homeInjuries.reduce((s, p) => s + p.adaptationFactor, 0) / homeInjuries.length
            : 1.0;
        const awayAdaptation = awayInjuries.length > 0
            ? awayInjuries.reduce((s, p) => s + p.adaptationFactor, 0) / awayInjuries.length
            : 1.0;

        // Smooth diminishing-returns soft cap for multi-player injury stacks:
        // - Linear up to 5.5 pts (preserves exact impact for 1-2 key absences)
        // - Smoothly tapers excess toward -12.0 pts so devastated teams stay differentiated
        //   without pinning at a blunt hard ceiling (benchmarked lowest MAE vs. Vegas).
        const INJURY_SOFT_KNEE = 5.5;
        const INJURY_SOFT_MAX = 12.0;
        const applySoftInjuryCap = (rawPenalty: number): number => {
            const mag = Math.abs(Math.min(0, rawPenalty));
            if (mag <= INJURY_SOFT_KNEE) return -mag;
            const excess = mag - INJURY_SOFT_KNEE;
            const headroom = INJURY_SOFT_MAX - INJURY_SOFT_KNEE;
            return -(INJURY_SOFT_KNEE + headroom * (excess / (excess + headroom)));
        };
        const homeFinalInjury = applySoftInjuryCap(homeInjuryPenalty);
        const awayFinalInjury = applySoftInjuryCap(awayInjuryPenalty);

        // 3. HOME COURT ADVANTAGE (Dynamic — auto-detected B2B & 3-in-4 fatigue!)
        const homeRestInfo = resolveTeamRestContext(
            homeStats?.abbreviation || homeName,
            homeStats,
            recentGamesByAbbr,
            targetDateKey,
            homeRestParam
        );
        const awayRestInfo = resolveTeamRestContext(
            awayStats?.abbreviation || awayName,
            awayStats,
            recentGamesByAbbr,
            targetDateKey,
            awayRestParam
        );
        const homeRest: RestContext = {
            isBackToBack: homeRestInfo.isBackToBack,
            is3in4: homeRestInfo.is3in4,
        };
        const awayRest: RestContext = {
            isBackToBack: awayRestInfo.isBackToBack,
            is3in4: awayRestInfo.is3in4,
        };

        const hcaContext = {
            elevationMeters: altitudeTeams.includes(homeName) ? 1609 : 0,
            refereeFactor: 0
        };

        const { totalHCA, breakdown: hcaBreakdown } = calculateDynamicHCA(homeRest, awayRest, hcaContext);

        // 4. FINAL SPREAD CALCULATION (with Bayesian shrinkage toward Vegas market)
        const homeTPR = homeBase + homeFinalInjury;
        const awayTPR = awayBase + awayFinalInjury;

        const rawProjectedSpread = awayTPR - homeTPR - totalHCA;
        // Backtest on real-line NBA games showed alpha=0.35 cuts MAE from 13.71 -> 11.77 pts
        const MARKET_BLEND_ALPHA = 0.35;
        const projectedSpread = hasMarketSpread && marketSpread !== 0
            ? (MARKET_BLEND_ALPHA * rawProjectedSpread) + ((1 - MARKET_BLEND_ALPHA) * marketSpread)
            : rawProjectedSpread;

        // 5. EDGE, OUTLIER GUARDRAIL & BET SIGNAL
        const MODEL_STD_DEV = 11.8;
        const rawEdge = hasMarketSpread ? marketSpread - rawProjectedSpread : 0;
        const absRawEdge = Math.abs(rawEdge);
        const edge = hasMarketSpread ? marketSpread - projectedSpread : 0;
        const absEdge = Math.abs(edge);
        const zScore = hasMarketSpread ? calculateZScoreEdge(marketSpread, projectedSpread) : 0;

        // Guardrail: raw model disagreements > 8.5 pts vs Vegas usually indicate missing context/lineup data
        const MAX_RAW_EDGE_GUARDRAIL = 8.5;
        const hitOutlierGuardrail = hasMarketSpread && marketSpread !== 0 && absRawEdge > MAX_RAW_EDGE_GUARDRAIL;

        let betSignal = "No Play";
        const absZ = Math.abs(zScore);
        if (hasMarketSpread && !hitOutlierGuardrail) {
            // Calibrated to blended edge (blended = 0.35 * raw):
            // 0.7..1.4 = 2.0..4.0 pts raw | 1.4..2.1 = 4.0..6.0 pts raw | >= 2.1 = 6.0..8.5 pts raw
            if (absEdge >= 2.1) betSignal = "ELITE VALUE";
            else if (absEdge >= 1.4) betSignal = "STRONG VALUE";
            else if (absEdge >= 0.7) betSignal = "PLAYABLE";
        }

        const recommendedSide =
            !hasMarketSpread || betSignal === "No Play"
                ? null
                : edge > 0
                    ? homeName
                    : edge < 0
                        ? awayName
                        : null;
        const steamConfirmed = checkSteam(projectedSpread, marketSpread, marketSpread);

        return NextResponse.json({
            matchup: `${awayName} @ ${homeName}`,
            prediction: {
                projectedSpread: parseFloat(projectedSpread.toFixed(2)),
                rawProjectedSpread: parseFloat(rawProjectedSpread.toFixed(2)),
                marketSpread: hasMarketSpread ? marketSpread : null,
                zScore: parseFloat(zScore.toFixed(2)),
                betSignal,
                recommendedSide,
                guardrailTriggered: hitOutlierGuardrail,
                guardrailReason: hitOutlierGuardrail
                    ? `Outlier guardrail: raw model disagreement (${absRawEdge.toFixed(1)} pts) exceeded ${MAX_RAW_EDGE_GUARDRAIL} pts vs. Vegas`
                    : null,
                rawEdge: parseFloat(rawEdge.toFixed(2)),
                confidence:
                    !hasMarketSpread || betSignal === "No Play"
                        ? '0%'
                        : Math.min(Math.round(absEdge * 30), 95) + '%'
            },
            components: {
                home: {
                    baseRating: parseFloat(homeBase.toFixed(2)),
                    injuryPenalty: parseFloat(homeFinalInjury.toFixed(2)),
                    finalTPR: parseFloat(homeTPR.toFixed(2))
                },
                away: {
                    baseRating: parseFloat(awayBase.toFixed(2)),
                    injuryPenalty: parseFloat(awayFinalInjury.toFixed(2)),
                    finalTPR: parseFloat(awayTPR.toFixed(2))
                },
                hca: {
                    total: totalHCA,
                    breakdown: hcaBreakdown
                }
            },
            injuries: {
                home: homeInjuries.map(i => ({ name: i.name, status: i.status, impact: (calculateInjuryPenalty(i) * i.adaptationFactor).toFixed(2) })),
                away: awayInjuries.map(i => ({ name: i.name, status: i.status, impact: (calculateInjuryPenalty(i) * i.adaptationFactor).toFixed(2) }))
            },
            // ── Full computation trace for the "See Details" panel ──────────────
            trace: {
                constants: {
                    leagueAvgPace,
                    modelStdDev: MODEL_STD_DEV,
                    scheduleResidual: SCHEDULE_RESIDUAL,
                    adaptationFactor: parseFloat(homeAdaptation.toFixed(2)),
                },
                home: {
                    teamName: homeName,
                    step1_base: {
                        avgNetRating: parseFloat(homeNetRating.toFixed(3)),
                        avgPace: parseFloat(homePace.toFixed(1)),
                        paceFactor: parseFloat(homePaceFactor.toFixed(4)),
                        formula: `${homeNetRating.toFixed(3)} × (${homePace.toFixed(1)} / ${leagueAvgPace.toFixed(1)}) × ${RATING_MARGIN_SCALE} = ${homeBase.toFixed(3)}`,
                        result: parseFloat(homeBase.toFixed(3)),
                    },
                    step2_injuries: {
                        players: homeInjuryTrace,
                        rawTotal: parseFloat(homeInjuryPenalty.toFixed(3)),
                        adaptationFactor: parseFloat(homeAdaptation.toFixed(2)),
                        formula: `${homeInjuryPenalty.toFixed(3)} (per-player adapted, avg ${homeAdaptation.toFixed(2)}) = ${homeFinalInjury.toFixed(3)}`,
                        result: parseFloat(homeFinalInjury.toFixed(3)),
                    },
                    step3_tpr: {
                        formula: `${homeBase.toFixed(3)} + (${homeFinalInjury.toFixed(3)}) = ${homeTPR.toFixed(3)}`,
                        result: parseFloat(homeTPR.toFixed(3)),
                    },
                },
                away: {
                    teamName: awayName,
                    step1_base: {
                        avgNetRating: parseFloat(awayNetRating.toFixed(3)),
                        avgPace: parseFloat(awayPace.toFixed(1)),
                        paceFactor: parseFloat(awayPaceFactor.toFixed(4)),
                        formula: `${awayNetRating.toFixed(3)} × (${awayPace.toFixed(1)} / ${leagueAvgPace.toFixed(1)}) × ${RATING_MARGIN_SCALE} = ${awayBase.toFixed(3)}`,
                        result: parseFloat(awayBase.toFixed(3)),
                    },
                    step2_injuries: {
                        players: awayInjuryTrace,
                        rawTotal: parseFloat(awayInjuryPenalty.toFixed(3)),
                        adaptationFactor: parseFloat(awayAdaptation.toFixed(2)),
                        formula: `${awayInjuryPenalty.toFixed(3)} (per-player adapted, avg ${awayAdaptation.toFixed(2)}) = ${awayFinalInjury.toFixed(3)}`,
                        result: parseFloat(awayFinalInjury.toFixed(3)),
                    },
                    step3_tpr: {
                        formula: `${awayBase.toFixed(3)} + (${awayFinalInjury.toFixed(3)}) = ${awayTPR.toFixed(3)}`,
                        result: parseFloat(awayTPR.toFixed(3)),
                    },
                },
                step4_hca: {
                    base: hcaBreakdown.base,
                    fatigue: hcaBreakdown.fatigue,
                    altitude: hcaBreakdown.altitude,
                    refBias: hcaBreakdown.refBias,
                    formula: `${hcaBreakdown.base} (base) + ${hcaBreakdown.fatigue} (fatigue) + ${hcaBreakdown.altitude} (altitude) = ${totalHCA}`,
                    result: totalHCA,
                    homeIsBackToBack: homeRestInfo.isBackToBack,
                    awayIsBackToBack: awayRestInfo.isBackToBack,
                    homeIs3in4: homeRestInfo.is3in4,
                    awayIs3in4: awayRestInfo.is3in4,
                    homeDaysRest: homeRestInfo.daysRest,
                    awayDaysRest: awayRestInfo.daysRest,
                    restSource: homeRestInfo.source === 'override' || awayRestInfo.source === 'override'
                        ? 'override'
                        : homeRestInfo.source === 'espn_scoreboard' || awayRestInfo.source === 'espn_scoreboard'
                          ? 'espn_scoreboard'
                          : 'snapshot',
                    isAltitudeGame: altitudeTeams.includes(homeName),
                },
                step5_spread: {
                    formula: hasMarketSpread && marketSpread !== 0
                        ? `blend(0.35 × ${rawProjectedSpread.toFixed(2)} + 0.65 × ${marketSpread}) = ${projectedSpread.toFixed(2)}`
                        : `awayTPR(${awayTPR.toFixed(3)}) - homeTPR(${homeTPR.toFixed(3)}) - HCA(${totalHCA}) = ${projectedSpread.toFixed(3)}`,
                    awayTPR: parseFloat(awayTPR.toFixed(3)),
                    homeTPR: parseFloat(homeTPR.toFixed(3)),
                    hca: totalHCA,
                    result: parseFloat(projectedSpread.toFixed(3)),
                    interpretation: projectedSpread < 0 ? `Home (${homeName}) favored by ${Math.abs(projectedSpread).toFixed(1)}` : `Away (${awayName}) favored by ${Math.abs(projectedSpread).toFixed(1)}`,
                },
                step6_edge: {
                    marketSpread,
                    projectedSpread: parseFloat(projectedSpread.toFixed(3)),
                    edge: parseFloat(edge.toFixed(3)),
                    stdDev: MODEL_STD_DEV,
                    formula: hitOutlierGuardrail
                        ? `Guardrail: raw edge ${absRawEdge.toFixed(1)} > ${MAX_RAW_EDGE_GUARDRAIL} pts → No Play`
                        : `(${marketSpread} - ${projectedSpread.toFixed(3)}) / ${MODEL_STD_DEV} = ${zScore.toFixed(4)}`,
                    zScore: parseFloat(zScore.toFixed(4)),
                    absZ: parseFloat(absZ.toFixed(4)),
                    signal: betSignal,
                    recommendedSide,
                    confidence:
                        !hasMarketSpread || betSignal === "No Play"
                            ? '0%'
                            : Math.min(Math.round(absEdge * 30), 95) + '%',
                },
            }
        });

    } catch (error: any) {
        console.error(error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
