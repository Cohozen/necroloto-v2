/**
 * Hosts of the browser push services: FCM (Chrome, Android), Mozilla autopush
 * (Firefox), Apple (Safari), WNS (Edge).
 */
export const PUSH_ENDPOINT_PATTERN =
    /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\//;

/** Devices kept per player: the oldest subscriptions go beyond it. */
export const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10;

/** A push service that has not answered by then is skipped for this send. */
export const PUSH_SEND_TIMEOUT_MS = 10_000;
