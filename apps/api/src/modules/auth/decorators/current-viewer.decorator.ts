import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest, Viewer } from '../auth.types';

/**
 * The authenticated caller as `ClerkAuthGuard` resolved it. Use it where an
 * account that is not provisioned yet is acceptable (`viewer.userId` is null).
 */
export const CurrentViewer = createParamDecorator(
    (_data: unknown, ctx: ExecutionContext): Viewer =>
        ctx.switchToHttp().getRequest<AuthenticatedRequest>().viewer,
);
