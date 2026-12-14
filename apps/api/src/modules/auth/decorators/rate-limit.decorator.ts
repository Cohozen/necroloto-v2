import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import type { RateLimitOptions } from '../auth.types';
import { RATE_LIMIT_KEY, RateLimitGuard } from '../guards/rate-limit.guard';

/**
 * Caps how often one player may call a route: `limit` calls per `windowMs`.
 * For routes that can be brute-forced or that fan out to a third party.
 */
export const RateLimit = (limit: number, windowMs = 60_000) =>
    applyDecorators(
        SetMetadata(RATE_LIMIT_KEY, { limit, windowMs } satisfies RateLimitOptions),
        UseGuards(RateLimitGuard),
    );
