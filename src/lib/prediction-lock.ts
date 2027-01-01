import { normalizeTeamName } from '@/lib/team-names';

export interface InjurySnapshotItem {
  team: string;
  name: string;
  status: string;
  impact?: number;
}

export type PickStage = 'early_look' | 'official';

export interface PickHistoryEntry {
  pick: string | null;
  marketSpread: number | null;
  stage: PickStage;
  reason: 'initial' | 'promoted_official' | 'injury_update';
  note?: string;
  at: string;
}

const KEY_INJURY_PATTERNS = /\b(out|doubtful|inactive|injured reserve|ir|suspend)/i;
const QUESTIONABLE_PATTERNS = /\b(questionable|gtd|game[- ]time|day[- ]to[- ]day)\b/i;
const MIN_SIGNIFICANT_INJURY_IMPACT = 0.75; // Ignore sub-0.75 pt bench scratches for flip triggers

/**
 * Strip trailing betting spreads like "+0.5", "-3.5", or "PK" from legacy recommendedSide strings.
 * Also maps raw spread-only strings back to the matching home/away team when possible.
 */
export function extractTeamNameFromPick(
  rawPick: string | null | undefined,
  homeTeam?: string | null,
  awayTeam?: string | null
): string {
  const cleaned = String(rawPick || '')
    .trim()
    .replace(/\s+(?:[+-]\d+(?:\.\d+)?|PK|EVEN|0)$/i, '')
    .trim();

  if (!cleaned || /^(?:[+-]?\d+(?:\.\d+)?|PK|EVEN|NO PLAY|PASS|NONE)$/i.test(cleaned)) {
    return '';
  }

  if (homeTeam && awayTeam) {
    const cNorm = normalizeTeamName(cleaned).toLowerCase();
    const hNorm = normalizeTeamName(homeTeam).toLowerCase();
    const aNorm = normalizeTeamName(awayTeam).toLowerCase();
    if (cNorm === hNorm || hNorm.includes(cNorm) || cNorm.includes(hNorm)) return homeTeam;
    if (cNorm === aNorm || aNorm.includes(cNorm) || cNorm.includes(aNorm)) return awayTeam;
  }

  return cleaned;
}

export function isPickSpreadOnly(rawPick: string | null | undefined): boolean {
  const s = String(rawPick || '').trim();
  return !s || /^[+-]?\d+(?:\.\d+)?$/.test(s);
}

/**
 * Normalize soccer & US pro club names for compact Track Record / badge display.
 * Prevents "Manchester United" & "Newcastle United" both collapsing to "United",
 * or "Ipswich Town" collapsing to "Town".
 */
export function formatPickDisplayTeam(fullName: string | null | undefined, sport?: string | null): string {
  const raw = String(fullName || '').trim();
  if (!raw) return '';

  const s = (sport || '').toUpperCase();
  const lower = raw.toLowerCase();

  // Explicit club mappings for soccer & tricky multi-word US names
  const exactMap: Record<string, string> = {
    'manchester united': 'Man Utd',
    'manchester city': 'Man City',
    'newcastle united': 'Newcastle',
    'newcastle': 'Newcastle',
    'west ham united': 'West Ham',
    'west ham': 'West Ham',
    'leeds united': 'Leeds',
    'ipswich town': 'Ipswich',
    'coventry city': 'Coventry',
    'leicester city': 'Leicester',
    'crystal palace': 'Crystal Palace',
    'nottingham forest': 'Nottm Forest',
    'aston villa': 'Aston Villa',
    'tottenham hotspur': 'Tottenham',
    'wolverhampton wanderers': 'Wolves',
    'brighton & hove albion': 'Brighton',
    'brighton and hove albion': 'Brighton',
    'afc bournemouth': 'Bournemouth',
    'sheffield united': 'Sheffield Utd',
    'real madrid': 'Real Madrid',
    'atletico madrid': 'Atletico',
    'atlético madrid': 'Atletico',
    'paris saint-germain': 'PSG',
    'borussia dortmund': 'Dortmund',
    'bayer leverkusen': 'Leverkusen',
    'inter milan': 'Inter',
    'ac milan': 'AC Milan',
    'bayern munich': 'Bayern',
    'rb leipzig': 'Leipzig',
    'sporting cp': 'Sporting CP',
    'club brugge': 'Club Brugge',
    'psv eindhoven': 'PSV',
  };
  if (exactMap[lower]) return exactMap[lower];

  if (s === 'EPL' || s === 'UCL' || s === 'LALIGA' || s === 'BUNDESLIGA' || s === 'SERIE A' || s === 'LIGUE 1') {
    return raw
      .replace(/^AFC\s+/i, '')
      .replace(/\s+(FC|AFC|CF|SC|AC)$/i, '')
      .trim();
  }

  if (raw.includes('Red Sox')) return 'Red Sox';
  if (raw.includes('White Sox')) return 'White Sox';
  if (raw.includes('Blue Jays')) return 'Blue Jays';
  if (raw.includes('Trail Blazers')) return 'Trail Blazers';
  if (raw.includes('Golden Knights')) return 'Golden Knights';
  if (raw.includes('Diamondbacks')) return 'D-Backs';

  const parts = raw.split(/\s+/).filter(Boolean);
  return parts[parts.length - 1] || raw;
}

/**
 * Extract sorted key (Out/Doubtful/IR/Suspended) injuries from prediction or live-injuries payloads.
 */
export function buildInjurySnapshot(
  injuriesInput:
    | { home?: any[]; away?: any[] }
    | null
    | undefined,
  homeTeam?: string,
  awayTeam?: string
): InjurySnapshotItem[] {
  if (!injuriesInput) return [];
  const items: InjurySnapshotItem[] = [];

  const pushSide = (list: any[] | undefined, teamLabel: string) => {
    if (!Array.isArray(list)) return;
    for (const inj of list) {
      const name = String(inj?.name || '').trim();
      const status = String(inj?.status || inj?.impact || '').trim();
      if (!name || !KEY_INJURY_PATTERNS.test(status)) continue;

      // When numeric point impact is supplied (e.g. NBA model), ignore minor bench scratches
      const numericImpact = inj?.impact !== undefined && inj?.impact !== null && inj?.impact !== ''
        ? Number(inj.impact)
        : NaN;
      if (Number.isFinite(numericImpact) && Math.abs(numericImpact) < MIN_SIGNIFICANT_INJURY_IMPACT) {
        continue;
      }

      items.push({
        team: teamLabel,
        name,
        status: status.toLowerCase().includes('out')
          ? 'Out'
          : status.toLowerCase().includes('doubt')
            ? 'Doubtful'
            : status.toLowerCase().includes('suspend')
              ? 'Suspended'
              : 'IR',
        ...(Number.isFinite(numericImpact) ? { impact: Number(numericImpact.toFixed(2)) } : {}),
      });
    }
  };

  pushSide(injuriesInput.away, awayTeam || 'AWAY');
  pushSide(injuriesInput.home, homeTeam || 'HOME');

  items.sort((a, b) =>
    `${a.team}|${a.name}|${a.status}`.localeCompare(`${b.team}|${b.name}|${b.status}`)
  );

  // Deduplicate identical entries
  const seen = new Set<string>();
  return items.filter(it => {
    const key = `${it.team.toLowerCase()}|${it.name.toLowerCase()}|${it.status.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildInjuryFingerprint(snapshot: InjurySnapshotItem[]): string {
  if (!snapshot || snapshot.length === 0) return 'none';
  return snapshot
    .map(i => `${i.name.toLowerCase().replace(/[^a-z0-9]/g, '')}:${i.status.toLowerCase()}`)
    .sort()
    .join('|');
}

/**
 * Extract notable Questionable / GTD players so Early Look cards can warn users
 * before official slate lock without triggering false pick flips.
 */
export function extractQuestionablePlayers(
  injuriesInput:
    | { home?: any[]; away?: any[] }
    | null
    | undefined
): string[] {
  if (!injuriesInput) return [];
  const names: string[] = [];
  const seen = new Set<string>();

  const pushSide = (list: any[] | undefined) => {
    if (!Array.isArray(list)) return;
    for (const inj of list) {
      const name = String(inj?.name || '').trim();
      const status = String(inj?.status || '').trim();
      if (!name || !QUESTIONABLE_PATTERNS.test(status)) continue;
      const numericImpact = inj?.impact !== undefined && inj?.impact !== null && inj?.impact !== ''
        ? Number(inj.impact)
        : NaN;
      if (Number.isFinite(numericImpact) && Math.abs(numericImpact) < MIN_SIGNIFICANT_INJURY_IMPACT) {
        continue;
      }
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        names.push(name);
      }
    }
  };

  pushSide(injuriesInput.away);
  pushSide(injuriesInput.home);
  return names.slice(0, 4);
}

export function describeInjuryChange(
  previous: InjurySnapshotItem[] | undefined | null,
  current: InjurySnapshotItem[]
): string {
  const prevMap = new Map(
    (previous || []).map(i => [i.name.toLowerCase(), i])
  );
  const currMap = new Map(
    current.map(i => [i.name.toLowerCase(), i])
  );

  const newlyOut: string[] = [];
  const cleared: string[] = [];

  for (const [key, item] of currMap.entries()) {
    const prev = prevMap.get(key);
    if (!prev || prev.status !== item.status) {
      newlyOut.push(`${item.name} (${item.status})`);
    }
  }
  for (const [key, item] of prevMap.entries()) {
    if (!currMap.has(key)) {
      cleared.push(`${item.name} (cleared)`);
    }
  }

  const parts = [...newlyOut.slice(0, 2), ...cleared.slice(0, 1)];
  return parts.length > 0 ? parts.join(', ') : 'Key injury report changed';
}

export interface MergePredictionResult {
  record: Record<string, any>;
  keptLockedPick: boolean;
  changedDueToInjury: boolean;
  promotedToOfficial?: boolean;
}

function appendPickHistory(
  existingHistory: any,
  entry: PickHistoryEntry
): PickHistoryEntry[] {
  const base: PickHistoryEntry[] = Array.isArray(existingHistory) ? [...existingHistory] : [];
  base.push(entry);
  return base.slice(-8);
}

/**
 * Two-tier sticky-pick policy (Early Look -> Official):
 * - Early Look picks are labeled `pickStage: 'early_look'` so users know injury reports
 *   are still pending (with `questionablePlayers` surfaced).
 * - At the fixed T-3h slate anchor, picks promote to `pickStage: 'official'` and lock
 *   `officialLockedAt`.
 * - Once a pick is locked, keep it intact unless a significant key injury fingerprint
 *   changed (recording `previousPick`, `pickChangedReason: 'injury_update'`,
 *   `pickChangeNote`, and `pickHistory`).
 */
export function mergePredictionWithLock(
  existing: Record<string, any> | null | undefined,
  incoming: Record<string, any>,
  nowIso: string = new Date().toISOString()
): MergePredictionResult {
  const incomingPick = extractTeamNameFromPick(
    incoming.recommendedSide,
    incoming.homeTeam,
    incoming.awayTeam
  );
  const incomingStage: PickStage =
    incoming.pickStage === 'early_look' ? 'early_look' : 'official';
  const incomingSnapshot: InjurySnapshotItem[] = Array.isArray(incoming.injurySnapshot)
    ? incoming.injurySnapshot
    : [];
  const incomingFingerprint =
    typeof incoming.injuryFingerprint === 'string'
      ? incoming.injuryFingerprint
      : incomingSnapshot.length > 0
        ? buildInjuryFingerprint(incomingSnapshot)
        : undefined;
  const incomingQuestionable: string[] = Array.isArray(incoming.questionablePlayers)
    ? incoming.questionablePlayers
    : [];

  // Brand-new prediction: establish the initial pick (Early Look or Official)
  if (!existing) {
    const initialHistory = appendPickHistory([], {
      pick: incomingPick || null,
      marketSpread: incoming.marketSpread ?? null,
      stage: incomingStage,
      reason: 'initial',
      at: nowIso,
    });
    return {
      record: {
        ...incoming,
        recommendedSide: incomingPick || incoming.recommendedSide || null,
        initialPick: incomingPick || null,
        initialMarketSpread: incoming.marketSpread ?? null,
        initialPickedAt: nowIso,
        pickStage: incomingStage,
        officialLockedAt: incomingStage === 'official' ? nowIso : null,
        hasQuestionableInjuries: incomingQuestionable.length > 0,
        questionablePlayers: incomingQuestionable,
        pickHistory: initialHistory,
        ...(incomingFingerprint !== undefined
          ? { injuryFingerprint: incomingFingerprint, injurySnapshot: incomingSnapshot }
          : {}),
        updatedAt: nowIso,
      },
      keptLockedPick: false,
      changedDueToInjury: false,
      promotedToOfficial: incomingStage === 'official',
    };
  }

  // Already graded — never mutate historical graded outcome or pick
  if (existing.status === 'graded') {
    return {
      record: existing,
      keptLockedPick: true,
      changedDueToInjury: false,
    };
  }

  const existingPick = extractTeamNameFromPick(
    existing.recommendedSide,
    existing.homeTeam || incoming.homeTeam,
    existing.awayTeam || incoming.awayTeam
  );
  const existingStage: PickStage =
    existing.pickStage === 'early_look' ? 'early_look' : 'official';
  const promotedToOfficial = existingStage === 'early_look' && incomingStage === 'official';
  const nextStage: PickStage =
    existingStage === 'official' || incomingStage === 'official' ? 'official' : 'early_look';
  const nextOfficialLockedAt =
    existing.officialLockedAt || (nextStage === 'official' ? nowIso : null);

  // If already frozen inside lock window, keep pick (including No Play) and closing line completely intact
  if (existing.isFrozen === true) {
    return {
      record: {
        ...existing,
        id: existing.id || incoming.id,
        gameId: existing.gameId || incoming.gameId,
        recommendedSide: existingPick || null,
        updatedAt: nowIso,
      },
      keptLockedPick: true,
      changedDueToInjury: false,
    };
  }

  // Once a game has tipped off / kicked off, never mutate its prediction or turn a No Play into a play
  const startTimeRef = existing.startTime || incoming.startTime;
  const startMs = startTimeRef ? new Date(startTimeRef).getTime() : NaN;
  const nowMs = new Date(nowIso).getTime();
  if (Number.isFinite(startMs) && Number.isFinite(nowMs) && startMs <= nowMs) {
    return {
      record: {
        ...existing,
        id: existing.id || incoming.id,
        gameId: existing.gameId || incoming.gameId,
        recommendedSide: existingPick || null,
        pickStage: existing.pickStage || 'official',
        isFrozen: true,
        frozenAt: existing.frozenAt || nowIso,
        updatedAt: nowIso,
      },
      keptLockedPick: true,
      changedDueToInjury: false,
    };
  }

  // Determine whether key injury status changed since existing prediction was stored
  const hasComparableInjuries =
    typeof existing.injuryFingerprint === 'string' &&
    typeof incomingFingerprint === 'string';
  const injuryChanged =
    hasComparableInjuries && existing.injuryFingerprint !== incomingFingerprint;

  // If there is already a locked pick:
  if (existingPick) {
    // No key injury update -> STICK to the original pick (and promote Early Look -> Official if in slate window!)
    if (!injuryChanged) {
      const history = promotedToOfficial
        ? appendPickHistory(existing.pickHistory, {
            pick: existingPick,
            marketSpread: existing.marketSpread ?? incoming.marketSpread ?? null,
            stage: 'official',
            reason: 'promoted_official',
            note: 'Confirmed official at slate lock (no key injury changes)',
            at: nowIso,
          })
        : Array.isArray(existing.pickHistory)
          ? existing.pickHistory
          : undefined;
      return {
        record: {
          ...existing,
          id: existing.id || incoming.id,
          gameId: existing.gameId || incoming.gameId,
          sport: existing.sport || incoming.sport,
          homeTeam: existing.homeTeam || incoming.homeTeam,
          awayTeam: existing.awayTeam || incoming.awayTeam,
          startTime: incoming.startTime || existing.startTime,
          recommendedSide: existingPick,
          initialPick: existing.initialPick || existingPick,
          initialMarketSpread: existing.initialMarketSpread ?? existing.marketSpread ?? incoming.marketSpread,
          initialPickedAt: existing.initialPickedAt || existing.snapshotTime || nowIso,
          pickStage: nextStage,
          officialLockedAt: nextOfficialLockedAt,
          hasQuestionableInjuries: incomingQuestionable.length > 0,
          questionablePlayers: incomingQuestionable,
          ...(history ? { pickHistory: history } : {}),
          // Keep existing pick/signal/projection locked; record injury baseline if newly available
          ...(existing.injuryFingerprint === undefined && incomingFingerprint !== undefined
            ? { injuryFingerprint: incomingFingerprint, injurySnapshot: incomingSnapshot }
            : {}),
          isFrozen: Boolean(existing.isFrozen || incoming.isFrozen),
          frozenAt: existing.frozenAt || (incoming.isFrozen ? nowIso : null),
          updatedAt: nowIso,
        },
        keptLockedPick: true,
        changedDueToInjury: false,
        promotedToOfficial,
      };
    }

    // Injury report changed! Check if the model flipped teams OR downgraded to No Play
    const flipped = Boolean(
      incomingPick &&
        normalizeTeamName(incomingPick).toLowerCase() !==
          normalizeTeamName(existingPick).toLowerCase()
    );
    const downgradedToNoPlay = !incomingPick;

    if (flipped || downgradedToNoPlay) {
      const detail = describeInjuryChange(existing.injurySnapshot, incomingSnapshot);
      const pickChangeNote = downgradedToNoPlay
        ? `Injury update: ${detail} (downgraded from ${existingPick} to No Play)`
        : `Injury update: ${detail} (switched from ${existingPick})`;
      const history = appendPickHistory(existing.pickHistory, {
        pick: incomingPick || null,
        marketSpread: incoming.marketSpread ?? null,
        stage: nextStage,
        reason: 'injury_update',
        note: pickChangeNote,
        at: nowIso,
      });
      return {
        record: {
          ...existing,
          ...incoming,
          id: existing.id || incoming.id,
          gameId: existing.gameId || incoming.gameId,
          recommendedSide: incomingPick || null,
          betSignal: downgradedToNoPlay ? 'No Play' : incoming.betSignal,
          signal: downgradedToNoPlay ? 'No Play' : incoming.signal || incoming.betSignal,
          previousPick: existingPick,
          initialPick: existing.initialPick || existingPick,
          initialMarketSpread: existing.initialMarketSpread ?? existing.marketSpread,
          initialPickedAt: existing.initialPickedAt || existing.snapshotTime || nowIso,
          pickStage: nextStage,
          officialLockedAt: nextOfficialLockedAt,
          hasQuestionableInjuries: incomingQuestionable.length > 0,
          questionablePlayers: incomingQuestionable,
          pickHistory: history,
          pickChangedReason: 'injury_update',
          pickChangeNote,
          injuryChangedAt: nowIso,
          injuryFingerprint: incomingFingerprint,
          injurySnapshot: incomingSnapshot,
          updatedAt: nowIso,
        },
        keptLockedPick: false,
        changedDueToInjury: true,
        promotedToOfficial,
      };
    }

    // Injury changed, pick stayed the same -> keep pick, promote if applicable, refresh baseline fingerprint
    const history = promotedToOfficial
      ? appendPickHistory(existing.pickHistory, {
          pick: existingPick,
          marketSpread: existing.marketSpread ?? incoming.marketSpread ?? null,
          stage: 'official',
          reason: 'promoted_official',
          note: 'Confirmed official after injury check',
          at: nowIso,
        })
      : Array.isArray(existing.pickHistory)
        ? existing.pickHistory
        : undefined;
    return {
      record: {
        ...existing,
        id: existing.id || incoming.id,
        gameId: existing.gameId || incoming.gameId,
        recommendedSide: existingPick,
        pickStage: nextStage,
        officialLockedAt: nextOfficialLockedAt,
        hasQuestionableInjuries: incomingQuestionable.length > 0,
        questionablePlayers: incomingQuestionable,
        ...(history ? { pickHistory: history } : {}),
        injuryFingerprint: incomingFingerprint,
        injurySnapshot: incomingSnapshot,
        isFrozen: Boolean(existing.isFrozen || incoming.isFrozen),
        frozenAt: existing.frozenAt || (incoming.isFrozen ? nowIso : null),
        updatedAt: nowIso,
      },
      keptLockedPick: true,
      changedDueToInjury: false,
      promotedToOfficial,
    };
  }

  // Existing doc had no valid pick yet (e.g. Early Look No Play): update cleanly
  // (promote to official if we're in the slate window, or refresh on injury change)
  const shouldRefreshNoPlay = existingStage === 'early_look' || injuryChanged;
  if (!shouldRefreshNoPlay && !promotedToOfficial) {
    return {
      record: {
        ...existing,
        id: existing.id || incoming.id,
        gameId: existing.gameId || incoming.gameId,
        recommendedSide: null,
        hasQuestionableInjuries: incomingQuestionable.length > 0,
        questionablePlayers: incomingQuestionable,
        isFrozen: Boolean(existing.isFrozen || incoming.isFrozen),
        frozenAt: existing.frozenAt || (incoming.isFrozen ? nowIso : null),
        updatedAt: nowIso,
      },
      keptLockedPick: true,
      changedDueToInjury: false,
    };
  }

  const history = appendPickHistory(existing.pickHistory, {
    pick: incomingPick || null,
    marketSpread: incoming.marketSpread ?? null,
    stage: nextStage,
    reason: injuryChanged ? 'injury_update' : promotedToOfficial ? 'promoted_official' : 'initial',
    at: nowIso,
  });

  return {
    record: {
      ...existing,
      ...incoming,
      id: existing.id || incoming.id,
      gameId: existing.gameId || incoming.gameId,
      recommendedSide: incomingPick || null,
      initialPick: incomingPick || existing.initialPick || null,
      initialPickedAt: existing.initialPickedAt || nowIso,
      pickStage: nextStage,
      officialLockedAt: nextOfficialLockedAt,
      hasQuestionableInjuries: incomingQuestionable.length > 0,
      questionablePlayers: incomingQuestionable,
      pickHistory: history,
      ...(incomingFingerprint !== undefined
        ? { injuryFingerprint: incomingFingerprint, injurySnapshot: incomingSnapshot }
        : {}),
      updatedAt: nowIso,
    },
    keptLockedPick: false,
    changedDueToInjury: Boolean(injuryChanged && incomingPick),
    promotedToOfficial,
  };
}

function getPredictionQualityScore(p: Record<string, any>): number {
  let score = 0;
  if (p.status === 'graded') score += 1000;
  if (p.isFrozen === true) score += 200;
  if (!isPickSpreadOnly(p.recommendedSide)) score += 100;
  if (p.pickChangedReason === 'injury_update') score += 20;
  if (p.id && !/^[A-Z]+_/.test(String(p.id))) score += 10; // Prefer canonical event ID over prefixed duplicates
  return score;
}

/**
 * Deduplicate prediction records by canonical game identity so duplicate docs
 * (e.g., `EPL_4017` and `4017`) never show twice in Track Record or Models.
 */
export function dedupePredictions<T extends Record<string, any>>(predictions: T[]): T[] {
  const bestByKey = new Map<string, T>();

  for (const p of predictions) {
    const sport = String(p.sport || '').toUpperCase().trim();
    const rawGameId = String(p.gameId || p.id || '').replace(/^[A-Z]+_/, '').trim();
    const hNorm = normalizeTeamName(p.homeTeam || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const aNorm = normalizeTeamName(p.awayTeam || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const dateKey = p.startTime ? String(p.startTime).slice(0, 10) : '';

    const key = rawGameId
      ? `${sport}::id::${rawGameId}`
      : `${sport}::match::${aNorm}::${hNorm}::${dateKey}`;

    const current = bestByKey.get(key);
    if (!current) {
      bestByKey.set(key, p);
      continue;
    }

    const currScore = getPredictionQualityScore(current);
    const nextScore = getPredictionQualityScore(p);
    if (nextScore > currScore) {
      bestByKey.set(key, p);
    } else if (nextScore === currScore) {
      const currTime = new Date(current.updatedAt || current.frozenAt || current.snapshotTime || 0).getTime();
      const nextTime = new Date(p.updatedAt || p.frozenAt || p.snapshotTime || 0).getTime();
      if (nextTime > currTime) {
        bestByKey.set(key, p);
      }
    }
  }

  return Array.from(bestByKey.values()).sort(
    (a, b) => new Date(b.startTime || 0).getTime() - new Date(a.startTime || 0).getTime()
  );
}

/**
 * Identify broken legacy fallback predictions objectively by data source/signature
 * (filters both wins and losses equally — never drops legitimate real-model games):
 * - NFL hardcoded ±2.5 underdog fallback rows (not produced by `predict-nfl-live`)
 * - NBA hardcoded ±3.2 underdog fallback rows (not produced by versioned live NBA model)
 * - Non-soccer rows with missing Vegas spread (`marketSpread === 0`)
 */
export function isBrokenLegacyPrediction(p: Record<string, any>): boolean {
  if (!p) return true;
  const sport = String(p.sport || '').toUpperCase().trim();
  const isSoccer = sport === 'EPL' || sport === 'UCL';
  const mkt = Number(p.marketSpread);
  const proj = Number(p.projectedSpread);

  if (!isSoccer && Number.isFinite(mkt) && mkt === 0) {
    return true;
  }

  if (Number.isFinite(mkt) && Number.isFinite(proj)) {
    const absEdge = Math.abs(mkt - proj);
    if (sport === 'NFL' && Math.abs(absEdge - 2.5) < 0.02 && p.modelSource !== 'predict-nfl-live') {
      return true;
    }
    if (sport === 'NBA' && Math.abs(absEdge - 3.2) < 0.02 && !p.modelVersion) {
      return true;
    }
  }

  return false;
}

/**
 * Fresh Track Record epoch start (12:00 AM EST on Dec 31, 2026).
 * Only games from this point forward appear on Track Record; older records remain
 * untouched in Firestore for reference.
 */
export const TRACK_RECORD_START_ISO = '2026-12-31T05:00:00.000Z';

export function filterValidModelPredictions<T extends Record<string, any>>(predictions: T[]): T[] {
  return predictions.filter(p => !isBrokenLegacyPrediction(p));
}
