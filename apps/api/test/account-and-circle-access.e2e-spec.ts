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

/** Accounts and circle pages: a player reaches only their own account and circles. */
describe('Account and circle access', () => {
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
            patch: (url: string) => request(server).patch(url).set(TEST_CLERK_ID_HEADER, clerkId),
            delete: (url: string) => request(server).delete(url).set(TEST_CLERK_ID_HEADER, clerkId),
        };
    }

    describe('accounts', () => {
        it('provisions the caller under their own Clerk id', async () => {
            await as('clerk_newcomer')
                .post('/users')
                .send({ clerkId: 'clerk_newcomer', email: 'newcomer@example.test' })
                .expect(201);

            const user = await prisma.user.findUniqueOrThrow({
                where: { clerkId: 'clerk_newcomer' },
            });
            // No CLERK_SECRET_KEY in e2e: Clerk verifies nothing, so the email is not kept.
            expect(user.email).toBeNull();
        });

        it('refuses to provision a row under another Clerk id', async () => {
            await as('clerk_attacker').post('/users').send({ clerkId: 'clerk_victim' }).expect(403);
        });

        it('refuses to take over an existing row by claiming its email', async () => {
            const victim = await createUser(prisma, 'victim');
            await prisma.user.update({
                where: { id: victim.id },
                data: { email: 'victim@example.test' },
            });

            await as('clerk_attacker')
                .post('/users')
                .send({ clerkId: 'clerk_attacker', email: 'victim@example.test' })
                .expect(409);

            const untouched = await prisma.user.findUniqueOrThrow({ where: { id: victim.id } });
            expect(untouched.clerkId).toBe(victim.clerkId);
        });

        it('reads the caller own account, never another one', async () => {
            const alice = await createUser(prisma, 'alice');
            const bob = await createUser(prisma, 'bob');

            await as(alice.clerkId).get(`/users/clerk/${alice.clerkId}`).expect(200);
            await as(alice.clerkId).get(`/users/clerk/${bob.clerkId}`).expect(403);
        });

        it("refuses to edit another player's profile", async () => {
            const alice = await createUser(prisma, 'alice');
            const bob = await createUser(prisma, 'bob');

            await as(alice.clerkId)
                .patch(`/users/${bob.id}`)
                .send({ firstname: 'Hacked' })
                .expect(403);
            await as(bob.clerkId).patch(`/users/${bob.id}`).send({ firstname: 'Bob' }).expect(200);
        });

        it('no longer accepts an email change through the API (Clerk owns it)', async () => {
            const bob = await createUser(prisma, 'bob');

            await as(bob.clerkId)
                .patch(`/users/${bob.id}`)
                .send({ email: 'x@example.test' })
                .expect(400);
        });

        it('accepts a Clerk-hosted avatar and refuses any other image URL', async () => {
            const bob = await createUser(prisma, 'bob');

            await as(bob.clerkId)
                .patch(`/users/${bob.id}`)
                .send({ image: 'https://img.clerk.com/avatar' })
                .expect(200);
            await as(bob.clerkId)
                .patch(`/users/${bob.id}`)
                .send({ image: 'https://tracker.example/pixel.gif' })
                .expect(400);
        });

        it.each([
            ['GET', '/users'],
            ['GET', '/users/:id'],
            ['DELETE', '/users/:id'],
        ])('no longer serves %s %s', async (method, path) => {
            const alice = await createUser(prisma, 'alice');
            const bob = await createUser(prisma, 'bob');
            const url = path.replace(':id', bob.id);

            const client = as(alice.clerkId);
            const call = method === 'GET' ? client.get(url) : client.delete(url);
            await call.expect(404);
            expect(await prisma.user.count({ where: { id: bob.id } })).toBe(1);
        });
    });

    describe('circles', () => {
        it('makes the caller admin of the circle they create, even without creatorUserId', async () => {
            const alice = await createUser(prisma, 'alice');

            const response = await as(alice.clerkId)
                .post('/circle')
                .send({ name: 'Mine', allowNewBet: true })
                .expect(201);

            const membership = await prisma.membership.findFirstOrThrow({
                where: { circleId: response.body.id },
            });
            expect(membership).toMatchObject({ userId: alice.id, role: 'ADMIN' });
        });

        it('shows the invite code to members only', async () => {
            const alice = await createUser(prisma, 'alice');
            const outsider = await createUser(prisma, 'outsider');
            const circle = await createCircle(prisma, [alice]);
            await prisma.circle.update({ where: { id: circle.id }, data: { code: 'SECRET' } });

            const member = await as(alice.clerkId).get(`/circle/${circle.id}`).expect(200);
            const stranger = await as(outsider.clerkId).get(`/circle/${circle.id}`).expect(200);

            expect(member.body.code).toBe('SECRET');
            expect(stranger.body.code).toBeNull();
            expect(member.body.memberships).toHaveLength(1);
            expect(stranger.body.memberships).toEqual([]);
        });

        it('lists the distinct years of the circle bets, ascending, to members only', async () => {
            const alice = await createUser(prisma, 'alice');
            const bob = await createUser(prisma, 'bob');
            const outsider = await createUser(prisma, 'outsider');
            const circle = await createCircle(prisma, [alice, bob]);
            const otherCircle = await createCircle(prisma, [outsider]);
            await createBet(prisma, alice, circle, [], 2027);
            await createBet(prisma, alice, circle, [], 2025);
            await createBet(prisma, bob, circle, [], 2027);
            await createBet(prisma, outsider, otherCircle, [], 2020);

            const member = await as(alice.clerkId).get(`/circle/${circle.id}`).expect(200);
            const stranger = await as(outsider.clerkId).get(`/circle/${circle.id}`).expect(200);

            expect(member.body.betYears).toEqual([2025, 2027]);
            expect(stranger.body.betYears).toEqual([]);
        });

        it('returns an empty betYears to a member of a circle without bets', async () => {
            const alice = await createUser(prisma, 'alice');
            const circle = await createCircle(prisma, [alice]);

            const member = await as(alice.clerkId).get(`/circle/${circle.id}`).expect(200);

            expect(member.body.betYears).toEqual([]);
        });

        it('resolves an invite code without exposing the member list', async () => {
            const alice = await createUser(prisma, 'alice');
            const joiner = await createUser(prisma, 'joiner');
            const circle = await createCircle(prisma, [alice]);
            await prisma.circle.update({ where: { id: circle.id }, data: { code: 'JOINME' } });

            const response = await as(joiner.clerkId).get('/circle/code/JOINME').expect(200);

            expect(response.body.id).toBe(circle.id);
            expect(response.body.memberships).toBeUndefined();
        });

        it("refuses another player's circle summaries", async () => {
            const alice = await createUser(prisma, 'alice');
            const bob = await createUser(prisma, 'bob');

            await as(alice.clerkId)
                .get(`/circle/user/${alice.id}/summary?year=${year}`)
                .expect(200);
            await as(alice.clerkId).get(`/circle/user/${bob.id}/summary?year=${year}`).expect(403);
        });
    });

    describe('bets of a former member', () => {
        async function seedFormerMember() {
            await createSeason(prisma, 'betting');
            const owner = await createUser(prisma, 'owner');
            const former = await createUser(prisma, 'former');
            const circle = await createCircle(prisma, [owner, former]);
            await prisma.circle.update({ where: { id: circle.id }, data: { code: 'NEWCODE' } });
            const pick = await createCelebrity(prisma, 'Old Pick');
            const bet = await createBet(prisma, former, circle, [pick]);
            await prisma.membership.deleteMany({ where: { userId: former.id } });
            return { former, bet, pick };
        }

        it('refuses to edit a bet once removed from its circle', async () => {
            const { former, bet, pick } = await seedFormerMember();

            await as(former.clerkId)
                .patch(`/bets/${bet.id}/celebrities`)
                .send({ celebrities: [pick.id] })
                .expect(403);
        });

        it('keeps the circle invite code out of the celebrity fiche', async () => {
            const { former, pick } = await seedFormerMember();

            const response = await as(former.clerkId).get(`/celebrities/${pick.id}`).expect(200);

            expect(response.body.CelebritiesOnBet).toHaveLength(1);
            expect(response.body.CelebritiesOnBet[0].bet.Circle).not.toHaveProperty('code');
        });

        it('keeps the circle invite code out of their bet history', async () => {
            const { former } = await seedFormerMember();

            const response = await as(former.clerkId).get(`/bets/user/${former.id}`).expect(200);

            expect(response.body[0].Circle.name).toBeDefined();
            expect(response.body[0].Circle).not.toHaveProperty('code');
        });
    });
});
