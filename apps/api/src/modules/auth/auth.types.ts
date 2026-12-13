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
