import type { PrismaService } from '../../prisma/prisma.service';
import { SeasonsService } from './seasons.service';

describe('SeasonsService.isBettingOpen', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const findUnique = jest.fn();
    const service = new SeasonsService({ season: { findUnique } } as unknown as PrismaService);

    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(now);
        findUnique.mockReset();
    });

    afterAll(() => {
        jest.useRealTimers();
    });

    it('is false when no season exists for the year', async () => {
        findUnique.mockResolvedValue(null);
        await expect(service.isBettingOpen(2020)).resolves.toBe(false);
    });

    it('is true inside the betting window', async () => {
        findUnique.mockResolvedValue({
            betStartDate: new Date('2026-12-01T00:00:00Z'),
            betEndDate: new Date('2026-12-31T00:00:00Z'),
        });
        await expect(service.isBettingOpen(2027)).resolves.toBe(true);
    });

    it('is false after the betting window', async () => {
        findUnique.mockResolvedValue({
            betStartDate: new Date('2026-10-01T00:00:00Z'),
            betEndDate: new Date('2026-11-01T00:00:00Z'),
        });
        await expect(service.isBettingOpen(2026)).resolves.toBe(false);
    });
});
