/** Picks per bet. Mirrors `MAX_BET_CELEBRITIES` in `apps/web/src/lib/api/queries.ts`. */
export const MAX_BET_CELEBRITIES = 50;

/** Plausible season years: keeps a huge integer from reaching Postgres as a 500. */
export const MIN_BET_YEAR = 2000;
export const MAX_BET_YEAR = 2100;
