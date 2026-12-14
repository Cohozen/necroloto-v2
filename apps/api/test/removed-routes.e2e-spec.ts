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

/** Unfiltered or unprotected routes the web never used: they must stay gone. */
describe('Removed routes and circle lookup by code', () => {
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

    async function seed() {
        await createSeason(prisma, 'betting');
        const alice = await createUser(prisma, 'alice');
        const bob = await createUser(prisma, 'bob');
        const circle = await createCircle(prisma, [alice, bob]);
        const pick = await createCelebrity(prisma, 'Some Pick');
        const bet = await createBet(prisma, alice, circle, [pick]);
        return { alice, bob, circle, bet };
    }

    it.each([
        ['get', '/bets'],
        ['get', '/circle'],
        ['post', '/bets/search'],
    ] as const)('answers 404 to %s %s', async (method, url) => {
        const { bob } = await seed();

        await request(app.getHttpServer())
            [method](url)
            .set(TEST_CLERK_ID_HEADER, bob.clerkId)
            .expect(404);
    });

    it.each([
        ['get', (id: string) => `/bets/${id}`],
        ['patch', (id: string) => `/bets/${id}`],
        ['delete', (id: string) => `/bets/${id}`],
    ] as const)('answers 404 to %s /bets/:id', async (method, path) => {
        const { bob, bet } = await seed();

        await request(app.getHttpServer())
            [method](path(bet.id))
            .set(TEST_CLERK_ID_HEADER, bob.clerkId)
            .expect(404);
        expect(await prisma.bet.count({ where: { id: bet.id } })).toBe(1);
    });

    it('answers 404 to the unused admin photo upload', async () => {
        const { bob } = await seed();
        const celebrity = await createCelebrity(prisma, 'Photo Target');

        await request(app.getHttpServer())
            .post(`/celebrities/${celebrity.id}/photo`)
            .set(TEST_CLERK_ID_HEADER, bob.clerkId)
            .attach('file', Buffer.from('not an image'), {
                filename: 'photo.png',
                contentType: 'image/png',
            })
            .expect(404);
    });

    it('serves GET /circle/code/:code without the bets', async () => {
        const { bob, circle } = await seed();
        const code = 'ABC123';
        await prisma.circle.update({ where: { id: circle.id }, data: { code } });

        const response = await request(app.getHttpServer())
            .get(`/circle/code/${code}`)
            .set(TEST_CLERK_ID_HEADER, bob.clerkId)
            .expect(200);

        expect(response.body.id).toBe(circle.id);
        expect(response.body.bets).toBeUndefined();
    });
});
