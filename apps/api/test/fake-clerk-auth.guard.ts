import { type CanActivate, type ExecutionContext, UnauthorizedException } from '@nestjs/common';

export const TEST_CLERK_ID_HEADER = 'x-test-clerk-id';
export const TEST_ADMIN_HEADER = 'x-test-admin';

/**
 * Stands in for ClerkAuthGuard in e2e tests: the caller's Clerk id comes from a
 * header instead of a signed JWT, and `x-test-admin: 1` adds the global-admin
 * role claim. Everything downstream (AdminGuard, CircleAdminGuard,
 * @CurrentClerkId) reads `request.user` exactly as in production.
 */
export class FakeClerkAuthGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest();
        const clerkId = request.headers[TEST_CLERK_ID_HEADER];
        if (!clerkId) throw new UnauthorizedException();

        const roles = request.headers[TEST_ADMIN_HEADER] === '1' ? ['admin'] : [];
        request.user = { sub: clerkId, public_metadata: { roles } };
        return true;
    }
}
