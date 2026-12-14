import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { createCircle, createUser, resetDatabase } from './fixtures';

describe('Circle administration', () => {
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

    async function seed() {
        const admin = await createUser(prisma, 'admin');
        const member = await createUser(prisma, 'member');
        const circle = await createCircle(prisma, [admin, member]);
        return { admin, member, circle };
    }

    function as(clerkId: string) {
        const server = app.getHttpServer();
        return {
            post: (url: string) => request(server).post(url).set(TEST_CLERK_ID_HEADER, clerkId),
            patch: (url: string) => request(server).patch(url).set(TEST_CLERK_ID_HEADER, clerkId),
            delete: (url: string) => request(server).delete(url).set(TEST_CLERK_ID_HEADER, clerkId),
        };
    }

    it('refuses to remove the last admin through the members route', async () => {
        const { admin, circle } = await seed();

        await as(admin.clerkId).delete(`/circle/${circle.id}/members/${admin.id}`).expect(403);

        expect(await prisma.membership.count({ where: { circleId: circle.id } })).toBe(2);
    });

    it('refuses to demote the last admin', async () => {
        const { admin, circle } = await seed();

        await as(admin.clerkId)
            .patch(`/circle/${circle.id}/members/${admin.id}`)
            .send({ role: 'MEMBER' })
            .expect(403);
    });

    it('lets an admin step down once another admin exists', async () => {
        const { admin, member, circle } = await seed();
        await as(admin.clerkId)
            .patch(`/circle/${circle.id}/members/${member.id}`)
            .send({ role: 'ADMIN' })
            .expect(200);

        await as(admin.clerkId)
            .patch(`/circle/${circle.id}/members/${admin.id}`)
            .send({ role: 'MEMBER' })
            .expect(200);
    });

    it('still removes a plain member', async () => {
        const { admin, member, circle } = await seed();

        await as(admin.clerkId).delete(`/circle/${circle.id}/members/${member.id}`).expect(200);
    });

    it('no longer serves POST /circle/:id/members (adding a player without their consent)', async () => {
        const { admin, circle } = await seed();
        const outsider = await createUser(prisma, 'outsider');

        await as(admin.clerkId)
            .post(`/circle/${circle.id}/members`)
            .send({ userId: outsider.id })
            .expect(404);
    });

    it('generates the invite code and refuses a chosen one', async () => {
        const { admin } = await seed();
        const body = { name: 'New circle', allowNewBet: true };

        await as(admin.clerkId)
            .post('/circle')
            .send({ ...body, code: 'AAAAAA' })
            .expect(400);
        const response = await as(admin.clerkId).post('/circle').send(body).expect(201);

        expect(response.body.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    });

    it('refuses an invite code change on update', async () => {
        const { admin, circle } = await seed();

        await as(admin.clerkId).patch(`/circle/${circle.id}`).send({ code: 'AAAAAA' }).expect(400);
    });

    it('keeps invite codes unique in the database', async () => {
        const { circle } = await seed();
        await prisma.circle.update({ where: { id: circle.id }, data: { code: 'DUPL23' } });

        await expect(
            prisma.circle.create({ data: { name: 'Clash', allowNewBet: true, code: 'DUPL23' } }),
        ).rejects.toThrow();
    });
});
