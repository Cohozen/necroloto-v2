import type { Logger } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import type { BetsService } from '../bets/bets.service';
import type { PushService } from '../push/push.service';
import type { NotificationsService as NotificationsServiceType } from './notifications.service';

const ADMIN_CLERKS = 'clerk_admin_1, clerk_admin_2';

/** ADMIN_CLERK_IDS is read once at module load, so the service is loaded with the env set. */
function loadServiceClass(): typeof NotificationsServiceType {
    const previous = process.env.ADMIN_CLERK_IDS;
    process.env.ADMIN_CLERK_IDS = ADMIN_CLERKS;
    let loaded: typeof NotificationsServiceType | undefined;
    jest.isolateModules(() => {
        loaded = require('./notifications.service').NotificationsService;
    });
    if (previous === undefined) delete process.env.ADMIN_CLERK_IDS;
    else process.env.ADMIN_CLERK_IDS = previous;
    return loaded as typeof NotificationsServiceType;
}

describe('NotificationsService', () => {
    const prisma = {
        notification: {
            findMany: jest.fn(),
            count: jest.fn(),
            updateMany: jest.fn(),
            findUnique: jest.fn(),
            delete: jest.fn(),
            deleteMany: jest.fn(),
            create: jest.fn(),
            createMany: jest.fn(),
        },
        celebrity: { findUnique: jest.fn() },
        bet: { findMany: jest.fn() },
        circle: { findUnique: jest.fn(), findMany: jest.fn() },
        user: { findUnique: jest.fn(), findMany: jest.fn() },
        membership: { findMany: jest.fn() },
    };
    const bets = { rankByYearAndCircle: jest.fn() };
    const push = { sendToUsers: jest.fn() };
    let service: NotificationsServiceType;
    let errorLog: jest.SpyInstance;

    const createdRows = () => prisma.notification.createMany.mock.calls[0][0].data;

    beforeEach(() => {
        jest.resetAllMocks();
        push.sendToUsers.mockResolvedValue(undefined);
        prisma.notification.create.mockResolvedValue({});
        prisma.notification.createMany.mockResolvedValue({ count: 0 });
        const NotificationsService = loadServiceClass();
        service = new NotificationsService(
            prisma as unknown as PrismaService,
            bets as unknown as BetsService,
            push as unknown as PushService,
        );
        errorLog = jest
            .spyOn((service as unknown as { logger: Logger }).logger, 'error')
            .mockImplementation(() => undefined);
    });

    describe('read and delete routes', () => {
        it('lists only the caller notifications, newest first', async () => {
            prisma.notification.findMany.mockResolvedValue([{ id: 'n1' }]);
            await expect(service.listForUser('u1')).resolves.toEqual([{ id: 'n1' }]);
            expect(prisma.notification.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { userId: 'u1' },
                    orderBy: { createdAt: 'desc' },
                }),
            );
        });

        it('returns nothing without touching the database for an anonymous caller', async () => {
            await expect(service.listForUser(null)).resolves.toEqual([]);
            await expect(service.unreadCount(null)).resolves.toEqual({ count: 0 });
            await service.markAllRead(null);
            await service.clear(null);
            expect(prisma.notification.findMany).not.toHaveBeenCalled();
            expect(prisma.notification.count).not.toHaveBeenCalled();
            expect(prisma.notification.updateMany).not.toHaveBeenCalled();
            expect(prisma.notification.deleteMany).not.toHaveBeenCalled();
        });

        it('counts only the caller unread notifications', async () => {
            prisma.notification.count.mockResolvedValue(3);
            await expect(service.unreadCount('u1')).resolves.toEqual({ count: 3 });
            expect(prisma.notification.count).toHaveBeenCalledWith({
                where: { userId: 'u1', readAt: null },
            });
        });

        it('marks only the caller unread notifications as read', async () => {
            await service.markAllRead('u1');
            expect(prisma.notification.updateMany).toHaveBeenCalledWith({
                where: { userId: 'u1', readAt: null },
                data: { readAt: expect.any(Date) },
            });
        });

        it('clears only the caller notifications', async () => {
            await service.clear('u1');
            expect(prisma.notification.deleteMany).toHaveBeenCalledWith({
                where: { userId: 'u1' },
            });
        });

        it('deletes a notification owned by the caller', async () => {
            prisma.notification.findUnique.mockResolvedValue({ userId: 'u1' });
            await service.remove('u1', 'n1');
            expect(prisma.notification.delete).toHaveBeenCalledWith({ where: { id: 'n1' } });
        });

        it('refuses to delete another user notification', async () => {
            prisma.notification.findUnique.mockResolvedValue({ userId: 'someone-else' });
            await expect(service.remove('u1', 'n1')).rejects.toMatchObject({ status: 403 });
            expect(prisma.notification.delete).not.toHaveBeenCalled();
        });

        it('answers not found for an unknown notification', async () => {
            prisma.notification.findUnique.mockResolvedValue(null);
            await expect(service.remove('u1', 'n1')).rejects.toMatchObject({ status: 404 });
        });
    });

    describe('celebrity.died', () => {
        it('notifies each distinct bettor of the death year and pushes to them', async () => {
            prisma.celebrity.findUnique.mockResolvedValue({ name: 'Jane Doe' });
            prisma.bet.findMany.mockResolvedValue([{ userId: 'u1' }, { userId: 'u2' }]);

            await service.onCelebrityDied({ celebrityId: 'c1', deathYear: 2026 });

            expect(prisma.bet.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { year: 2026, CelebritiesOnBet: { some: { celebrityId: 'c1' } } },
                    distinct: ['userId'],
                }),
            );
            expect(createdRows()).toEqual([
                expect.objectContaining({
                    userId: 'u1',
                    type: 'CELEBRITY_DEATH',
                    data: { celebrityId: 'c1', year: 2026 },
                }),
                expect.objectContaining({ userId: 'u2', type: 'CELEBRITY_DEATH' }),
            ]);
            expect(push.sendToUsers).toHaveBeenCalledTimes(1);
            expect(push.sendToUsers).toHaveBeenCalledWith(
                ['u1', 'u2'],
                expect.objectContaining({ url: '/celebrities/c1' }),
            );
        });

        it('writes nothing when nobody bet on the celebrity', async () => {
            prisma.celebrity.findUnique.mockResolvedValue({ name: 'Jane Doe' });
            prisma.bet.findMany.mockResolvedValue([]);
            await service.onCelebrityDied({ celebrityId: 'c1', deathYear: 2026 });
            expect(prisma.notification.createMany).not.toHaveBeenCalled();
            expect(push.sendToUsers).not.toHaveBeenCalled();
        });

        it('catches and logs a failure instead of throwing', async () => {
            prisma.celebrity.findUnique.mockRejectedValue(new Error('db down'));
            await expect(
                service.onCelebrityDied({ celebrityId: 'c1', deathYear: 2026 }),
            ).resolves.toBeUndefined();
            expect(errorLog).toHaveBeenCalled();
        });
    });

    describe('membership.created', () => {
        it('notifies the other members of the circle, not the joiner', async () => {
            prisma.circle.findUnique.mockResolvedValue({ name: 'Les Corbeaux' });
            prisma.user.findUnique.mockResolvedValue({ username: 'bob', firstname: 'Bob' });
            prisma.membership.findMany.mockResolvedValue([{ userId: 'u2' }]);

            await service.onMembershipCreated({ circleId: 'circle1', userId: 'u1' });

            expect(prisma.membership.findMany).toHaveBeenCalledWith({
                where: { circleId: 'circle1', userId: { not: 'u1' } },
                select: { userId: true },
            });
            expect(createdRows()).toEqual([
                expect.objectContaining({
                    userId: 'u2',
                    type: 'CIRCLE_NEW_MEMBER',
                    body: 'bob a rejoint le cercle.',
                    data: { circleId: 'circle1' },
                }),
            ]);
            expect(push.sendToUsers).toHaveBeenCalledWith(
                ['u2'],
                expect.objectContaining({ url: '/circles/circle1' }),
            );
        });

        it('does nothing for an unknown circle', async () => {
            prisma.circle.findUnique.mockResolvedValue(null);
            await service.onMembershipCreated({ circleId: 'circle1', userId: 'u1' });
            expect(prisma.notification.createMany).not.toHaveBeenCalled();
        });

        it('catches and logs a failure', async () => {
            prisma.circle.findUnique.mockRejectedValue(new Error('boom'));
            await expect(
                service.onMembershipCreated({ circleId: 'circle1', userId: 'u1' }),
            ).resolves.toBeUndefined();
            expect(errorLog).toHaveBeenCalled();
        });
    });

    describe('season milestones', () => {
        const event = { seasonId: 's1', year: 2027 };

        it.each([
            ['onSeasonBetsOpened', 'SEASON_BETS_OPEN'],
            ['onSeasonOpened', 'SEASON_OPENED'],
            ['onSeasonClosed', 'SEASON_CLOSED'],
        ] as const)('%s notifies every circle member once with type %s', async (handler, type) => {
            prisma.membership.findMany.mockResolvedValue([{ userId: 'u1' }, { userId: 'u2' }]);

            await service[handler](event);

            expect(prisma.membership.findMany).toHaveBeenCalledWith(
                expect.objectContaining({ distinct: ['userId'] }),
            );
            expect(createdRows()).toEqual([
                expect.objectContaining({ userId: 'u1', type, data: { year: 2027 } }),
                expect.objectContaining({ userId: 'u2', type, data: { year: 2027 } }),
            ]);
            expect(push.sendToUsers).toHaveBeenCalledWith(['u1', 'u2'], expect.any(Object));
        });

        it('catches and logs a failure', async () => {
            prisma.membership.findMany.mockRejectedValue(new Error('boom'));
            await expect(service.onSeasonOpened(event)).resolves.toBeUndefined();
            expect(errorLog).toHaveBeenCalled();
        });
    });

    describe('season winner', () => {
        it('tells each member who won, with a personal title for the winner', async () => {
            prisma.circle.findMany.mockResolvedValue([{ id: 'circle1', name: 'Les Corbeaux' }]);
            bets.rankByYearAndCircle.mockResolvedValue([
                { rank: 2, userId: 'u2', user: { username: 'ann' } },
                { rank: 1, userId: 'u1', user: { username: 'bob' } },
            ]);
            prisma.membership.findMany.mockResolvedValue([{ userId: 'u1' }, { userId: 'u2' }]);

            await service.onSeasonClosedWinners({ seasonId: 's1', year: 2026 });

            expect(prisma.circle.findMany).toHaveBeenCalledWith(
                expect.objectContaining({ where: { bets: { some: { year: 2026 } } } }),
            );
            const rows = createdRows();
            expect(rows[0]).toEqual(
                expect.objectContaining({
                    userId: 'u1',
                    type: 'SEASON_WINNER',
                    title: expect.stringContaining('Vous remportez la saison 2026'),
                }),
            );
            expect(rows[1]).toEqual(
                expect.objectContaining({
                    userId: 'u2',
                    title: 'bob remporte la saison 2026',
                }),
            );
            expect(bets.rankByYearAndCircle).toHaveBeenCalledWith('circle1', 2026);
            expect(rows.map((r: { userId: string; data: unknown }) => [r.userId, r.data])).toEqual([
                ['u1', { circleId: 'circle1', year: 2026 }],
                ['u2', { circleId: 'circle1', year: 2026 }],
            ]);
            // Two different titles: one distinct push per recipient, with the right text.
            expect(push.sendToUsers).toHaveBeenCalledTimes(2);
            expect(push.sendToUsers).toHaveBeenCalledWith(
                ['u1'],
                expect.objectContaining({ title: '🏆 Vous remportez la saison 2026 !' }),
            );
            expect(push.sendToUsers).toHaveBeenCalledWith(
                ['u2'],
                expect.objectContaining({ title: 'bob remporte la saison 2026' }),
            );
        });

        it('skips a circle without a rank-1 bet', async () => {
            prisma.circle.findMany.mockResolvedValue([{ id: 'circle1', name: 'Vide' }]);
            bets.rankByYearAndCircle.mockResolvedValue([]);
            await service.onSeasonClosedWinners({ seasonId: 's1', year: 2026 });
            expect(prisma.notification.createMany).not.toHaveBeenCalled();
        });

        it('catches and logs a failure', async () => {
            prisma.circle.findMany.mockRejectedValue(new Error('boom'));
            await expect(
                service.onSeasonClosedWinners({ seasonId: 's1', year: 2026 }),
            ).resolves.toBeUndefined();
            expect(errorLog).toHaveBeenCalled();
        });
    });

    describe('proposals', () => {
        const proposal = { celebrityId: 'c1', celebrityName: 'Jane Doe', proposerId: 'u1' };

        it('notifies the ADMIN_CLERK_IDS admins when a proposal is pending', async () => {
            prisma.user.findMany.mockResolvedValue([{ id: 'a1' }, { id: 'a2' }]);

            await service.onProposalPending(proposal);

            expect(prisma.user.findMany).toHaveBeenCalledWith({
                where: { clerkId: { in: ['clerk_admin_1', 'clerk_admin_2'] } },
                select: { id: true },
            });
            expect(createdRows()).toEqual([
                expect.objectContaining({
                    userId: 'a1',
                    type: 'CELEBRITY_PROPOSAL_PENDING',
                    data: { celebrityId: 'c1' },
                }),
                expect.objectContaining({ userId: 'a2' }),
            ]);
        });

        it('catches and logs a failure on a pending proposal', async () => {
            prisma.user.findMany.mockRejectedValue(new Error('boom'));
            await expect(service.onProposalPending(proposal)).resolves.toBeUndefined();
            expect(errorLog).toHaveBeenCalled();
        });

        it('tells the proposer their proposal was approved', async () => {
            await service.onProposalApproved(proposal);
            expect(prisma.notification.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    userId: 'u1',
                    type: 'CELEBRITY_PROPOSAL_APPROVED',
                    data: { celebrityId: 'c1' },
                }),
            });
            expect(push.sendToUsers).toHaveBeenCalledWith(
                ['u1'],
                expect.objectContaining({ url: '/celebrities/c1' }),
            );
        });

        it('tells the proposer their proposal was rejected', async () => {
            await service.onProposalRejected(proposal);
            expect(prisma.notification.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    userId: 'u1',
                    type: 'CELEBRITY_PROPOSAL_REJECTED',
                }),
            });
        });

        it('notifies nobody when there is no proposer', async () => {
            await service.onProposalApproved({ ...proposal, proposerId: null });
            await service.onProposalRejected({ ...proposal, proposerId: null });
            expect(prisma.notification.create).not.toHaveBeenCalled();
        });

        it('catches a write failure for the proposer without throwing', async () => {
            prisma.notification.create.mockRejectedValue(new Error('boom'));
            await expect(service.onProposalApproved(proposal)).resolves.toBeUndefined();
            expect(errorLog).toHaveBeenCalled();
            expect(push.sendToUsers).not.toHaveBeenCalled();
        });
    });

    describe('user.welcomed', () => {
        it('creates a welcome notification and pushes it', async () => {
            await service.onUserWelcomed({ userId: 'u1' });
            expect(prisma.notification.create).toHaveBeenCalledWith({
                data: expect.objectContaining({ userId: 'u1', type: 'WELCOME' }),
            });
            expect(push.sendToUsers).toHaveBeenCalledWith(
                ['u1'],
                expect.objectContaining({ url: '/notifications' }),
            );
        });

        it('catches and logs a failure', async () => {
            prisma.notification.create.mockRejectedValue(new Error('boom'));
            await expect(service.onUserWelcomed({ userId: 'u1' })).resolves.toBeUndefined();
            expect(errorLog).toHaveBeenCalled();
        });
    });

    describe('bets.closingSoon', () => {
        it('reminds only members who have no bet for the year', async () => {
            prisma.user.findMany.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]);

            await service.onBetsClosingSoon({ seasonId: 's1', year: 2027 });

            expect(prisma.user.findMany).toHaveBeenCalledWith({
                where: { Membership: { some: {} }, Bets: { none: { year: 2027 } } },
                select: { id: true },
            });
            expect(createdRows()).toEqual([
                expect.objectContaining({
                    userId: 'u1',
                    type: 'BET_CLOSING_SOON',
                    data: { year: 2027 },
                }),
                expect.objectContaining({ userId: 'u2' }),
            ]);
        });

        it('writes nothing when everyone already bet', async () => {
            prisma.user.findMany.mockResolvedValue([]);
            await service.onBetsClosingSoon({ seasonId: 's1', year: 2027 });
            expect(prisma.notification.createMany).not.toHaveBeenCalled();
        });

        it('catches and logs a failure', async () => {
            prisma.user.findMany.mockRejectedValue(new Error('boom'));
            await expect(
                service.onBetsClosingSoon({ seasonId: 's1', year: 2027 }),
            ).resolves.toBeUndefined();
            expect(errorLog).toHaveBeenCalled();
        });
    });
});
