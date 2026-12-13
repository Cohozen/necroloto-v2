import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import type { AuthenticatedRequest } from '../auth.types';

/**
 * Allows the request only if the current user may delete the membership
 * referenced by the route param (`:id`). That means the caller either:
 *  - owns the membership, or
 *  - is an ADMIN member of the membership's circle, or
 *  - is a global admin.
 *
 * Reads the caller from `request.viewer`, like CircleAdminGuard.
 */
@Injectable()
export class MembershipOwnerGuard implements CanActivate {
    constructor(private prisma: PrismaService) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const { viewer, params } = context.switchToHttp().getRequest<AuthenticatedRequest>();
        if (viewer.hasAdminClaim) return true;

        const membershipId = params.id;
        if (!membershipId) throw new ForbiddenException();

        const membership = await this.prisma.membership.findUnique({
            where: { id: membershipId },
            select: { circleId: true, userId: true },
        });
        if (!membership) throw new NotFoundException('Membership not found');
        if (!viewer.userId) throw new ForbiddenException();

        // The caller owns this membership.
        if (membership.userId === viewer.userId) return true;

        // Or the caller is an ADMIN member of the membership's circle.
        const adminMembership = await this.prisma.membership.findFirst({
            where: { circleId: membership.circleId, role: 'ADMIN', userId: viewer.userId },
            select: { id: true },
        });
        if (adminMembership) return true;

        throw new ForbiddenException('You may only remove your own membership');
    }
}
