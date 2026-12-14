import { verifyToken } from '@clerk/backend';
import {
    type CanActivate,
    type ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { frontendOrigins } from '../../../common/frontend-origins';
import { PrismaService } from '../../../prisma/prisma.service';
import type { AuthenticatedRequest, ClerkClaims } from '../auth.types';
import { claimsHaveAdmin } from '../clerk-claims';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { consumeRateLimit, GLOBAL_RATE_LIMIT } from './rate-limit.guard';

/**
 * Global guard (registered as APP_GUARD by AuthModule): every route needs a
 * valid Clerk JWT unless marked `@Public()`. It resolves the caller once and
 * puts it on the request: `request.user` (the claims, read by the role guards)
 * and `request.viewer` (read by `@CurrentViewer()` / `@CurrentUserId()`).
 */
@Injectable()
export class ClerkAuthGuard implements CanActivate {
    constructor(
        private readonly reflector: Reflector,
        private readonly prisma: PrismaService,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (isPublic) return true;

        const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
        const claims = await this.verifyClaims(request);
        if (!claims.sub) throw new UnauthorizedException();
        // Charged before the user lookup: an account over budget costs no DB read.
        consumeRateLimit(`global:${claims.sub}`, GLOBAL_RATE_LIMIT);

        const user = await this.prisma.user.findUnique({
            where: { clerkId: claims.sub },
            select: { id: true },
        });
        request.user = claims;
        request.viewer = {
            clerkId: claims.sub,
            userId: user?.id ?? null,
            hasAdminClaim: claimsHaveAdmin(claims),
        };
        return true;
    }

    /** Verifies the Bearer token. The e2e harness overrides this step only. */
    protected async verifyClaims(request: AuthenticatedRequest): Promise<ClerkClaims> {
        const [type, token] = String(request.headers.authorization ?? '').split(' ');
        if (type !== 'Bearer' || !token) throw new UnauthorizedException();
        try {
            const authorizedParties = frontendOrigins();
            return await verifyToken(token, {
                jwtKey: process.env.CLERK_JWT_KEY,
                // A token minted for another app of the same Clerk instance is refused.
                ...(authorizedParties.length > 0 && { authorizedParties }),
            });
        } catch {
            throw new UnauthorizedException();
        }
    }
}
