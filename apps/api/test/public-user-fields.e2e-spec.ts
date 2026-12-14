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

/** Another player's email and Clerk id never ride a circle, ranking or fiche payload. */
describe("Other players' private fields", () => {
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

    async function seedRevealedCircle() {
        await createSeason(prisma, 'season-open');
        const alice = await createUser(prisma, 'alice');
        const bob = await createUser(prisma, 'bob');
        const circle = await createCircle(prisma, [alice, bob], { betsVisible: true });
        const pick = await createCelebrity(prisma, 'Shared Pick');
        await createBet(prisma, alice, circle, [pick]);
        return { alice, bob, circle, pick };
    }

    function getAs(clerkId: string, url: string) {
        return request(app.getHttpServer()).get(url).set(TEST_CLERK_ID_HEADER, clerkId).expect(200);
    }

    function expectNoPrivateFields(
        body: unknown,
        alice: { email: string | null; clerkId: string },
    ) {
        const text = JSON.stringify(body);
        expect(text).toContain('alice');
        expect(text).not.toContain(alice.email);
        expect(text).not.toContain(alice.clerkId);
    }

    it('GET /circle/:id', async () => {
        const { alice, bob, circle } = await seedRevealedCircle();
        expectNoPrivateFields((await getAs(bob.clerkId, `/circle/${circle.id}`)).body, alice);
    });

    it('GET /bets/circle/:id/rank', async () => {
        const { alice, bob, circle } = await seedRevealedCircle();
        const response = await getAs(bob.clerkId, `/bets/circle/${circle.id}/rank`);
        expectNoPrivateFields(response.body, alice);
    });

    it('GET /circle/:id/bets', async () => {
        const { alice, bob, circle } = await seedRevealedCircle();
        expectNoPrivateFields((await getAs(bob.clerkId, `/circle/${circle.id}/bets`)).body, alice);
    });

    it('GET /celebrities/:id', async () => {
        const { alice, bob, pick } = await seedRevealedCircle();
        expectNoPrivateFields((await getAs(bob.clerkId, `/celebrities/${pick.id}`)).body, alice);
    });
});
