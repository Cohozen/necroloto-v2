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
 * A logged-in player may only act as themselves: the identity comes from the
 * JWT, never from a body or a path, and other players' bets stay out of reach.
 */
describe('Authorization on bets, circles and memberships', () => {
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

    /** Alice and Bob in one circle during the betting window, Alice with a bet. */
    async function seed() {
        await createSeason(prisma, 'betting');
        const alice = await createUser(prisma, 'alice');
        const bob = await createUser(prisma, 'bob');
        const circle = await createCircle(prisma, [alice, bob]);
        const alicePick = await createCelebrity(prisma, 'Alice Pick');
        const aliceBet = await createBet(prisma, alice, circle, [alicePick]);
        return { alice, bob, circle, alicePick, aliceBet };
    }

    function as(clerkId: string) {
        const server = app.getHttpServer();
        return {
            get: (url: string) => request(server).get(url).set(TEST_CLERK_ID_HEADER, clerkId),
            post: (url: string) => request(server).post(url).set(TEST_CLERK_ID_HEADER, clerkId),
            patch: (url: string) => request(server).patch(url).set(TEST_CLERK_ID_HEADER, clerkId),
            delete: (url: string) => request(server).delete(url).set(TEST_CLERK_ID_HEADER, clerkId),
        };
    }

    describe('bet reads', () => {
        it("refuses another player's bets on GET /bets/user/:userId", async () => {
            const { alice, bob } = await seed();

            await as(bob.clerkId).get(`/bets/user/${alice.id}`).expect(403);
        });

        it('returns the viewer their own bets on GET /bets/user/:userId', async () => {
            const { alice, aliceBet } = await seed();

            const response = await as(alice.clerkId).get(`/bets/user/${alice.id}`).expect(200);

            expect(response.body.map((bet: { id: string }) => bet.id)).toEqual([aliceBet.id]);
        });

        it.each([
            ['GET', '/bets'],
            ['GET', '/bets/:betId'],
            ['GET', '/bets/circle/:circleId'],
            ['GET', '/bets/circle/:circleId/rank/user/:aliceId'],
            ['POST', '/bets/search'],
            ['GET', '/circle'],
            ['GET', '/circle/user/:aliceId'],
        ])('no longer serves %s %s, which returned every bet unfiltered', async (method, path) => {
            const { alice, bob, circle, aliceBet } = await seed();
            const url = path
                .replace(':betId', aliceBet.id)
                .replace(':circleId', circle.id)
                .replace(':aliceId', alice.id);

            const client = as(bob.clerkId);
            const call = method === 'GET' ? client.get(url) : client.post(url).send({});
            await call.expect(404);
        });

        it('gives a non-member an empty leaderboard', async () => {
            const { circle } = await seed();
            const outsider = await createUser(prisma, 'outsider');

            const response = await as(outsider.clerkId)
                .get(`/bets/circle/${circle.id}/rank?year=${year}`)
                .expect(200);

            expect(response.body).toEqual([]);
        });

        it("ranks every member for a member, without the others' picks before reveal", async () => {
            const { alice, bob, circle } = await seed();

            const response = await as(bob.clerkId)
                .get(`/bets/circle/${circle.id}/rank?year=${year}`)
                .expect(200);

            expect(response.body.map((bet: { userId: string }) => bet.userId)).toEqual([alice.id]);
            expect(response.body[0].CelebritiesOnBet).toEqual([]);
        });

        it('leaves the bets out of GET /circle/:id', async () => {
            const { bob, circle } = await seed();

            const response = await as(bob.clerkId).get(`/circle/${circle.id}`).expect(200);

            expect(response.body.bets).toBeUndefined();
        });
    });

    describe('bet writes', () => {
        it('refuses to create a bet in the name of another player', async () => {
            const { alice, bob, circle, alicePick } = await seed();

            await as(bob.clerkId)
                .post('/bets')
                .send({ userId: alice.id, circleId: circle.id, year, celebrityIds: [alicePick.id] })
                .expect(403);
        });

        it('refuses a bet in a circle the player is not a member of', async () => {
            const { alicePick } = await seed();
            const outsider = await createUser(prisma, 'outsider');
            const otherCircle = await createCircle(prisma, [await createUser(prisma, 'owner')]);

            await as(outsider.clerkId)
                .post('/bets')
                .send({
                    userId: outsider.id,
                    circleId: otherCircle.id,
                    year,
                    celebrityIds: [alicePick.id],
                })
                .expect(403);
        });

        it("refuses to replace the picks of another player's bet", async () => {
            const { bob, aliceBet, alicePick } = await seed();

            await as(bob.clerkId)
                .patch(`/bets/${aliceBet.id}/celebrities`)
                .send({ celebrities: [alicePick.id] })
                .expect(403);
        });

        it('lets a player replace the picks of their own bet', async () => {
            const { alice, aliceBet } = await seed();
            const newPick = await createCelebrity(prisma, 'New Pick');

            await as(alice.clerkId)
                .patch(`/bets/${aliceBet.id}/celebrities`)
                .send({ celebrities: [newPick.id] })
                .expect(200);
        });

        it.each([
            ['PATCH', '/bets/:betId'],
            ['POST', '/bets/:betId/celebrities'],
            ['PATCH', '/bets/:betId/celebrities/:celebrityId/points'],
            ['DELETE', '/bets/:betId/celebrities/:celebrityId'],
            ['DELETE', '/bets/:betId'],
        ])('no longer serves %s %s, which let anyone edit any bet', async (method, path) => {
            const { bob, aliceBet, alicePick } = await seed();
            const url = path.replace(':betId', aliceBet.id).replace(':celebrityId', alicePick.id);

            const client = as(bob.clerkId);
            let call = client.delete(url);
            if (method === 'PATCH') call = client.patch(url).send({});
            if (method === 'POST') call = client.post(url).send({});
            await call.expect(404);

            const picks = await prisma.celebritiesOnBet.count({ where: { betId: aliceBet.id } });
            expect(picks).toBe(1);
        });
    });

    describe('circles', () => {
        it('refuses to create a circle in the name of another player', async () => {
            const { alice, bob } = await seed();

            await as(bob.clerkId)
                .post('/circle')
                .send({ name: 'Hijack', allowNewBet: true, creatorUserId: alice.id })
                .expect(403);
        });
    });

    describe('memberships', () => {
        async function seedPrivateCircle() {
            const owner = await createUser(prisma, 'owner');
            const joiner = await createUser(prisma, 'joiner');
            const circle = await createCircle(prisma, [owner]);
            const withCode = await prisma.circle.update({
                where: { id: circle.id },
                data: { code: 'ABC123' },
            });
            return { owner, joiner, circle: withCode };
        }

        it('lets a player join with the circle code, as a plain member', async () => {
            const { joiner, circle } = await seedPrivateCircle();

            await as(joiner.clerkId)
                .post('/membership')
                .send({ userId: joiner.id, circleId: circle.id, code: 'ABC123' })
                .expect(201);

            const membership = await prisma.membership.findFirstOrThrow({
                where: { userId: joiner.id, circleId: circle.id },
            });
            expect(membership.role).toBe('MEMBER');
        });

        it('refuses to join with a wrong code', async () => {
            const { joiner, circle } = await seedPrivateCircle();

            await as(joiner.clerkId)
                .post('/membership')
                .send({ userId: joiner.id, circleId: circle.id, code: 'WRONG1' })
                .expect(403);
        });

        it('refuses to join without a code', async () => {
            const { joiner, circle } = await seedPrivateCircle();

            await as(joiner.clerkId)
                .post('/membership')
                .send({ userId: joiner.id, circleId: circle.id })
                .expect(400);
        });

        it('refuses to self-grant the circle admin role', async () => {
            const { joiner, circle } = await seedPrivateCircle();

            await as(joiner.clerkId)
                .post('/membership')
                .send({ userId: joiner.id, circleId: circle.id, code: 'ABC123', role: 'ADMIN' })
                .expect(400);
        });

        it('refuses to add another player', async () => {
            const { joiner, circle } = await seedPrivateCircle();
            const other = await createUser(prisma, 'other');

            await as(joiner.clerkId)
                .post('/membership')
                .send({ userId: other.id, circleId: circle.id, code: 'ABC123' })
                .expect(403);
            expect(await prisma.membership.count({ where: { circleId: circle.id } })).toBe(1);
        });

        it('no longer serves PATCH /membership/:id, which let anyone change a role', async () => {
            const { owner, joiner, circle } = await seedPrivateCircle();
            const ownerMembership = await prisma.membership.findFirstOrThrow({
                where: { userId: owner.id, circleId: circle.id },
            });

            await as(joiner.clerkId)
                .patch(`/membership/${ownerMembership.id}`)
                .send({ role: 'MEMBER' })
                .expect(404);
        });
    });
});
