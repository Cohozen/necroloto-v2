import { Logger } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { Season, SeasonMilestone } from '@/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { NotificationEvents } from '../notifications/events';
import { SeasonSchedulerService } from './season-scheduler.service';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-14T12:00:00Z');

function season(overrides: Partial<Season> = {}): Season {
    return {
        id: 's1',
        year: 2027,
        betStartDate: new Date(NOW.getTime() - 30 * DAY),
        betEndDate: new Date(NOW.getTime() + 30 * DAY),
        openDate: new Date(NOW.getTime() + 40 * DAY),
        closeDate: new Date(NOW.getTime() + 400 * DAY),
        notifiedMilestone: null,
        betsClosingNotifiedAt: null,
        ...overrides,
    } as Season;
}

describe('SeasonSchedulerService', () => {
    const prisma = { season: { findMany: jest.fn(), update: jest.fn() } };
    const events = { emit: jest.fn() };
    let service: SeasonSchedulerService;
    let errorLog: jest.SpyInstance;

    const emitted = () => events.emit.mock.calls.map(([name]) => name);
    const cursorWrites = () =>
        prisma.season.update.mock.calls.map(([arg]) => arg.data.notifiedMilestone).filter(Boolean);

    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(NOW);
        jest.resetAllMocks();
        service = new SeasonSchedulerService(
            prisma as unknown as PrismaService,
            events as unknown as EventEmitter2,
        );
        errorLog = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    });

    afterAll(() => {
        jest.useRealTimers();
    });

    describe('milestone cursor', () => {
        it('fires nothing before the betting window', async () => {
            prisma.season.findMany.mockResolvedValue([
                season({ betStartDate: new Date(NOW.getTime() + 10 * DAY) }),
            ]);
            await service.run();
            expect(events.emit).not.toHaveBeenCalled();
            expect(prisma.season.update).not.toHaveBeenCalled();
        });

        it('fires bets-opened once and advances the cursor on first observation', async () => {
            prisma.season.findMany.mockResolvedValue([season()]);
            await service.run();
            expect(emitted()).toEqual([NotificationEvents.SeasonBetsOpened]);
            expect(events.emit).toHaveBeenCalledWith(NotificationEvents.SeasonBetsOpened, {
                seasonId: 's1',
                year: 2027,
            });
            expect(cursorWrites()).toEqual(['BETS_OPEN']);
        });

        it('fires only the current milestone on first observation mid-season', async () => {
            prisma.season.findMany.mockResolvedValue([
                season({ openDate: new Date(NOW.getTime() - DAY) }),
            ]);
            await service.run();
            expect(emitted()).toEqual([NotificationEvents.SeasonOpened]);
            expect(cursorWrites()).toEqual(['SEASON_OPENED']);
        });

        it('fires each step crossed since the stored cursor, in order', async () => {
            prisma.season.findMany.mockResolvedValue([
                season({
                    notifiedMilestone: 'BETS_OPEN' as SeasonMilestone,
                    openDate: new Date(NOW.getTime() - 2 * DAY),
                    closeDate: new Date(NOW.getTime() - DAY),
                }),
            ]);
            await service.run();
            expect(emitted()).toEqual([
                NotificationEvents.SeasonOpened,
                NotificationEvents.SeasonClosed,
            ]);
            expect(cursorWrites()).toEqual(['CLOSED']);
        });

        it('fires each milestone once: a second run on the updated state emits nothing', async () => {
            const stored = [season({ notifiedMilestone: null })];
            prisma.season.findMany.mockImplementation(async () => stored.map((x) => ({ ...x })));
            prisma.season.update.mockImplementation(async ({ where, data }) => {
                const target = stored.find((x) => x.id === where.id);
                Object.assign(target as Season, data);
                return target;
            });

            await service.run();
            expect(emitted()).toEqual([NotificationEvents.SeasonBetsOpened]);
            expect(stored[0].notifiedMilestone).toBe('BETS_OPEN');

            events.emit.mockClear();
            await service.run();
            expect(events.emit).not.toHaveBeenCalled();
        });

        it('never moves the cursor backwards', async () => {
            // Dates now say "bets open" but the cursor already reached CLOSED.
            prisma.season.findMany.mockResolvedValue([
                season({
                    notifiedMilestone: 'CLOSED' as SeasonMilestone,
                    betsClosingNotifiedAt: NOW,
                }),
            ]);
            await service.run();
            expect(events.emit).not.toHaveBeenCalled();
            expect(prisma.season.update).not.toHaveBeenCalled();
        });

        it('keeps processing other seasons when one fails', async () => {
            prisma.season.findMany.mockResolvedValue([
                season({ id: 's1', year: 2026 }),
                season({ id: 's2', year: 2027 }),
            ]);
            prisma.season.update.mockRejectedValueOnce(new Error('db down'));
            await expect(service.run()).resolves.toBeUndefined();
            expect(errorLog).toHaveBeenCalled();
            expect(events.emit).toHaveBeenCalledWith(
                NotificationEvents.SeasonBetsOpened,
                expect.objectContaining({ seasonId: 's2' }),
            );
        });
    });

    describe('betting closes soon reminder', () => {
        const cursorDone = { notifiedMilestone: 'BETS_OPEN' as SeasonMilestone };

        it('fires once when betEndDate is within three days, and stamps the season', async () => {
            prisma.season.findMany.mockResolvedValue([
                season({ ...cursorDone, betEndDate: new Date(NOW.getTime() + 2 * DAY) }),
            ]);
            await service.run();
            expect(emitted()).toEqual([NotificationEvents.BetsClosingSoon]);
            expect(prisma.season.update).toHaveBeenCalledWith({
                where: { id: 's1' },
                data: { betsClosingNotifiedAt: NOW },
            });
        });

        it('does not fire again once betsClosingNotifiedAt is set', async () => {
            prisma.season.findMany.mockResolvedValue([
                season({
                    ...cursorDone,
                    betEndDate: new Date(NOW.getTime() + 2 * DAY),
                    betsClosingNotifiedAt: new Date(NOW.getTime() - DAY),
                }),
            ]);
            await service.run();
            expect(events.emit).not.toHaveBeenCalled();
        });

        it('does not fire more than three days before the end', async () => {
            prisma.season.findMany.mockResolvedValue([
                season({ ...cursorDone, betEndDate: new Date(NOW.getTime() + 4 * DAY) }),
            ]);
            await service.run();
            expect(events.emit).not.toHaveBeenCalled();
        });

        it('does not fire once the betting window is over', async () => {
            prisma.season.findMany.mockResolvedValue([
                season({
                    ...cursorDone,
                    betEndDate: new Date(NOW.getTime() - DAY),
                    openDate: new Date(NOW.getTime() + DAY),
                }),
            ]);
            await service.run();
            expect(events.emit).not.toHaveBeenCalled();
        });
    });

    it('scheduled() runs the check', async () => {
        prisma.season.findMany.mockResolvedValue([]);
        await service.scheduled();
        expect(prisma.season.findMany).toHaveBeenCalled();
    });
});
