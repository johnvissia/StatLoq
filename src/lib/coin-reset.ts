export const STARTING_BALANCE = 100;
export const DAILY_REWARD_COINS = 50;
export const COIN_RESET_TIMEZONE = 'America/New_York';

interface DateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getTimeZoneParts(timestampMs: number, timeZone: string = COIN_RESET_TIMEZONE): DateTimeParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(new Date(timestampMs));
  const lookup = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(p => p.type === type)?.value || '0';

  const rawHour = Number(lookup('hour'));
  return {
    year: Number(lookup('year')),
    month: Number(lookup('month')),
    day: Number(lookup('day')),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(lookup('minute')),
    second: Number(lookup('second')),
  };
}

function getTimeZoneOffsetMs(timestampMs: number, timeZone: string = COIN_RESET_TIMEZONE): number {
  const p = getTimeZoneParts(timestampMs, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(timestampMs / 1000) * 1000;
}

/**
 * Returns the YYYY-MM-DD calendar date key in America/New_York (ET).
 */
export function getEtDateKey(value: Date | number | string): string {
  const ms =
    typeof value === 'number'
      ? value
      : value instanceof Date
        ? value.getTime()
        : new Date(value).getTime();
  if (!Number.isFinite(ms)) return '1970-01-01';
  const { year, month, day } = getTimeZoneParts(ms, COIN_RESET_TIMEZONE);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Returns the UTC epoch ms of the next 12:00:00 AM midnight in America/New_York (DST-safe).
 */
export function getNextMidnightEtMs(nowMs: number = Date.now()): number {
  const { year, month, day } = getTimeZoneParts(nowMs, COIN_RESET_TIMEZONE);
  const nextUtcMidnight = Date.UTC(year, month - 1, day + 1, 0, 0, 0, 0);
  const offset1 = getTimeZoneOffsetMs(nextUtcMidnight, COIN_RESET_TIMEZONE);
  const guess1 = nextUtcMidnight - offset1;
  const offset2 = getTimeZoneOffsetMs(guess1, COIN_RESET_TIMEZONE);
  return nextUtcMidnight - offset2;
}

/**
 * Checks whether a user is eligible to collect daily coins.
 * Resets at midnight ET (00:00 America/New_York) each calendar day, so a claim
 * at 11:58 PM ET becomes eligible again at 12:00 AM ET.
 */
export function canCollectDailyCoins(
  lastCoinCollection: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!lastCoinCollection) return true;
  const lastMs = new Date(lastCoinCollection).getTime();
  if (!Number.isFinite(lastMs)) return true;
  return getEtDateKey(lastMs) < getEtDateKey(nowMs);
}
