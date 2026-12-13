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

describe('Bet secrecy on GET /circle/:id/bets', () => {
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

    async function seedCircle(phase: 'betting' | 'season-open', betsVisible: boolean) {
        await createSeason(prisma, phase);
        const alice = await createUser(prisma, 'alice');
        const bob = await createUser(prisma, 'bob');
        const circle = await createCircle(prisma, [alice, bob], { betsVisible });
        // Distinct picks, so a leak through the returned picks shows too.
        const alicePick = await createCelebrity(prisma, 'Alice Pick');
        const bobPick = await createCelebrity(prisma, 'Bob Pick');
        await createBet(prisma, alice, circle, [alicePick]);
        await createBet(prisma, bob, circle, [bobPick]);
        return { alice, bob, circle, alicePick };
    }

    function pickedIds(bets: { CelebritiesOnBet: { celebrityId: string }[] }[]) {
        return bets.flatMap((bet) => bet.CelebritiesOnBet.map((pick) => pick.celebrityId));
    }

    function listBetsAs(clerkId: string, circleId: string) {
        return request(app.getHttpServer())
            .get(`/circle/${circleId}/bets`)
            .set(TEST_CLERK_ID_HEADER, clerkId);
    }

    it("shows only the viewer's own bet before the season opens", async () => {
        const { bob, circle, alicePick } = await seedCircle('betting', true);

        const response = await listBetsAs(bob.clerkId, circle.id).expect(200);

        expect(response.body.map((bet: { userId: string }) => bet.userId)).toEqual([bob.id]);
        expect(pickedIds(response.body)).not.toContain(alicePick.id);
    });

    it('shows every bet once the season is open and the circle has betsVisible', async () => {
        const { alice, bob, circle } = await seedCircle('season-open', true);

        const response = await listBetsAs(bob.clerkId, circle.id).expect(200);

        const userIds = response.body.map((bet: { userId: string }) => bet.userId).sort();
        expect(userIds).toEqual([alice.id, bob.id].sort());
    });

    it('keeps other bets secret in an open season when the circle has betsVisible off', async () => {
        const { bob, circle, alicePick } = await seedCircle('season-open', false);

        const response = await listBetsAs(bob.clerkId, circle.id).expect(200);

        expect(response.body.map((bet: { userId: string }) => bet.userId)).toEqual([bob.id]);
        expect(pickedIds(response.body)).not.toContain(alicePick.id);
    });

    it('returns nothing to a user outside the circle', async () => {
        const { circle } = await seedCircle('season-open', true);
        const outsider = await createUser(prisma, 'outsider');

        const response = await listBetsAs(outsider.clerkId, circle.id).expect(200);

        expect(response.body).toEqual([]);
    });
});
