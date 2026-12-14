import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';

/**
 * Optional integer query param within `[min, max]`, `fallback` when absent.
 * Caps page sizes so one request cannot pull a whole table.
 */
@Injectable()
export class BoundedIntPipe implements PipeTransform<string | undefined, number> {
    constructor(
        private readonly min: number,
        private readonly max: number,
        private readonly fallback: number,
    ) {}

    transform(value: string | undefined): number {
        if (value === undefined || value === '') return this.fallback;
        const parsed = Number(value);
        if (!Number.isInteger(parsed) || parsed < this.min || parsed > this.max) {
            throw new BadRequestException(
                `Expected an integer between ${this.min} and ${this.max}`,
            );
        }
        return parsed;
    }
}
