import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_ADMIN_HEADER, TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { createUser, resetDatabase } from './fixtures';

/** One request may not pull a whole table or send an unbounded search. */
describe('List bounds', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let clerkId: string;

    beforeAll(async () => {
        ({ app, prisma } = await createTestApp());
        await resetDatabase(prisma);
        ({ clerkId } = await createUser(prisma, 'player'));
    });

    afterAll(async () => {
        // app is unset when createTestApp failed: let that error surface alone.
        await app?.close();
    });

    function getAs(url: string) {
        return request(app.getHttpServer()).get(url).set(TEST_CLERK_ID_HEADER, clerkId);
    }

    it.each([
        '/celebrities/catalogue?take=1000',
        '/celebrities/catalogue?skip=-1',
        `/celebrities/catalogue?search=${'x'.repeat(151)}`,
        '/celebrities/deaths/feed?limit=1000',
        `/circle/search?q=${'x'.repeat(151)}`,
        '/circle/search?q=a&q=b',
    ])('refuses GET %s', async (url) => {
        await getAs(url).expect(400);
    });

    it.each(['/celebrities/admin/list?take=1000', '/jobs?limit=1000'])(
        'refuses GET %s to an admin too',
        async (url) => {
            await getAs(url).set(TEST_ADMIN_HEADER, '1').expect(400);
        },
    );

    it('refuses a birth year outside the plausible range', async () => {
        await request(app.getHttpServer())
            .post('/celebrities/search')
            .set(TEST_CLERK_ID_HEADER, clerkId)
            .send({ birthYear: 999999 })
            .expect(400);
    });

    it('serves the default catalogue page', async () => {
        await getAs('/celebrities/catalogue').expect(200);
    });

    it('slows down invite code guessing with 429', async () => {
        for (let attempt = 0; attempt < 20; attempt += 1) {
            await getAs(`/circle/code/GUESS${attempt}`).expect(200);
        }

        await getAs('/circle/code/GUESS20').expect(429);
    });
});
