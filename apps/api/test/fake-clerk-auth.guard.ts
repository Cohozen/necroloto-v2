import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedRequest, ClerkClaims } from '../src/modules/auth/auth.types';
import { ClerkAuthGuard } from '../src/modules/auth/guards/clerk-auth.guard';

export const TEST_CLERK_ID_HEADER = 'x-test-clerk-id';
export const TEST_ADMIN_HEADER = 'x-test-admin';

/**
 * Stands in for ClerkAuthGuard in e2e tests: only the token check is faked.
 * The caller's Clerk id comes from a header instead of a signed JWT, and
 * `x-test-admin: 1` adds the global-admin role claim; the viewer is then
 * resolved by the real guard, exactly as in production.
 */
@Injectable()
export class FakeClerkAuthGuard extends ClerkAuthGuard {
    protected async verifyClaims(request: AuthenticatedRequest): Promise<ClerkClaims> {
        const clerkId = request.headers[TEST_CLERK_ID_HEADER];
        if (typeof clerkId !== 'string') throw new UnauthorizedException();

        const roles = request.headers[TEST_ADMIN_HEADER] === '1' ? ['admin'] : [];
        return { sub: clerkId, public_metadata: { roles } };
    }
}
