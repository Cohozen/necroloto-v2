import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { ClerkClaims } from '../auth.types';
import { claimsHaveAdmin } from '../clerk-claims';

/**
 * Whether the authenticated request carries the global-admin role in its JWT
 * claims. Claim-only (no Clerk backend fallback) — use to widen visibility on
 * non-admin-guarded handlers (e.g. let admins open a pending celebrity fiche).
 */
export const IsAdminClaim = createParamDecorator(
    (_data: unknown, ctx: ExecutionContext): boolean => {
        const request = ctx.switchToHttp().getRequest<{ user?: ClerkClaims }>();
        return claimsHaveAdmin(request.user);
    },
);
