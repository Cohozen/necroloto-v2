import { createParamDecorator, type ExecutionContext, ForbiddenException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth.types';

/**
 * DB `User.id` of the caller, for routes that act as a player (bet, circle,
 * membership…). Refuses an account that is not provisioned yet.
 */
export const CurrentUserId = createParamDecorator(
    (_data: unknown, ctx: ExecutionContext): string => {
        const { userId } = ctx.switchToHttp().getRequest<AuthenticatedRequest>().viewer;
        if (!userId) throw new ForbiddenException('Unknown user');
        return userId;
    },
);
