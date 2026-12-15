import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CelebritiesService } from '../src/modules/celebrities/celebrities.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import {
    createBet,
    createCelebrity,
    createCircle,
    createSeason,
    createUser,
    resetDatabase,
} from './fixtures';

/** From the 2027 season, a pick must be 18 on January 1st; earlier seasons have no age floor. */
describe('Bets on celebrities under 18', () => {
    let app: INestApplication;
    let prisma: PrismaService;

    beforeAll(async () => {
        ({ app, prisma } = await createTestApp());
    });

    afterAll(async () => {
        // app is unset when createTestApp failed: let that error surface alone.
        await app?.close();
    });

    beforeEach(async () => {
        await resetDatabase(prisma);
    });

    async function seed(year: number) {
        await createSeason(prisma, 'betting', year);
        const alice = await createUser(prisma, 'alice');
        const circle = await createCircle(prisma, [alice], { allowEdit: true });
        return { alice, circle };
    }

    function postBet(clerkId: string, body: object) {
        return request(app.getHttpServer())
            .post('/bets')
            .set(TEST_CLERK_ID_HEADER, clerkId)
            .send(body);
    }

    it('refuses a minor on January 1st 2027 when creating a bet, naming them', async () => {
        const { alice, circle } = await seed(2027);
        const minor = await createCelebrity(prisma, 'Young Star', {
            birth: new Date('2009-01-02'),
        });

        const response = await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: circle.id,
            year: 2027,
            celebrityIds: [minor.id],
        }).expect(400);

        expect(JSON.stringify(response.body)).toContain('Young Star');
        expect(JSON.stringify(response.body)).toContain('moins de 18 ans');
        expect(await prisma.bet.count()).toBe(0);
    });

    it('accepts a celebrity aged exactly 18 on January 1st 2027', async () => {
        const { alice, circle } = await seed(2027);
        const adult = await createCelebrity(prisma, 'Just Adult', {
            birth: new Date('2009-01-01'),
        });

        await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: circle.id,
            year: 2027,
            celebrityIds: [adult.id],
        }).expect(201);
    });

    it('accepts a celebrity without a birth date', async () => {
        const { alice, circle } = await seed(2027);
        const unknown = await prisma.celebrity.create({ data: { name: 'No Birth' } });

        await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: circle.id,
            year: 2027,
            celebrityIds: [unknown.id],
        }).expect(201);
    });

    it('accepts a minor on a 2026 season (the rule starts in 2027)', async () => {
        const { alice, circle } = await seed(2026);
        const minor = await createCelebrity(prisma, 'Young Star', {
            birth: new Date('2015-06-01'),
        });

        await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: circle.id,
            year: 2026,
            celebrityIds: [minor.id],
        }).expect(201);
    });

    it('refuses a minor when replacing the picks of a 2027 bet, and keeps the old ones', async () => {
        const { alice, circle } = await seed(2027);
        const adult = await createCelebrity(prisma, 'Old Timer');
        const minor = await createCelebrity(prisma, 'Young Star', {
            birth: new Date('2012-03-03'),
        });
        const bet = await createBet(prisma, alice, circle, [adult], 2027);

        const response = await request(app.getHttpServer())
            .patch(`/bets/${bet.id}/celebrities`)
            .set(TEST_CLERK_ID_HEADER, alice.clerkId)
            .send({ celebrities: [minor.id] })
            .expect(400);

        expect(JSON.stringify(response.body)).toContain('Young Star');
        const rows = await prisma.celebritiesOnBet.findMany({ where: { betId: bet.id } });
        expect(rows.map((row) => row.celebrityId)).toEqual([adult.id]);
    });
});

describe('Scoring scale by death year', () => {
    let app: INestApplication;
    let prisma: PrismaService;

    beforeAll(async () => {
        ({ app, prisma } = await createTestApp());
    });

    afterAll(async () => {
        await app?.close();
    });

    beforeEach(async () => {
        await resetDatabase(prisma);
    });

    async function pointsAfterDeath(year: number, birth: Date, death: Date) {
        const alice = await createUser(prisma, 'alice');
        const circle = await createCircle(prisma, [alice]);
        const celebrity = await createCelebrity(prisma, 'Scored', { birth, death });
        const bet = await createBet(prisma, alice, circle, [celebrity], year);
        await app.get(CelebritiesService).recalculatePoints(celebrity.id);
        const row = await prisma.celebritiesOnBet.findFirstOrThrow({ where: { betId: bet.id } });
        return row.points;
    }

    it('gives 8 points to a 2027 bet when a 25-year-old dies in 2027', async () => {
        const points = await pointsAfterDeath(2027, new Date('2000-01-01'), new Date('2027-06-01'));

        expect(points).toBe(8);
    });

    it('keeps the legacy scale for a 2026 death (25 years old -> 5)', async () => {
        const points = await pointsAfterDeath(2026, new Date('2000-01-01'), new Date('2026-06-01'));

        expect(points).toBe(5);
    });
});
