import {
    type CanActivate,
    type ExecutionContext,
    HttpException,
    HttpStatus,
    Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest, RateLimitOptions } from '../auth.types';

// ponytail: in-memory fixed window, right for the single Railway instance; move
// to a shared store (Redis) if the API ever runs on several instances.
export const RATE_LIMIT_KEY = 'rateLimit';

const windows = new Map<string, { count: number; resetAt: number }>();
const PRUNE_ABOVE = 10_000;

/**
 * Enforces `@RateLimit()` per authenticated caller (Clerk id) and route. Runs
 * after the global `ClerkAuthGuard`, which sets `request.viewer`.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
    constructor(private readonly reflector: Reflector) {}

    canActivate(context: ExecutionContext): boolean {
        const options = this.reflector.get<RateLimitOptions | undefined>(
            RATE_LIMIT_KEY,
            context.getHandler(),
        );
        if (!options) return true;

        const { viewer } = context.switchToHttp().getRequest<AuthenticatedRequest>();
        const key = `${context.getClass().name}.${context.getHandler().name}:${viewer.clerkId}`;
        const now = Date.now();
        const current = windows.get(key);

        if (!current || current.resetAt <= now) {
            if (windows.size > PRUNE_ABOVE) pruneExpired(now);
            windows.set(key, { count: 1, resetAt: now + options.windowMs });
            return true;
        }
        if (current.count >= options.limit) {
            throw new HttpException(
                'Trop de requêtes, réessayez dans un instant.',
                HttpStatus.TOO_MANY_REQUESTS,
            );
        }
        current.count += 1;
        return true;
    }
}

function pruneExpired(now: number): void {
    for (const [key, window] of windows) {
        if (window.resetAt <= now) windows.delete(key);
    }
}
