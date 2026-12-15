import type { PrismaService } from '../../prisma/prisma.service';
import type { CelebritiesService } from '../celebrities/celebrities.service';
import type { SeasonsService } from '../seasons/seasons.service';
import { BetsService } from './bets.service';

const YEAR = 2026;
const diedIn = (year: number) => new Date(Date.UTC(year, 5, 1));
const alive = { points: 0, death: null as Date | null };
const scored = (points: number, year = YEAR): typeof alive => ({ points, death: diedIn(year) });

describe('BetsService.rankByYearAndCircle', () => {
    const findMany = jest.fn();
    const isRevealed = jest.fn();
    const service = new BetsService(
        { bet: { findMany } } as unknown as PrismaService,
        {} as unknown as CelebritiesService,
        { isRevealed } as unknown as SeasonsService,
    );

    function bet(id: string, picks: (typeof alive)[]) {
        return {
            id,
            userId: `user_${id}`,
            year: YEAR,
            Circle: { betsVisible: true },
            CelebritiesOnBet: picks.map((pick) => ({
                points: pick.points,
                celebrity: { death: pick.death },
            })),
        };
    }

    const rows = (result: Awaited<ReturnType<BetsService['rankByYearAndCircle']>>) =>
        result.map((row) => [row.id, row.rank]);

    beforeEach(() => {
        findMany.mockReset();
        isRevealed.mockReset().mockResolvedValue(true);
    });

    it('breaks a points tie by the number of deaths', async () => {
        findMany.mockResolvedValue([
            bet('fewDeaths', [scored(10), alive]),
            bet('moreDeaths', [scored(5), scored(5)]),
        ]);

        const result = await service.rankByYearAndCircle('circle', YEAR, 'points');

        expect(rows(result)).toEqual([
            ['moreDeaths', 1],
            ['fewDeaths', 2],
        ]);
    });

    it('shares a rank only when points and deaths are equal, then ranks densely', async () => {
        findMany.mockResolvedValue([
            bet('low', [scored(1)]),
            bet('tieA', [scored(10)]),
            bet('top', [scored(20)]),
            bet('tieB', [scored(10)]),
        ]);

        const result = await service.rankByYearAndCircle('circle', YEAR, 'points');

        expect(result.map((row) => row.rank)).toEqual([1, 2, 2, 3]);
        expect(result[0].id).toBe('top');
        expect(result[3].id).toBe('low');
    });

    it('ignores deaths outside the bet year', async () => {
        findMany.mockResolvedValue([
            bet('laterDeath', [scored(10, YEAR + 1)]),
            bet('sameYearDeath', [scored(10)]),
        ]);

        const result = await service.rankByYearAndCircle('circle', YEAR, 'points');

        expect(rows(result)).toEqual([
            ['sameYearDeath', 1],
            ['laterDeath', 2],
        ]);
    });

    it('uses the UTC year of a death at the year boundary', async () => {
        findMany.mockResolvedValue([
            bet('newYearUtc', [{ points: 3, death: new Date('2027-01-01T00:30:00Z') }]),
            bet('lastMinuteUtc', [{ points: 3, death: new Date('2026-12-31T23:30:00Z') }]),
        ]);

        const result = await service.rankByYearAndCircle('circle', YEAR, 'points');

        expect(rows(result)).toEqual([
            ['lastMinuteUtc', 1],
            ['newYearUtc', 2],
        ]);
    });

    it("sorts by deaths first with sort 'death', ties broken by points", async () => {
        findMany.mockResolvedValue([
            bet('oneDeathLowPoints', [scored(2), alive]),
            bet('twoDeaths', [scored(1), scored(1)]),
            bet('oneDeathHighPoints', [scored(9), alive]),
        ]);

        const result = await service.rankByYearAndCircle('circle', YEAR, 'death');

        expect(rows(result)).toEqual([
            ['twoDeaths', 1],
            ['oneDeathHighPoints', 2],
            ['oneDeathLowPoints', 3],
        ]);
    });

    it('exposes deathCount in the bet year only', async () => {
        findMany.mockResolvedValue([bet('a', [scored(4), scored(4, YEAR + 1), alive])]);

        const [row] = await service.rankByYearAndCircle('circle', YEAR, 'points');

        expect(row).toMatchObject({ total: 8, deathCount: 1 });
    });
});
