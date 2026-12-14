import type { DeathScanSummary } from './jobs.service';

/** Thrown when every Wikidata batch of a death scan failed; carries the counts for the job row. */
export class DeathScanFailedError extends Error {
    constructor(
        readonly summary: DeathScanSummary,
        cause: unknown,
    ) {
        super(cause instanceof Error ? cause.message : String(cause), { cause });
    }
}
