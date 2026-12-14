import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { createCelebrity, createCircle, createSeason, createUser, resetDatabase } from './fixtures';

describe('POST /bets', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    const year = new Date().getUTCFullYear();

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

    async function seed(
        phase: 'betting' | 'season-open',
        settings: { allowNewBet?: boolean } = {},
    ) {
        await createSeason(prisma, phase);
        const alice = await createUser(prisma, 'alice');
        const circle = await createCircle(prisma, [alice], settings);
        return { alice, circle };
    }

    function postBet(clerkId: string, body: object) {
        return request(app.getHttpServer())
            .post('/bets')
            .set(TEST_CLERK_ID_HEADER, clerkId)
            .send(body);
    }

    it('creates a bet during the betting window', async () => {
        const { alice, circle } = await seed('betting');
        const living = await createCelebrity(prisma, 'Living Celebrity');

        await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: circle.id,
            year,
            celebrityIds: [living.id],
        }).expect(201);
    });

    it('refuses a new bet once the season is open without the allowNewBet flag', async () => {
        const { alice, circle } = await seed('season-open');
        const living = await createCelebrity(prisma, 'Living Celebrity');

        await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: circle.id,
            year,
            celebrityIds: [living.id],
        }).expect(403);
    });

    it('lets a player join late once the season is open when the circle has allowNewBet', async () => {
        const { alice, circle } = await seed('season-open', { allowNewBet: true });
        const living = await createCelebrity(prisma, 'Living Celebrity');

        await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: circle.id,
            year,
            celebrityIds: [living.id],
        }).expect(201);
    });

    it("accepts a celebrity who died during the bet's own year", async () => {
        const { alice, circle } = await seed('betting');
        const diedThisYear = await createCelebrity(prisma, 'Died This Year', {
            death: new Date(Date.UTC(year, 0, 1)),
        });

        await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: circle.id,
            year,
            celebrityIds: [diedThisYear.id],
        }).expect(201);
    });

    it('refuses a celebrity who died before the season, naming them', async () => {
        const { alice, circle } = await seed('betting');
        const dead = await createCelebrity(prisma, 'Already Dead', {
            death: new Date(`${year - 1}-06-01`),
        });

        const response = await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: circle.id,
            year,
            celebrityIds: [dead.id],
        }).expect(400);

        expect(JSON.stringify(response.body)).toContain('Already Dead');
    });

    it('maps a second bet for the same circle and season to 409', async () => {
        const { alice, circle } = await seed('betting');
        const living = await createCelebrity(prisma, 'Living Celebrity');
        const body = { userId: alice.id, circleId: circle.id, year, celebrityIds: [living.id] };

        await postBet(alice.clerkId, body).expect(201);
        await postBet(alice.clerkId, body).expect(409);
    });

    it('rejects an unknown field with 400 (whitelist + forbidNonWhitelisted)', async () => {
        const { alice, circle } = await seed('betting');

        await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: circle.id,
            year,
            points: 99,
        }).expect(400);
    });

    it('rejects a bet without circleId with 400 and writes nothing', async () => {
        const { alice } = await seed('betting');
        const living = await createCelebrity(prisma, 'Living Celebrity');

        await postBet(alice.clerkId, {
            userId: alice.id,
            year,
            celebrityIds: [living.id],
        }).expect(400);

        expect(await prisma.bet.count()).toBe(0);
    });

    it('refuses an empty-string circleId and writes nothing', async () => {
        const { alice } = await seed('betting');
        const living = await createCelebrity(prisma, 'Living Celebrity');

        await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: '',
            year,
            celebrityIds: [living.id],
        }).expect(403);

        expect(await prisma.bet.count()).toBe(0);
    });

    it('refuses a bet in a circle the player is not a member of and writes nothing', async () => {
        const { alice } = await seed('betting');
        const bob = await createUser(prisma, 'bob');
        const bobCircle = await createCircle(prisma, [bob]);
        const living = await createCelebrity(prisma, 'Living Celebrity');

        await postBet(alice.clerkId, {
            userId: alice.id,
            circleId: bobCircle.id,
            year,
            celebrityIds: [living.id],
        }).expect(403);

        expect(await prisma.bet.count()).toBe(0);
    });
});

describe('PATCH /bets/:id/celebrities on a circle-less legacy bet', () => {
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

    it('refuses with 403 and leaves the picks unchanged', async () => {
        await createSeason(prisma, 'betting');
        const year = new Date().getUTCFullYear();
        const alice = await createUser(prisma, 'alice');
        const kept = await createCelebrity(prisma, 'Kept');
        const other = await createCelebrity(prisma, 'Other');
        const bet = await prisma.bet.create({
            data: {
                userId: alice.id,
                year,
                CelebritiesOnBet: { create: [{ celebrityId: kept.id }] },
            },
        });

        const response = await request(app.getHttpServer())
            .patch(`/bets/${bet.id}/celebrities`)
            .set(TEST_CLERK_ID_HEADER, alice.clerkId)
            .send({ celebrities: [other.id] })
            .expect(403);

        expect(JSON.stringify(response.body)).toContain('This bet has no circle');
        const picks = await prisma.celebritiesOnBet.findMany({ where: { betId: bet.id } });
        expect(picks.map((pick) => pick.celebrityId)).toEqual([kept.id]);
    });
});
