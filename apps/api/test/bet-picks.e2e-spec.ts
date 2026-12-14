import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { createCelebrity, createCircle, createSeason, createUser, resetDatabase } from './fixtures';

/**
 * A bet lists ids of celebrities the caller may see: approved ones and their
 * own pending proposals. Nothing else gets created or slipped in through a bet.
 */
describe('Bet picks', () => {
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

    async function seed() {
        await createSeason(prisma, 'betting');
        const alice = await createUser(prisma, 'alice');
        const bob = await createUser(prisma, 'bob');
        const circle = await createCircle(prisma, [alice, bob]);
        return { alice, bob, circle };
    }

    function postBet(user: { id: string; clerkId: string }, circleId: string, picks: unknown) {
        return request(app.getHttpServer())
            .post('/bets')
            .set(TEST_CLERK_ID_HEADER, user.clerkId)
            .send({ userId: user.id, circleId, year, celebrityIds: picks });
    }

    it("accepts approved celebrities and the caller's own pending proposal", async () => {
        const { alice, circle } = await seed();
        const approved = await createCelebrity(prisma, 'Approved');
        const ownPending = await createCelebrity(prisma, 'Own Pending', {
            status: 'PENDING',
            proposedBy: alice.id,
        });

        await postBet(alice, circle.id, [approved.id, ownPending.id]).expect(201);
    });

    it('refuses a free-typed name instead of creating a celebrity', async () => {
        const { alice, circle } = await seed();

        await postBet(alice, circle.id, ['Somebody Invented']).expect(400);

        expect(await prisma.celebrity.count()).toBe(0);
        expect(await prisma.bet.count()).toBe(0);
    });

    it("refuses another player's pending proposal", async () => {
        const { alice, bob, circle } = await seed();
        const bobPending = await createCelebrity(prisma, 'Bob Pending', {
            status: 'PENDING',
            proposedBy: bob.id,
        });

        await postBet(alice, circle.id, [bobPending.id]).expect(400);
    });

    it('refuses a rejected celebrity', async () => {
        const { alice, circle } = await seed();
        const rejected = await prisma.celebrity.create({
            data: { name: 'Rejected', status: 'REJECTED' },
        });

        await postBet(alice, circle.id, [rejected.id]).expect(400);
    });

    it('refuses an edit that slips in an invisible celebrity', async () => {
        const { alice, bob, circle } = await seed();
        const approved = await createCelebrity(prisma, 'Approved');
        const bobPending = await createCelebrity(prisma, 'Bob Pending', {
            status: 'PENDING',
            proposedBy: bob.id,
        });
        const created = await postBet(alice, circle.id, [approved.id]).expect(201);

        await request(app.getHttpServer())
            .patch(`/bets/${created.body.id}/celebrities`)
            .set(TEST_CLERK_ID_HEADER, alice.clerkId)
            .send({ celebrities: [approved.id, bobPending.id] })
            .expect(400);
    });

    it('accepts 50 approved picks and refuses 51, on create and on replace', async () => {
        const { alice, circle } = await seed();
        const celebrities = await Promise.all(
            Array.from({ length: 51 }, (_, index) => createCelebrity(prisma, `Pick ${index}`)),
        );
        const ids = celebrities.map((celebrity) => celebrity.id);

        await postBet(alice, circle.id, ids).expect(400);
        const created = await postBet(alice, circle.id, ids.slice(0, 50)).expect(201);
        await request(app.getHttpServer())
            .patch(`/bets/${created.body.id}/celebrities`)
            .set(TEST_CLERK_ID_HEADER, alice.clerkId)
            .send({ celebrities: ids })
            .expect(400);

        expect(await prisma.celebritiesOnBet.count({ where: { betId: created.body.id } })).toBe(50);
    });

    it('keeps one list when two replaces of the same bet race', async () => {
        const { alice, circle } = await seed();
        const celebrities = await Promise.all(
            Array.from({ length: 6 }, (_, index) => createCelebrity(prisma, `Race ${index}`)),
        );
        const ids = celebrities.map((celebrity) => celebrity.id);
        const created = await postBet(alice, circle.id, [ids[0]]).expect(201);
        const replace = (picks: string[]) =>
            request(app.getHttpServer())
                .patch(`/bets/${created.body.id}/celebrities`)
                .set(TEST_CLERK_ID_HEADER, alice.clerkId)
                .send({ celebrities: picks });

        await Promise.all([replace(ids.slice(0, 3)), replace(ids.slice(3, 6))]);

        expect(await prisma.celebritiesOnBet.count({ where: { betId: created.body.id } })).toBe(3);
    });

    it('rejects a year outside the plausible range with 400', async () => {
        const { alice, circle } = await seed();

        await request(app.getHttpServer())
            .post('/bets')
            .set(TEST_CLERK_ID_HEADER, alice.clerkId)
            .send({ userId: alice.id, circleId: circle.id, year: 99999999999 })
            .expect(400);
    });
});
