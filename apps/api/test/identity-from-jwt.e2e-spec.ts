import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { createCelebrity, createCircle, createSeason, createUser, resetDatabase } from './fixtures';

/** Identity comes from the JWT: body identity fields are optional, refused when they name someone else. */
describe('Identity from the JWT', () => {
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

    function as(clerkId: string) {
        const server = app.getHttpServer();
        return {
            get: (url: string) => request(server).get(url).set(TEST_CLERK_ID_HEADER, clerkId),
            post: (url: string) => request(server).post(url).set(TEST_CLERK_ID_HEADER, clerkId),
        };
    }

    describe('GET /users/me', () => {
        it('returns the caller row only', async () => {
            const alice = await createUser(prisma, 'alice');
            await createUser(prisma, 'bob');

            const response = await as(alice.clerkId).get('/users/me').expect(200);

            expect(response.body.id).toBe(alice.id);
            expect(response.body.clerkId).toBe(alice.clerkId);
        });

        it('answers 200 with an empty body before provisioning', async () => {
            await createUser(prisma, 'bob');

            const response = await as('clerk_unprovisioned').get('/users/me').expect(200);

            expect(response.body).toEqual({});
            expect(response.text).toBe('');
        });

        it('is not shadowed by the clerk/:clerkId route', async () => {
            const alice = await createUser(prisma, 'alice');

            const me = await as(alice.clerkId).get('/users/me');
            const byClerk = await as(alice.clerkId).get(`/users/clerk/${alice.clerkId}`);

            expect(me.body).toEqual(byClerk.body);
        });
    });

    describe('POST /users', () => {
        it('provisions the JWT account when no clerkId is sent', async () => {
            await as('clerk_newcomer').post('/users').send({ username: 'newcomer' }).expect(201);

            const user = await prisma.user.findUniqueOrThrow({
                where: { clerkId: 'clerk_newcomer' },
            });
            expect(user.username).toBe('newcomer');
        });

        it('refuses another clerkId and creates nothing', async () => {
            await as('clerk_attacker').post('/users').send({ clerkId: 'clerk_victim' }).expect(403);

            expect(await prisma.user.count()).toBe(0);
        });
    });

    describe('POST /bets', () => {
        async function seed() {
            await createSeason(prisma, 'betting');
            const alice = await createUser(prisma, 'alice');
            const bob = await createUser(prisma, 'bob');
            const circle = await createCircle(prisma, [alice, bob]);
            const pick = await createCelebrity(prisma, 'Living Celebrity');
            return { alice, bob, circle, pick };
        }

        it('writes the caller id when userId is omitted', async () => {
            const { alice, circle, pick } = await seed();

            const response = await as(alice.clerkId)
                .post('/bets')
                .send({ circleId: circle.id, year, celebrityIds: [pick.id] })
                .expect(201);

            expect(response.body.userId).toBe(alice.id);
            const bet = await prisma.bet.findFirstOrThrow({ where: { circleId: circle.id } });
            expect(bet.userId).toBe(alice.id);
        });

        it("refuses another player's userId and writes nothing", async () => {
            const { alice, bob, circle, pick } = await seed();

            await as(alice.clerkId)
                .post('/bets')
                .send({ userId: bob.id, circleId: circle.id, year, celebrityIds: [pick.id] })
                .expect(403);

            expect(await prisma.bet.count()).toBe(0);
        });
    });

    describe('POST /membership', () => {
        async function seed() {
            const owner = await createUser(prisma, 'owner');
            const joiner = await createUser(prisma, 'joiner');
            const circle = await createCircle(prisma, [owner]);
            await prisma.circle.update({ where: { id: circle.id }, data: { code: 'ABC123' } });
            return { owner, joiner, circle };
        }

        it('joins the caller when userId is omitted', async () => {
            const { joiner, circle } = await seed();

            await as(joiner.clerkId)
                .post('/membership')
                .send({ circleId: circle.id, code: 'ABC123' })
                .expect(201);

            const membership = await prisma.membership.findFirstOrThrow({
                where: { userId: joiner.id, circleId: circle.id },
            });
            expect(membership.role).toBe('MEMBER');
        });

        it('refuses another userId and adds no member', async () => {
            const { owner, joiner, circle } = await seed();

            await as(joiner.clerkId)
                .post('/membership')
                .send({ userId: owner.id, circleId: circle.id, code: 'ABC123' })
                .expect(403);

            expect(await prisma.membership.count({ where: { userId: joiner.id } })).toBe(0);
        });
    });

    describe('POST /circle', () => {
        it.each([
            ['empty', ''],
            ['null', null],
        ])('refuses an %s creatorUserId and creates nothing', async (_label, creatorUserId) => {
            const alice = await createUser(prisma, 'alice');

            await as(alice.clerkId)
                .post('/circle')
                .send({ name: 'Cercle', allowNewBet: true, creatorUserId })
                .expect(403);

            expect(await prisma.circle.count()).toBe(0);
        });
    });
});
