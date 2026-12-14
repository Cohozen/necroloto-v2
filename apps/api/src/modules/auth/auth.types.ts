/** Verified Clerk JWT payload, as `ClerkAuthGuard` puts it on `request.user`. */
export interface ClerkClaims {
    sub?: string; // Clerk user id
    // Roles may surface under different claim names depending on how the Clerk
    // session token template is customized. We look them all up.
    metadata?: { roles?: unknown };
    publicMetadata?: { roles?: unknown };
    public_metadata?: { roles?: unknown };
    [key: string]: unknown;
}

/** The authenticated caller, resolved once per request by `ClerkAuthGuard`. */
export interface Viewer {
    clerkId: string;
    /** DB `User.id`, or null while the account is not provisioned yet (first sign-in). */
    userId: string | null;
    /** Global-admin role carried by the JWT claims (no Clerk API call). */
    hasAdminClaim: boolean;
}

/** A request that passed `ClerkAuthGuard`. */
export interface AuthenticatedRequest {
    headers: Record<string, string | string[] | undefined>;
    params: Record<string, string>;
    user: ClerkClaims;
    viewer: Viewer;
}

/** Per-caller request budget of a route, read by `RateLimitGuard`. */
export interface RateLimitOptions {
    limit: number;
    windowMs: number;
}
