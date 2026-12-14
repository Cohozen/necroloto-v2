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
 * The celebrity lists carry the bet join rows so the front can count bettors.
 * Those rows must never name the bet: the leaderboard returns each bet's id and
 * owner, so a `betId` here would rebuild every member's secret picks.
 */
describe('Bet secrecy on the celebrity lists', () => {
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

    async function seedSecretBets() {
        await createSeason(prisma, 'betting');
        const alice = await createUser(prisma, 'alice');
        const bob = await createUser(prisma, 'bob');
        const circle = await createCircle(prisma, [alice, bob]);
        const alicePick = await createCelebrity(prisma, 'Alice Pick');
        const aliceBet = await createBet(prisma, alice, circle, [alicePick]);
        return { bob, alicePick, aliceBet };
    }

    function asBob(bob: { clerkId: string }, req: request.Test) {
        return req.set(TEST_CLERK_ID_HEADER, bob.clerkId);
    }

    function joinRowsOf(items: { id: string; CelebritiesOnBet: object[] }[], celebrityId: string) {
        const celebrity = items.find((item) => item.id === celebrityId);
        expect(celebrity).toBeDefined();
        return celebrity?.CelebritiesOnBet ?? [];
    }

    function expectCountWithoutBetId(rows: object[], betId: string) {
        expect(rows).toEqual([{ points: 0 }]);
        expect(JSON.stringify(rows)).not.toContain(betId);
    }

    it('GET /celebrities counts bettors without exposing their bet', async () => {
        const { bob, alicePick, aliceBet } = await seedSecretBets();

        const response = await asBob(bob, request(app.getHttpServer()).get('/celebrities')).expect(
            200,
        );

        expectCountWithoutBetId(joinRowsOf(response.body, alicePick.id), aliceBet.id);
    });

    it('GET /celebrities/catalogue counts bettors without exposing their bet', async () => {
        const { bob, alicePick, aliceBet } = await seedSecretBets();

        const response = await asBob(
            bob,
            request(app.getHttpServer()).get('/celebrities/catalogue'),
        ).expect(200);

        expectCountWithoutBetId(joinRowsOf(response.body.items, alicePick.id), aliceBet.id);
    });

    it('POST /celebrities/search counts bettors without exposing their bet', async () => {
        const { bob, alicePick, aliceBet } = await seedSecretBets();

        const response = await asBob(
            bob,
            request(app.getHttpServer()).post('/celebrities/search').send({ name: 'Alice' }),
        ).expect(201);

        expectCountWithoutBetId(joinRowsOf(response.body, alicePick.id), aliceBet.id);
    });
});
