/** Longest name a player may give (profile names, circle and celebrity names, roles). */
export const MAX_NAME_LENGTH = 100;

/** Longest free-text search a player may send. */
export const MAX_SEARCH_LENGTH = 150;

/** A Wikidata item id, e.g. `Q42`. */
export const WIKIDATA_ID_PATTERN = /^Q[1-9]\d*$/;

/**
 * Profile pictures are Clerk-hosted. Any other URL would be loaded by every
 * player who sees the avatar (a tracking pixel on someone else's server).
 */
export const CLERK_IMAGE_URL_PATTERN = /^https:\/\/img\.clerk\.com\//;
