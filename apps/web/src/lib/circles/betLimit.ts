import type { ApiSeason } from '@/lib/api/types';

/**
 * Per-circle bet limit (`Circle.maxBetCelebrities`). Mirrors `apps/api/src/modules/bets/bets.constants.ts`.
 */
export const MAX_BET_CELEBRITIES = 100;
export const MIN_BET_CELEBRITIES = 1;
/** `Circle.maxBetCelebrities` default in the Prisma schema. */
export const DEFAULT_BET_CELEBRITIES = 50;

/** The limit typed in a form, or `null` when it is not an integer within the bounds. */
export function parseBetLimit(raw: string): number | null {
    const value = Number(raw);
    if (!Number.isInteger(value)) return null;
    if (value < MIN_BET_CELEBRITIES || value > MAX_BET_CELEBRITIES) return null;
    return value;
}

/**
 * Whether a circle admin may change the limit now, mirroring the API (`CircleService`): during
 * the betting window, or from its end to the season close when "Liste modifiable" is on.
 */
export function isBetLimitEditable(
    season: ApiSeason | null | undefined,
    allowEdit: boolean,
    now: number = Date.now(),
): boolean {
    if (!season) return false;
    const betStart = new Date(season.betStartDate).getTime();
    const betEnd = new Date(season.betEndDate).getTime();
    const close = new Date(season.closeDate).getTime();
    // Same order as the API's `getSeasonPhase`: the betting window wins over the close date.
    if (now < betStart) return false;
    if (now <= betEnd) return true;
    if (now > close) return false;
    return allowEdit;
}
