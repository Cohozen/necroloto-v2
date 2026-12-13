import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import type { AuthenticatedRequest } from '../auth.types';

/**
 * Allows the request only if the current user is an ADMIN member of the circle
 * referenced by the route param (`:id` or `:circleId`). Global admins always pass.
 *
 * Reads the caller from `request.viewer` (set by the global ClerkAuthGuard,
 * which runs first) and checks the Membership role.
 */
@Injectable()
export class CircleAdminGuard implements CanActivate {
    constructor(private prisma: PrismaService) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const { viewer, params } = context.switchToHttp().getRequest<AuthenticatedRequest>();
        if (viewer.hasAdminClaim) return true;

        const circleId = params.id ?? params.circleId;
        if (!viewer.userId || !circleId) throw new ForbiddenException();

        const membership = await this.prisma.membership.findFirst({
            where: { circleId, role: 'ADMIN', userId: viewer.userId },
            select: { id: true },
        });
        if (!membership) {
            throw new ForbiddenException('Circle admin role required');
        }
        return true;
    }
}
