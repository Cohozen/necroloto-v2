import { type ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RATE_LIMIT_KEY, RateLimitGuard } from './rate-limit.guard';

class Controller {}
function handler() {}
Reflect.defineMetadata(RATE_LIMIT_KEY, { limit: 2, windowMs: 1000 }, handler);

function contextFor(clerkId: string | undefined): ExecutionContext {
    const viewer = clerkId ? { clerkId } : undefined;
    return {
        getHandler: () => handler,
        getClass: () => Controller,
        switchToHttp: () => ({ getRequest: () => ({ viewer }) }),
    } as unknown as ExecutionContext;
}

describe('RateLimitGuard', () => {
    const guard = new RateLimitGuard(new Reflector());

    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(new Date('2026-12-14T12:00:00Z'));
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('allows the budget, then answers 429 until the window ends', () => {
        expect(guard.canActivate(contextFor('clerk_a'))).toBe(true);
        expect(guard.canActivate(contextFor('clerk_a'))).toBe(true);
        expect(() => guard.canActivate(contextFor('clerk_a'))).toThrow(HttpException);

        jest.advanceTimersByTime(1000);
        expect(guard.canActivate(contextFor('clerk_a'))).toBe(true);
    });

    it('lets an anonymous request on a public route through uncounted', () => {
        expect(guard.canActivate(contextFor(undefined))).toBe(true);
    });

    it('counts each caller separately', () => {
        guard.canActivate(contextFor('clerk_b'));
        guard.canActivate(contextFor('clerk_b'));

        expect(guard.canActivate(contextFor('clerk_c'))).toBe(true);
    });
});
