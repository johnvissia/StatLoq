import { normalizePlayerName } from '@/lib/prop-utils';
import { normalizeTeamName } from '@/lib/team-names';

export interface LiveInjuryRecord {
  name: string;
  status: string;
  detail?: string;
  athleteId?: string;
}

export type PlayerInjuryLevel = 'gtd' | 'out';

export interface PlayerInjuryWarning {
  level: PlayerInjuryLevel;
  label: string;
  badgeText: string;
  status: string;
  detail?: string;
}

function normTeamKey(name: string): string {
  return normalizeTeamName(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Classifies an ESPN injury entry into a Parlay Builder warning.
 * Returns null for healthy/probable/non-injury notes (ESPN sometimes leaves
 * post-game recaps or G-League transactions under "Day-To-Day").
 */
export function classifyPlayerInjury(
  injury: Pick<LiveInjuryRecord, 'status' | 'detail'> | null | undefined
): PlayerInjuryWarning | null {
  if (!injury?.status) return null;
  const statusRaw = injury.status.trim();
  const s = statusRaw.toLowerCase();
  const d = (injury.detail || '').toLowerCase();

  // Confirmed healthy / available designations
  if (
    s.includes('active') ||
    s.includes('healthy') ||
    s.includes('available') ||
    s.includes('probable')
  ) {
    return null;
  }

  // Confirmed out / IR / suspended
  if (
    s === 'out' ||
    s.includes('inactive') ||
    s.includes('injured reserve') ||
    s === 'ir' ||
    s.includes('suspend') ||
    s.startsWith('out ')
  ) {
    return {
      level: 'out',
      label: statusRaw,
      badgeText: s.includes('suspend') ? 'Suspended' : 'Out',
      status: statusRaw,
      detail: injury.detail,
    };
  }

  // Explicit doubtful
  if (s.includes('doubtful')) {
    return {
      level: 'gtd',
      label: 'Doubtful',
      badgeText: 'GTD · Doubtful',
      status: statusRaw,
      detail: injury.detail,
    };
  }

  // Explicit questionable
  if (s.includes('questionable')) {
    return {
      level: 'gtd',
      label: 'Questionable',
      badgeText: 'GTD · Questionable',
      status: statusRaw,
      detail: injury.detail,
    };
  }

  // Explicit GTD / game-time decision
  if (s.includes('gtd') || s.includes('game-time') || s.includes('game time')) {
    return {
      level: 'gtd',
      label: 'Game-Time Decision',
      badgeText: 'GTD',
      status: statusRaw,
      detail: injury.detail,
    };
  }

  // ESPN NBA frequently tags players as "Day-To-Day" — inspect detail text to reduce noise
  if (s.includes('day-to-day') || s.includes('day to day') || s === 'dtd') {
    if (
      d.includes('game-time decision') ||
      d.includes('game time decision') ||
      /\bgtd\b/.test(d)
    ) {
      return {
        level: 'gtd',
        label: 'Game-Time Decision',
        badgeText: 'GTD',
        status: statusRaw,
        detail: injury.detail,
      };
    }

    if (/\bquestionable\b/.test(d)) {
      return {
        level: 'gtd',
        label: 'Questionable',
        badgeText: 'GTD · Questionable',
        status: statusRaw,
        detail: injury.detail,
      };
    }

    if (/\bdoubtful\b/.test(d)) {
      return {
        level: 'gtd',
        label: 'Doubtful',
        badgeText: 'GTD · Doubtful',
        status: statusRaw,
        detail: injury.detail,
      };
    }

    if (
      /\b(is|ruled|listed as|considered)\s+out\b/.test(d) ||
      /\bwill not play\b/.test(d) ||
      /\bmiss(ed|ing)?\b.{0,20}\b(game|matchup|tonight|wednesday|thursday|friday|saturday|sunday|monday|tuesday)\b/.test(d) ||
      /\bre-evaluated in\b/.test(d) ||
      /\bsidelined\b/.test(d)
    ) {
      return {
        level: 'out',
        label: 'Out',
        badgeText: 'Out',
        status: statusRaw,
        detail: injury.detail,
      };
    }

    // Filter out non-injury ESPN blurbs (box score recaps, G League recalls, two-way deals, probable/available)
    if (
      /\b(probable|expected to play|will play|available|cleared to play|racked up|scored \d+|recalled from|two-way contract|signed a|agreed to a|assigned to)\b/.test(d)
    ) {
      return null;
    }

    return {
      level: 'gtd',
      label: 'Day-to-Day',
      badgeText: 'GTD · DTD',
      status: statusRaw,
      detail: injury.detail,
    };
  }

  return null;
}

/**
 * Finds a matching GTD/Out injury warning for a candidate player given the
 * sport's `injuriesByTeam` map from `/api/live-injuries`.
 */
export function findPlayerInjuryWarning(
  injuriesByTeam: Record<string, LiveInjuryRecord[]> | undefined,
  params: {
    playerName: string;
    athleteId?: string;
    teamName?: string;
    homeTeam?: string;
    awayTeam?: string;
  }
): PlayerInjuryWarning | null {
  if (!injuriesByTeam) return null;

  const teamKeysToCheck = new Set<string>();
  const addTeam = (raw?: string) => {
    if (!raw) return;
    teamKeysToCheck.add(normTeamKey(raw));
    teamKeysToCheck.add(raw.toLowerCase().replace(/[^a-z0-9]/g, ''));
  };

  if (params.teamName) {
    addTeam(params.teamName);
  } else {
    addTeam(params.homeTeam);
    addTeam(params.awayTeam);
  }

  const targetName = normalizePlayerName(params.playerName || '');
  const targetId = params.athleteId ? String(params.athleteId).trim() : '';

  const lists: LiveInjuryRecord[][] = [];
  for (const key of teamKeysToCheck) {
    if (key && injuriesByTeam[key]) {
      lists.push(injuriesByTeam[key]);
    }
  }

  // Fallback: fuzzy match team key if exact normalized key didn't hit
  if (lists.length === 0 && params.teamName) {
    const tNorm = normTeamKey(params.teamName);
    if (tNorm.length >= 4) {
      for (const [k, arr] of Object.entries(injuriesByTeam)) {
        if (k.includes(tNorm) || tNorm.includes(k)) {
          lists.push(arr);
        }
      }
    }
  }

  for (const list of lists) {
    for (const inj of list) {
      const idMatch = Boolean(targetId && inj.athleteId && String(inj.athleteId) === targetId);
      const nameMatch = Boolean(targetName && normalizePlayerName(inj.name || '') === targetName);
      if (idMatch || nameMatch) {
        return classifyPlayerInjury(inj);
      }
    }
  }

  return null;
}
