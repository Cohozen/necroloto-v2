import { Logger } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import type { CelebritiesService } from '../celebrities/celebrities.service';
import { DeathScanFailedError } from './death-scan-failed.error';
import { JobsService } from './jobs.service';

/** Lets the fire-and-forget worker finish. */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('JobsService', () => {
    const prisma = {
        syncJob: {
            create: jest.fn(),
            update: jest.fn(),
            updateMany: jest.fn(),
            findUnique: jest.fn(),
            findMany: jest.fn(),
        },
    };
    const celebrities = { enrich: jest.fn() };
    let service: JobsService;
    let warnLog: jest.SpyInstance;

    let finalCount = 0;
    let notifyFinal: () => void = () => undefined;
    const recordUpdate = async ({ data }: { data: { status?: string } }) => {
        if (data.status === 'SUCCEEDED' || data.status === 'FAILED') {
            finalCount++;
            notifyFinal();
        }
        return {};
    };
    /** Resolves once `count` jobs reached a final status (no timing guesses). */
    const waitForFinals = async (count: number) => {
        while (finalCount < count) {
            await new Promise<void>((resolve) => {
                notifyFinal = resolve;
            });
        }
    };
    const updates = () => prisma.syncJob.update.mock.calls.map(([arg]) => arg.data);

    beforeEach(() => {
        jest.resetAllMocks();
        finalCount = 0;
        prisma.syncJob.update.mockImplementation(recordUpdate);
        service = new JobsService(
            prisma as unknown as PrismaService,
            celebrities as unknown as CelebritiesService,
        );
        warnLog = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    });

    describe('onApplicationBootstrap', () => {
        it('marks orphaned PENDING and RUNNING jobs as FAILED', async () => {
            prisma.syncJob.updateMany.mockResolvedValue({ count: 2 });
            await service.onApplicationBootstrap();
            expect(prisma.syncJob.updateMany).toHaveBeenCalledWith({
                where: { status: { in: ['PENDING', 'RUNNING'] } },
                data: {
                    status: 'FAILED',
                    error: 'Interrompu par un redémarrage du serveur',
                    finishedAt: expect.any(Date),
                },
            });
            expect(warnLog).toHaveBeenCalled();
        });

        it('stays quiet when there is nothing to reconcile', async () => {
            prisma.syncJob.updateMany.mockResolvedValue({ count: 0 });
            await service.onApplicationBootstrap();
            expect(warnLog).not.toHaveBeenCalled();
        });
    });

    describe('findRecent / findOne', () => {
        it('lists newest first, bounded, optionally by type', async () => {
            await service.findRecent(10, 'DEATH_SCAN');
            expect(prisma.syncJob.findMany).toHaveBeenCalledWith({
                where: { type: 'DEATH_SCAN' },
                orderBy: { createdAt: 'desc' },
                take: 10,
            });
            await service.findRecent(5);
            expect(prisma.syncJob.findMany).toHaveBeenLastCalledWith({
                where: undefined,
                orderBy: { createdAt: 'desc' },
                take: 5,
            });
        });

        it('finds one job by id', async () => {
            await service.findOne('j1');
            expect(prisma.syncJob.findUnique).toHaveBeenCalledWith({ where: { id: 'j1' } });
        });
    });

    describe('enqueueBulkEnrich', () => {
        it('creates the job row and returns before the enrichment ends', async () => {
            prisma.syncJob.create.mockResolvedValue({ id: 'j1', status: 'PENDING' });
            let release: () => void = () => undefined;
            celebrities.enrich.mockImplementation(
                () => new Promise<void>((resolve) => (release = resolve)),
            );

            const job = await service.enqueueBulkEnrich(['c1']);

            expect(job).toEqual({ id: 'j1', status: 'PENDING' });
            expect(prisma.syncJob.create).toHaveBeenCalledWith({
                data: {
                    type: 'WIKIDATA_BULK_ENRICH',
                    total: 1,
                    payload: { celebrityIds: ['c1'] },
                },
            });
            await flush();
            // Worker started (RUNNING) but is still waiting on the enrichment.
            expect(updates()).toEqual([{ status: 'RUNNING', startedAt: expect.any(Date) }]);
            expect(finalCount).toBe(0);

            release();
            await waitForFinals(1);
            expect(updates().at(-1)).toEqual(
                expect.objectContaining({ status: 'SUCCEEDED', succeeded: 1, failed: 0 }),
            );
        });

        it('collects per-item failures in result.errors and still succeeds', async () => {
            prisma.syncJob.create.mockResolvedValue({ id: 'j1' });
            celebrities.enrich.mockImplementation(async (id: string) => {
                if (id === 'bad') throw new Error('wikidata 503');
                if (id === 'weird') throw 'not an error';
            });

            await service.enqueueBulkEnrich(['ok', 'bad', 'weird']);
            await waitForFinals(1);

            expect(celebrities.enrich).toHaveBeenCalledTimes(3);
            const last = updates().at(-1);
            expect(last).toEqual(
                expect.objectContaining({
                    status: 'SUCCEEDED',
                    processed: 3,
                    succeeded: 1,
                    failed: 2,
                    finishedAt: expect.any(Date),
                }),
            );
            expect(last.result.errors).toHaveLength(2);
            expect(last.result.errors).toEqual(
                expect.arrayContaining([
                    { id: 'bad', error: 'wikidata 503' },
                    { id: 'weird', error: 'Échec de la synchronisation' },
                ]),
            );
        });

        it('persists progress counters as items settle', async () => {
            prisma.syncJob.create.mockResolvedValue({ id: 'j1' });
            celebrities.enrich.mockResolvedValue(undefined);

            await service.enqueueBulkEnrich(['a', 'b']);
            await waitForFinals(1);

            const progress = updates().filter((d) => d.processed !== undefined && !d.status);
            expect(progress.map((d) => d.processed)).toEqual([1, 2]);
            expect(progress.at(-1)).toEqual({ processed: 2, succeeded: 2, failed: 0 });
        });

        it('marks the job FAILED, keeping the errors, when the worker crashes', async () => {
            prisma.syncJob.create.mockResolvedValue({ id: 'j1' });
            celebrities.enrich.mockResolvedValue(undefined);
            // The final SUCCEEDED update crashes; the FAILED fallback goes through.
            prisma.syncJob.update.mockImplementation(async (arg) => {
                if (arg.data.status === 'SUCCEEDED') throw new Error('db down');
                return recordUpdate(arg);
            });

            await service.enqueueBulkEnrich(['a']);
            await waitForFinals(1);

            expect(updates().at(-1)).toEqual({
                status: 'FAILED',
                error: 'db down',
                result: { errors: [] },
                finishedAt: expect.any(Date),
            });
        });

        it('shares one global cap of 2 concurrent enrichments across jobs', async () => {
            prisma.syncJob.create
                .mockResolvedValueOnce({ id: 'j1' })
                .mockResolvedValueOnce({ id: 'j2' });
            let active = 0;
            let maxActive = 0;
            const releases: (() => void)[] = [];
            celebrities.enrich.mockImplementation(() => {
                active++;
                maxActive = Math.max(maxActive, active);
                return new Promise<void>((resolve) =>
                    releases.push(() => {
                        active--;
                        resolve();
                    }),
                );
            });

            await service.enqueueBulkEnrich(['a', 'b', 'c']);
            await service.enqueueBulkEnrich(['d', 'e', 'f']);
            await flush();
            // Both jobs are saturating: exactly the cap, not 2 per job.
            expect(active).toBe(2);

            while (finalCount < 2) {
                releases.shift()?.();
                await flush();
            }

            expect(celebrities.enrich).toHaveBeenCalledTimes(6);
            expect(maxActive).toBe(2);
        });
    });

    describe('recordDeathScan', () => {
        it('records a RUNNING job then the summary, and returns it', async () => {
            prisma.syncJob.create.mockResolvedValue({ id: 'j1' });
            const summary = {
                checked: 4,
                failed: 0,
                newDeaths: [{ id: 'c1', name: 'Jane', death: '2026-01-01' }],
            };

            await expect(service.recordDeathScan(async () => summary)).resolves.toBe(summary);

            expect(prisma.syncJob.create).toHaveBeenCalledWith({
                data: { type: 'DEATH_SCAN', status: 'RUNNING', startedAt: expect.any(Date) },
            });
            expect(prisma.syncJob.update).toHaveBeenCalledWith({
                where: { id: 'j1' },
                data: {
                    status: 'SUCCEEDED',
                    total: 4,
                    processed: 4,
                    succeeded: 1,
                    failed: 0,
                    result: summary,
                    finishedAt: expect.any(Date),
                },
            });
        });

        it('records failed and counts only the verified ones as processed', async () => {
            prisma.syncJob.create.mockResolvedValue({ id: 'j1' });
            const summary = { checked: 120, failed: 50, newDeaths: [] };

            await service.recordDeathScan(async () => summary);

            expect(prisma.syncJob.update).toHaveBeenCalledWith({
                where: { id: 'j1' },
                data: expect.objectContaining({
                    status: 'SUCCEEDED',
                    total: 120,
                    processed: 70,
                    succeeded: 0,
                    failed: 50,
                }),
            });
        });

        it('writes total and failed on the FAILED row of a scan where every batch failed', async () => {
            prisma.syncJob.create.mockResolvedValue({ id: 'j1' });
            const error = new DeathScanFailedError(
                { checked: 60, failed: 60, newDeaths: [] },
                new Error('wikidata 503'),
            );
            await expect(
                service.recordDeathScan(async () => {
                    throw error;
                }),
            ).rejects.toBe(error);
            expect(prisma.syncJob.update).toHaveBeenCalledWith({
                where: { id: 'j1' },
                data: {
                    status: 'FAILED',
                    error: 'wikidata 503',
                    total: 60,
                    failed: 60,
                    finishedAt: expect.any(Date),
                },
            });
        });

        it('marks the job FAILED and rethrows when the scan fails', async () => {
            prisma.syncJob.create.mockResolvedValue({ id: 'j1' });
            await expect(
                service.recordDeathScan(async () => {
                    throw new Error('scan broke');
                }),
            ).rejects.toThrow('scan broke');
            expect(prisma.syncJob.update).toHaveBeenCalledWith({
                where: { id: 'j1' },
                data: { status: 'FAILED', error: 'scan broke', finishedAt: expect.any(Date) },
            });
        });
    });
});
