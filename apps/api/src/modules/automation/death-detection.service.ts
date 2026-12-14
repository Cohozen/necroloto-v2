import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { Celebrity } from '@/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CelebritiesService } from '../celebrities/celebrities.service';
import { DeathScanFailedError } from '../jobs/death-scan-failed.error';
import { JobsService } from '../jobs/jobs.service';
import { type CelebrityDiedEvent, NotificationEvents } from '../notifications/events';
import { WIKIDATA_IDS_PER_REQUEST } from '../wikidata/wikidata.constants';
import { WikidataService, type WikidataSummary } from '../wikidata/wikidata.service';

export interface DetectedDeath {
    id: string;
    name: string;
    death: string;
}
export interface DeathDetectionResult {
    checked: number;
    /** Tracked celebrities left unchecked because their Wikidata batch failed. */
    failed: number;
    newDeaths: DetectedDeath[];
}

/**
 * The core automation: each day, look up every tracked-but-alive celebrity on
 * Wikidata and, when a death date appears, record it and rescore. This removes
 * the admin's need to manually watch for deaths.
 *
 * A celebrity is "tracked" once it has a `wikidataId` (set by enrichment).
 */
@Injectable()
export class DeathDetectionService {
    private readonly logger = new Logger('DeathDetection');

    constructor(
        private prisma: PrismaService,
        private wikidata: WikidataService,
        private celebrities: CelebritiesService,
        private jobs: JobsService,
        private events: EventEmitter2,
    ) {}

    @Cron(CronExpression.EVERY_DAY_AT_4AM)
    async scheduled(): Promise<void> {
        const { checked, newDeaths } = await this.scan();
        this.logger.log(`Daily death check: ${checked} tracked, ${newDeaths.length} new death(s).`);
    }

    /**
     * Runs the death detection and records it as a `SyncJob` (observable
     * history). Used by both the daily cron and the manual admin trigger.
     */
    scan(): Promise<DeathDetectionResult> {
        return this.jobs.recordDeathScan(() => this.run());
    }

    /**
     * Checks all tracked-but-alive celebrities and records any newly found death.
     * Idempotent: already-recorded deaths are skipped. A failed Wikidata batch is
     * logged and counted in `failed` without stopping the other batches; the scan
     * only throws (`DeathScanFailedError`, with the counts) when every batch failed. Returns a run summary.
     */
    async run(): Promise<DeathDetectionResult> {
        const tracked = await this.prisma.celebrity.findMany({
            where: { wikidataId: { not: null }, death: null },
        });
        if (tracked.length === 0) return { checked: 0, failed: 0, newDeaths: [] };

        const byQid = new Map(tracked.map((c) => [c.wikidataId as string, c]));
        const qids = [...byQid.keys()];
        const newDeaths: DetectedDeath[] = [];
        let failed = 0;
        let lastError: unknown;

        for (let i = 0; i < qids.length; i += WIKIDATA_IDS_PER_REQUEST) {
            const batch = qids.slice(i, i + WIKIDATA_IDS_PER_REQUEST);
            let summaries: WikidataSummary[];
            try {
                summaries = await this.wikidata.getEntities(batch);
            } catch (e) {
                lastError = e;
                failed += batch.length;
                const reason = e instanceof Error ? e.message : String(e);
                this.logger.warn(`Wikidata batch of ${batch.length} failed: ${reason}`);
                continue;
            }
            for (const summary of summaries) {
                const celebrity = byQid.get(summary.wikidataId);
                if (!summary.death || !celebrity) continue;
                newDeaths.push(await this.recordDeath(celebrity, summary.death));
            }
        }

        if (failed === qids.length) {
            throw new DeathScanFailedError(
                { checked: tracked.length, failed, newDeaths },
                lastError,
            );
        }
        return { checked: tracked.length, failed, newDeaths };
    }

    private async recordDeath(celebrity: Celebrity, deathDate: Date): Promise<DetectedDeath> {
        await this.prisma.celebrity.update({
            where: { id: celebrity.id },
            data: { death: deathDate },
        });
        await this.celebrities.recalculatePoints(celebrity.id);

        this.events.emit(NotificationEvents.CelebrityDied, {
            celebrityId: celebrity.id,
            deathYear: deathDate.getUTCFullYear(),
        } satisfies CelebrityDiedEvent);

        const death = deathDate.toISOString().slice(0, 10);
        this.logger.log(`Detected death: ${celebrity.name} (${death})`);
        return { id: celebrity.id, name: celebrity.name, death };
    }
}
