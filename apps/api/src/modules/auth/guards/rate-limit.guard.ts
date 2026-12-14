import {
    type CanActivate,
    type ExecutionContext,
    HttpException,
    HttpStatus,
    Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest, RateLimitOptions } from '../auth.types';

export const RATE_LIMIT_KEY = 'rateLimit';

/** Budget of one account across every route, on top of any `@RateLimit()`. */
export const GLOBAL_RATE_LIMIT: RateLimitOptions = { limit: 300, windowMs: 60_000 };

// ponytail: in-memory fixed window, right for the single Railway instance; move
// to a shared store (Redis) if the API ever runs on several instances.
const windows = new Map<string, { count: number; resetAt: number }>();
const PRUNE_ABOVE = 10_000;

/**
 * Global guard (APP_GUARD, registered after `ClerkAuthGuard`, which sets
 * `request.viewer` and already charged the account's `GLOBAL_RATE_LIMIT`):
 * a route marked `@RateLimit()` gets its own tighter budget per account. A
 * `@Public()` route is not counted.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
    constructor(private readonly reflector: Reflector) {}

    canActivate(context: ExecutionContext): boolean {
        const { viewer } = context.switchToHttp().getRequest<AuthenticatedRequest>();
        if (!viewer?.clerkId) return true;

        const route = this.reflector.get<RateLimitOptions | undefined>(
            RATE_LIMIT_KEY,
            context.getHandler(),
        );
        if (route) {
            const routeName = `${context.getClass().name}.${context.getHandler().name}`;
            consumeRateLimit(`${routeName}:${viewer.clerkId}`, route);
        }
        return true;
    }
}

/** Counts one call against `key`'s window; 429 once `limit` is reached. */
export function consumeRateLimit(key: string, { limit, windowMs }: RateLimitOptions): void {
    const now = Date.now();
    const current = windows.get(key);
    if (!current || current.resetAt <= now) {
        if (windows.size > PRUNE_ABOVE) pruneExpired(now);
        windows.set(key, { count: 1, resetAt: now + windowMs });
        return;
    }
    if (current.count >= limit) {
        throw new HttpException(
            'Trop de requêtes, réessayez dans un instant.',
            HttpStatus.TOO_MANY_REQUESTS,
        );
    }
    current.count += 1;
}

function pruneExpired(now: number): void {
    for (const [key, window] of windows) {
        if (window.resetAt <= now) windows.delete(key);
    }
}
