/**
 * Necroloto scoring rules.
 *
 * A celebrity's death awards points to every bet that listed them.
 * The younger the celebrity at death, the more points it is worth. The scale
 * depends on the season: see `calculPointByCelebrity`.
 *
 * Ported from the production app (`necroloto/src/lib/helpers/bet.ts`),
 * reimplemented without dayjs to keep this package dependency-free.
 */

/**
 * Full years elapsed between two dates (calendar-accurate, like dayjs `.diff(_, "year")`).
 *
 * Uses UTC accessors: Prisma maps `@db.Date` columns to JS Date objects at UTC
 * midnight, so reading them in UTC keeps the calendar day stable regardless of
 * the server timezone.
 */
export function ageInYears(birth: Date, death: Date): number {
    let age = death.getUTCFullYear() - birth.getUTCFullYear();
    const monthDiff = death.getUTCMonth() - birth.getUTCMonth();
    if (monthDiff < 0 || (monthDiff === 0 && death.getUTCDate() < birth.getUTCDate())) {
        age--;
    }
    return age;
}

/**
 * The (UTC) calendar year of a death date — the year a bet must target to score.
 */
export function deathYear(death: Date): number {
    return death.getUTCFullYear();
}

/** First season (calendar year) scored on the decade scale; earlier deaths keep the legacy scale. */
export const DECADE_SCALE_FROM_YEAR = 2027;

/** From the decade-scale seasons on, a celebrity must be at least this old on January 1st to be bet on. */
export const MIN_BETTING_AGE = 18;

/** Legacy scale (seasons up to 2026): >= 85 -> 1, >= 75 -> 2, >= 65 -> 3, >= 55 -> 4, otherwise -> 5. */
function legacyPoints(age: number): number {
    if (age >= 85) return 1;
    if (age >= 75) return 2;
    if (age >= 65) return 3;
    if (age >= 55) return 4;

    return 5;
}

/**
 * Decade scale (seasons from 2027): 90+ -> 1, 80-89 -> 2, ... 30-39 -> 7, 18-29 -> 8.
 * Under 18 scores nothing: minors cannot be bet on, so such a death only follows a
 * birth date corrected after the bet.
 */
function decadePoints(age: number): number {
    if (age < MIN_BETTING_AGE) return 0;

    return Math.min(8, Math.max(1, 10 - Math.floor(age / 10)));
}

/**
 * Points awarded for a celebrity, based on their age at death. A death only scores
 * the bets of its own year, so the death year picks the scale.
 */
export function calculPointByCelebrity(birth: Date, death: Date): number {
    const age = ageInYears(birth, death);

    if (deathYear(death) < DECADE_SCALE_FROM_YEAR) return legacyPoints(age);

    return decadePoints(age);
}

/** Whether a celebrity is too young (under 18 on January 1st of the season) to be bet on. */
export function isTooYoungToBet(birth: Date, year: number): boolean {
    if (year < DECADE_SCALE_FROM_YEAR) return false;

    return ageInYears(birth, new Date(Date.UTC(year, 0, 1))) < MIN_BETTING_AGE;
}
