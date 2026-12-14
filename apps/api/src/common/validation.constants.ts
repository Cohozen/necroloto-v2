/** Longest name a player may give (profile names, circle and celebrity names, roles). */
export const MAX_NAME_LENGTH = 100;

/** Longest free-text search a player may send. */
export const MAX_SEARCH_LENGTH = 150;

/** A Wikidata item id, e.g. `Q42`. */
export const WIKIDATA_ID_PATTERN = /^Q[1-9]\d{0,11}$/;

/**
 * Profile pictures are Clerk-hosted. Any other URL would be loaded by every
 * player who sees the avatar (a tracking pixel on someone else's server).
 */
export const CLERK_IMAGE_URL_PATTERN = /^https:\/\/img\.clerk\.com\//;

/** Most rows a free-text search returns. */
export const MAX_SEARCH_RESULTS = 50;

/** An outgoing call (Wikidata, Commons) that has not answered by then is abandoned. */
export const EXTERNAL_FETCH_TIMEOUT_MS = 15_000;

/** Largest celebrity photo stored, uploaded by an admin or copied from Commons. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
