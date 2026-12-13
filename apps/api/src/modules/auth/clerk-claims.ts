import type { ClerkClaims } from './auth.types';

/**
 * Helpers to read identity/role information off a request that has already
 * passed `ClerkAuthGuard` (which sets `request.user` to the verified JWT claims).
 */

export function getClerkId(request: { user?: ClerkClaims }): string | undefined {
    return request.user?.sub;
}

/** Extracts a string[] of roles from whichever metadata claim is present. */
export function getRolesFromClaims(claims: ClerkClaims | undefined): string[] {
    const raw =
        claims?.metadata?.roles ?? claims?.publicMetadata?.roles ?? claims?.public_metadata?.roles;
    if (Array.isArray(raw)) return raw.filter((r): r is string => typeof r === 'string');
    return [];
}

export function claimsHaveAdmin(claims: ClerkClaims | undefined): boolean {
    return getRolesFromClaims(claims).includes('admin');
}
