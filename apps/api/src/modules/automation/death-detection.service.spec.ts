import { Logger } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { PrismaService } from '../../prisma/prisma.service';
import type { CelebritiesService } from '../celebrities/celebrities.service';
import { DeathScanFailedError } from '../jobs/death-scan-failed.error';
import type { JobsService } from '../jobs/jobs.service';
import { NotificationEvents } from '../notifications/events';
import type { WikidataService } from '../wikidata/wikidata.service';
import { DeathDetectionService } from './death-detection.service';

describe('DeathDetectionService', () => {
    const prisma = { celebrity: { findMany: jest.fn(), update: jest.fn() } };
    const wikidata = { getEntities: jest.fn() };
    const celebrities = { recalculatePoints: jest.fn() };
    const jobs = { recordDeathScan: jest.fn() };
    const events = { emit: jest.fn() };
    let service: DeathDetectionService;

    beforeEach(() => {
        jest.resetAllMocks();
        service = new DeathDetectionService(
            prisma as unknown as PrismaService,
            wikidata as unknown as WikidataService,
            celebrities as unknown as CelebritiesService,
            jobs as unknown as JobsService,
            events as unknown as EventEmitter2,
        );
        jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    });

    it('only looks up tracked celebrities that are still alive', async () => {
        prisma.celebrity.findMany.mockResolvedValue([]);
        await expect(service.run()).resolves.toEqual({
            checked: 0,
            failed: 0,
            newDeaths: [],
        });
        expect(prisma.celebrity.findMany).toHaveBeenCalledWith({
            where: { wikidataId: { not: null }, death: null },
        });
        expect(wikidata.getEntities).not.toHaveBeenCalled();
    });

    it('records a death, rescoring and emitting celebrity.died with the UTC death year', async () => {
        prisma.celebrity.findMany.mockResolvedValue([
            { id: 'c1', name: 'Jane Doe', wikidataId: 'Q1', death: null },
        ]);
        const death = new Date('2026-12-31T23:30:00Z');
        wikidata.getEntities.mockResolvedValue([{ wikidataId: 'Q1', death }]);

        const result = await service.run();

        expect(wikidata.getEntities).toHaveBeenCalledWith(['Q1']);
        expect(prisma.celebrity.update).toHaveBeenCalledWith({
            where: { id: 'c1' },
            data: { death },
        });
        expect(celebrities.recalculatePoints).toHaveBeenCalledWith('c1');
        expect(events.emit).toHaveBeenCalledWith(NotificationEvents.CelebrityDied, {
            celebrityId: 'c1',
            deathYear: 2026,
        });
        expect(result).toEqual({
            checked: 1,
            failed: 0,
            newDeaths: [{ id: 'c1', name: 'Jane Doe', death: '2026-12-31' }],
        });
    });

    it('emits celebrity.died only after the write and the rescoring resolved', async () => {
        prisma.celebrity.findMany.mockResolvedValue([
            { id: 'c1', name: 'Jane Doe', wikidataId: 'Q1', death: null },
        ]);
        wikidata.getEntities.mockResolvedValue([
            { wikidataId: 'Q1', death: new Date('2026-05-05T00:00:00Z') },
        ]);
        let finishWrite: () => void = () => undefined;
        let finishRescore: () => void = () => undefined;
        prisma.celebrity.update.mockImplementation(
            () => new Promise<void>((resolve) => (finishWrite = resolve)),
        );
        celebrities.recalculatePoints.mockImplementation(
            () => new Promise<void>((resolve) => (finishRescore = resolve)),
        );

        const running = service.run();
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(prisma.celebrity.update).toHaveBeenCalled();
        expect(celebrities.recalculatePoints).not.toHaveBeenCalled();
        expect(events.emit).not.toHaveBeenCalled();

        finishWrite();
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(celebrities.recalculatePoints).toHaveBeenCalledWith('c1');
        expect(events.emit).not.toHaveBeenCalled();

        finishRescore();
        await running;
        expect(events.emit).toHaveBeenCalledTimes(1);
    });

    it('leaves alive celebrities and unknown entities untouched', async () => {
        prisma.celebrity.findMany.mockResolvedValue([
            { id: 'c1', name: 'Jane Doe', wikidataId: 'Q1', death: null },
        ]);
        wikidata.getEntities.mockResolvedValue([
            { wikidataId: 'Q1', death: null },
            { wikidataId: 'Q999', death: new Date('2026-01-01T00:00:00Z') },
        ]);

        const result = await service.run();

        expect(result).toEqual({ checked: 1, failed: 0, newDeaths: [] });
        expect(prisma.celebrity.update).not.toHaveBeenCalled();
        expect(celebrities.recalculatePoints).not.toHaveBeenCalled();
        expect(events.emit).not.toHaveBeenCalled();
    });

    it('is idempotent: the second run reads the state the first one wrote', async () => {
        const store = [
            { id: 'c1', name: 'Jane Doe', wikidataId: 'Q1', death: null as Date | null },
            { id: 'c2', name: 'Alive', wikidataId: 'Q2', death: null as Date | null },
        ];
        prisma.celebrity.findMany.mockImplementation(async ({ where }) =>
            store.filter(
                (c) => c.wikidataId !== null && (where.death === null ? c.death === null : true),
            ),
        );
        prisma.celebrity.update.mockImplementation(async ({ where, data }) => {
            Object.assign(store.find((c) => c.id === where.id) as object, data);
        });
        const death = new Date('2026-05-05T00:00:00Z');
        wikidata.getEntities.mockImplementation(async (qids: string[]) =>
            qids.map((q) => ({ wikidataId: q, death: q === 'Q1' ? death : null })),
        );

        const first = await service.run();
        const second = await service.run();

        expect(first).toEqual({
            checked: 2,
            failed: 0,
            newDeaths: [{ id: 'c1', name: 'Jane Doe', death: '2026-05-05' }],
        });
        expect(store[0].death).toBe(death);
        expect(store[1].death).toBeNull();
        expect(second).toEqual({ checked: 1, failed: 0, newDeaths: [] });
        expect(wikidata.getEntities).toHaveBeenLastCalledWith(['Q2']);
        expect(prisma.celebrity.update).toHaveBeenCalledTimes(1);
        expect(events.emit).toHaveBeenCalledTimes(1);
    });

    it('records several deaths in one run', async () => {
        prisma.celebrity.findMany.mockResolvedValue([
            { id: 'c1', name: 'A', wikidataId: 'Q1', death: null },
            { id: 'c2', name: 'B', wikidataId: 'Q2', death: null },
        ]);
        wikidata.getEntities.mockResolvedValue([
            { wikidataId: 'Q1', death: new Date('2026-02-02T00:00:00Z') },
            { wikidataId: 'Q2', death: new Date('2026-03-03T00:00:00Z') },
        ]);
        const result = await service.run();
        expect(result.newDeaths.map((d) => d.id)).toEqual(['c1', 'c2']);
        expect(celebrities.recalculatePoints).toHaveBeenCalledTimes(2);
    });

    describe('batching', () => {
        const tracked = (count: number) =>
            Array.from({ length: count }, (_, i) => ({
                id: `c${i + 1}`,
                name: `Celebrity ${i + 1}`,
                wikidataId: `Q${i + 1}`,
                death: null,
            }));

        it('splits more than 50 tracked ids into several getEntities calls of at most 50', async () => {
            prisma.celebrity.findMany.mockResolvedValue(tracked(120));
            wikidata.getEntities.mockResolvedValue([]);

            const result = await service.run();

            expect(wikidata.getEntities).toHaveBeenCalledTimes(3);
            const sizes = wikidata.getEntities.mock.calls.map((call) => call[0].length);
            expect(sizes).toEqual([50, 50, 20]);
            expect(result).toEqual({ checked: 120, failed: 0, newDeaths: [] });
        });

        it('keeps the deaths of good batches when another batch fails, and counts the failure', async () => {
            prisma.celebrity.findMany.mockResolvedValue(tracked(60));
            const death = new Date('2026-04-04T00:00:00Z');
            let rejectSecond: (e: Error) => void = () => undefined;
            wikidata.getEntities.mockImplementation((qids: string[]) => {
                if (qids.includes('Q1')) return Promise.resolve([{ wikidataId: 'Q1', death }]);
                return new Promise((_, reject) => {
                    rejectSecond = reject;
                });
            });
            jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

            const running = service.run();
            await new Promise<void>((resolve) => setImmediate(resolve));
            // The first batch's death is already written while the second one is pending.
            expect(wikidata.getEntities).toHaveBeenCalledTimes(2);
            expect(prisma.celebrity.update).toHaveBeenCalledWith({
                where: { id: 'c1' },
                data: { death },
            });
            expect(celebrities.recalculatePoints).toHaveBeenCalledWith('c1');
            expect(events.emit).toHaveBeenCalledWith(NotificationEvents.CelebrityDied, {
                celebrityId: 'c1',
                deathYear: 2026,
            });

            rejectSecond(new Error('wikidata 503'));
            const result = await running;

            expect(prisma.celebrity.update).toHaveBeenCalledTimes(1);
            expect(result).toEqual({
                checked: 60,
                failed: 10,
                newDeaths: [{ id: 'c1', name: 'Celebrity 1', death: '2026-04-04' }],
            });
        });

        it('rethrows the last error when every batch fails, so the job is recorded as failed', async () => {
            prisma.celebrity.findMany.mockResolvedValue(tracked(60));
            wikidata.getEntities
                .mockRejectedValueOnce(new Error('first'))
                .mockRejectedValueOnce(new Error('wikidata 503'));
            jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

            const error = await service.run().catch((e: unknown) => e);
            expect(error).toBeInstanceOf(DeathScanFailedError);
            expect((error as DeathScanFailedError).message).toBe('wikidata 503');
            expect((error as DeathScanFailedError).summary).toEqual({
                checked: 60,
                failed: 60,
                newDeaths: [],
            });
            expect(wikidata.getEntities).toHaveBeenCalledTimes(2);
            expect(prisma.celebrity.update).not.toHaveBeenCalled();
        });
    });

    it('scan() runs the detection through the job recorder', async () => {
        const summary = { checked: 0, failed: 0, newDeaths: [] };
        jobs.recordDeathScan.mockImplementation((run: () => Promise<unknown>) => run());
        prisma.celebrity.findMany.mockResolvedValue([]);
        await expect(service.scan()).resolves.toEqual(summary);
        expect(jobs.recordDeathScan).toHaveBeenCalledTimes(1);
    });

    it('scheduled() runs a scan', async () => {
        jobs.recordDeathScan.mockResolvedValue({ checked: 2, failed: 0, newDeaths: [] });
        await service.scheduled();
        expect(jobs.recordDeathScan).toHaveBeenCalledTimes(1);
    });
});
