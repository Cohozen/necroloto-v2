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

describe('Per-circle bet limit on bet writes', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    const year = new Date().getUTCFullYear();

    beforeAll(async () => {
        ({ app, prisma } = await createTestApp());
    });

    afterAll(async () => {
        await app?.close();
    });

    beforeEach(async () => {
        await resetDatabase(prisma);
    });

    async function seed(maxBetCelebrities: number, celebrityCount: number) {
        await createSeason(prisma, 'betting');
        const alice = await createUser(prisma, 'alice');
        const circle = await createCircle(prisma, [alice], { maxBetCelebrities });
        const celebrities = await Promise.all(
            Array.from({ length: celebrityCount }, (_, index) =>
                createCelebrity(prisma, `Limit ${index}`),
            ),
        );
        return { alice, circle, ids: celebrities.map((celebrity) => celebrity.id) };
    }

    function postBet(clerkId: string, userId: string, circleId: string, celebrityIds: string[]) {
        return request(app.getHttpServer())
            .post('/bets')
            .set(TEST_CLERK_ID_HEADER, clerkId)
            .send({ userId, circleId, year, celebrityIds });
    }

    function replace(clerkId: string, betId: string, celebrities: string[]) {
        return request(app.getHttpServer())
            .patch(`/bets/${betId}/celebrities`)
            .set(TEST_CLERK_ID_HEADER, clerkId)
            .send({ celebrities });
    }

    it('creates a bet at the limit and refuses one above it, naming the limit', async () => {
        const { alice, circle, ids } = await seed(3, 4);

        const refused = await postBet(alice.clerkId, alice.id, circle.id, ids).expect(400);
        expect(JSON.stringify(refused.body)).toContain(
            'Ce cercle limite les paris à 3 célébrités.',
        );
        expect(await prisma.bet.count()).toBe(0);

        await postBet(alice.clerkId, alice.id, circle.id, ids.slice(0, 3)).expect(201);
    });

    it('counts a duplicated id once', async () => {
        const { alice, circle, ids } = await seed(2, 2);

        await postBet(alice.clerkId, alice.id, circle.id, [ids[0], ids[0], ids[1], ids[1]]).expect(
            201,
        );
    });

    it('refuses a replace above the limit and accepts one at the limit', async () => {
        const { alice, circle, ids } = await seed(3, 4);
        const created = await postBet(alice.clerkId, alice.id, circle.id, [ids[0]]).expect(201);

        await replace(alice.clerkId, created.body.id, ids).expect(400);
        await replace(alice.clerkId, created.body.id, ids.slice(0, 3)).expect(200);

        expect(await prisma.celebritiesOnBet.count({ where: { betId: created.body.id } })).toBe(3);
    });

    it('keeps a bet larger than a lowered limit, and makes its next replace respect the new limit', async () => {
        const { alice, circle, ids } = await seed(5, 5);
        const bet = await createBet(
            prisma,
            alice,
            circle,
            ids.map((id) => ({ id })),
        );
        await prisma.circle.update({ where: { id: circle.id }, data: { maxBetCelebrities: 3 } });

        expect(await prisma.celebritiesOnBet.count({ where: { betId: bet.id } })).toBe(5);
        await replace(alice.clerkId, bet.id, ids.slice(0, 4)).expect(400);
        await replace(alice.clerkId, bet.id, ids).expect(400);
        await replace(alice.clerkId, bet.id, ids.slice(0, 3)).expect(200);

        expect(await prisma.celebritiesOnBet.count({ where: { betId: bet.id } })).toBe(3);
    });

    it('accepts 100 picks and refuses 101 in a circle set to the technical cap', async () => {
        const { alice, circle, ids } = await seed(100, 101);

        await postBet(alice.clerkId, alice.id, circle.id, ids).expect(400);
        const created = await postBet(alice.clerkId, alice.id, circle.id, ids.slice(0, 100)).expect(
            201,
        );
        await replace(alice.clerkId, created.body.id, ids).expect(400);
        await replace(alice.clerkId, created.body.id, ids.slice(1)).expect(200);

        expect(await prisma.celebritiesOnBet.count({ where: { betId: created.body.id } })).toBe(
            100,
        );
    });
});
