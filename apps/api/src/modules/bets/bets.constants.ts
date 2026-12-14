/**
 * Technical cap of picks per bet, whatever the circle sets. Mirrors `MAX_BET_CELEBRITIES` in
 * `apps/web/src/lib/circles/betLimit.ts`.
 */
export const MAX_BET_CELEBRITIES = 100;

/** Lowest per-circle limit a circle admin may set. */
export const MIN_BET_CELEBRITIES = 1;

/** Plausible season years: keeps a huge integer from reaching Postgres as a 500. */
export const MIN_BET_YEAR = 2000;
export const MAX_BET_YEAR = 2100;
