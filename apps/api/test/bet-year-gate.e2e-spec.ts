import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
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

/**
 * A year without a Season row has no betting window: a bet written for it
 * could list celebrities whose death in that year is already known.
 */
describe('Bets on a year without a season', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    const pastYear = new Date().getUTCFullYear() - 2;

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

    /** Only the current year has a season; the circle opens every late flag. */
    async function seed() {
        await createSeason(prisma, 'betting');
        const alice = await createUser(prisma, 'alice');
        const circle = await createCircle(prisma, [alice], { allowNewBet: true, allowEdit: true });
        const diedThatYear = await createCelebrity(prisma, 'Died That Year', {
            death: new Date(Date.UTC(pastYear, 5, 1)),
        });
        return { alice, circle, diedThatYear };
    }

    it('refuses a new bet for a year without a season', async () => {
        const { alice, circle, diedThatYear } = await seed();

        await request(app.getHttpServer())
            .post('/bets')
            .set(TEST_CLERK_ID_HEADER, alice.clerkId)
            .send({
                userId: alice.id,
                circleId: circle.id,
                year: pastYear,
                celebrityIds: [diedThatYear.id],
            })
            .expect(403);

        expect(await prisma.bet.count()).toBe(0);
    });

    it('rejects a bet without a circle with 400', async () => {
        const { alice, diedThatYear } = await seed();

        await request(app.getHttpServer())
            .post('/bets')
            .set(TEST_CLERK_ID_HEADER, alice.clerkId)
            .send({ userId: alice.id, year: pastYear, celebrityIds: [diedThatYear.id] })
            .expect(400);

        expect(await prisma.bet.count()).toBe(0);
    });

    it('refuses to edit an existing bet of a year without a season', async () => {
        const { alice, circle, diedThatYear } = await seed();
        const oldBet = await createBet(prisma, alice, circle, [], pastYear);

        await request(app.getHttpServer())
            .patch(`/bets/${oldBet.id}/celebrities`)
            .set(TEST_CLERK_ID_HEADER, alice.clerkId)
            .send({ celebrities: [diedThatYear.id] })
            .expect(403);

        expect(await prisma.celebritiesOnBet.count({ where: { betId: oldBet.id } })).toBe(0);
    });

    it('rejects a non-integer year with 400', async () => {
        const { alice, circle } = await seed();

        await request(app.getHttpServer())
            .post('/bets')
            .set(TEST_CLERK_ID_HEADER, alice.clerkId)
            .send({ userId: alice.id, circleId: circle.id, year: 2026.5 })
            .expect(400);
    });

    it('still accepts a bet for a year with a betting-phase season', async () => {
        const { alice, circle } = await seed();
        const alive = await createCelebrity(prisma, 'Still Alive');

        await request(app.getHttpServer())
            .post('/bets')
            .set(TEST_CLERK_ID_HEADER, alice.clerkId)
            .send({
                userId: alice.id,
                circleId: circle.id,
                year: new Date().getUTCFullYear(),
                celebrityIds: [alive.id],
            })
            .expect(201);

        expect(await prisma.bet.count()).toBe(1);
    });
});
