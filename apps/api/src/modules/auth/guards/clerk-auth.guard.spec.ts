import { verifyToken } from '@clerk/backend';
import { type ExecutionContext, HttpException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { AuthenticatedRequest } from '../auth.types';
import { ClerkAuthGuard } from './clerk-auth.guard';
import { GLOBAL_RATE_LIMIT } from './rate-limit.guard';

jest.mock('../../../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('@clerk/backend', () => ({ verifyToken: jest.fn() }));

const verifyTokenMock = verifyToken as jest.MockedFunction<typeof verifyToken>;

function contextFor(request: Partial<AuthenticatedRequest>): ExecutionContext {
    return {
        getHandler: () => function handler() {},
        getClass: () => class Controller {},
        switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
}

describe('ClerkAuthGuard', () => {
    const findUnique = jest.fn();
    const prisma = { user: { findUnique } } as unknown as PrismaService;
    const reflector = new Reflector();
    const guard = new ClerkAuthGuard(reflector, prisma);

    beforeEach(() => {
        jest.resetAllMocks();
    });

    it('refuses a request without an Authorization header', async () => {
        await expect(guard.canActivate(contextFor({ headers: {} }))).rejects.toThrow(
            UnauthorizedException,
        );
        expect(verifyTokenMock).not.toHaveBeenCalled();
    });

    it('refuses a non-Bearer Authorization header', async () => {
        const request = { headers: { authorization: 'Basic abc' } };

        await expect(guard.canActivate(contextFor(request))).rejects.toThrow(UnauthorizedException);
    });

    it('refuses a token Clerk does not verify', async () => {
        verifyTokenMock.mockRejectedValue(new Error('invalid signature'));
        const request = { headers: { authorization: 'Bearer forged' } };

        await expect(guard.canActivate(contextFor(request))).rejects.toThrow(UnauthorizedException);
    });

    it('resolves the viewer once from a verified token', async () => {
        verifyTokenMock.mockResolvedValue({
            sub: 'clerk_alice',
            public_metadata: { roles: ['admin'] },
        } as never);
        findUnique.mockResolvedValue({ id: 'user-alice' });
        const request: Partial<AuthenticatedRequest> = {
            headers: { authorization: 'Bearer good' },
        };

        await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);

        expect(request.viewer).toEqual({
            clerkId: 'clerk_alice',
            userId: 'user-alice',
            hasAdminClaim: true,
        });
    });

    it('refuses an account over its global budget before any DB read', async () => {
        verifyTokenMock.mockResolvedValue({ sub: 'clerk_flooder' } as never);
        findUnique.mockResolvedValue({ id: 'user-flooder' });
        const request = () => contextFor({ headers: { authorization: 'Bearer good' } });
        for (let call = 0; call < GLOBAL_RATE_LIMIT.limit; call += 1) {
            await guard.canActivate(request());
        }
        findUnique.mockClear();

        await expect(guard.canActivate(request())).rejects.toThrow(HttpException);
        expect(findUnique).not.toHaveBeenCalled();
    });

    it('checks the token was minted for one of FRONTEND_ORIGIN', async () => {
        process.env.FRONTEND_ORIGIN = 'https://app.example, https://www.app.example';
        verifyTokenMock.mockResolvedValue({ sub: 'clerk_alice' } as never);
        findUnique.mockResolvedValue(null);

        await guard.canActivate(contextFor({ headers: { authorization: 'Bearer good' } }));

        expect(verifyTokenMock).toHaveBeenCalledWith(
            'good',
            expect.objectContaining({
                authorizedParties: ['https://app.example', 'https://www.app.example'],
            }),
        );
        delete process.env.FRONTEND_ORIGIN;
    });

    it('lets a @Public() route through without a token', async () => {
        jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(true);

        await expect(guard.canActivate(contextFor({ headers: {} }))).resolves.toBe(true);
    });
});
