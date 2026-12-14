import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './create-test-app';
import { TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { resetDatabase } from './fixtures';

/** The global ClerkAuthGuard: authenticated by default, viewer resolved once. */
describe('Global auth guard', () => {
    let app: INestApplication;

    beforeAll(async () => {
        let prisma: Awaited<ReturnType<typeof createTestApp>>['prisma'];
        ({ app, prisma } = await createTestApp());
        await resetDatabase(prisma);
    });

    afterAll(async () => {
        // app is unset when createTestApp failed: let that error surface alone.
        await app?.close();
    });

    it('lets the @Public() health check through without a token', async () => {
        await request(app.getHttpServer()).get('/').expect(200);
    });

    it('sends security headers and hides the framework', async () => {
        const response = await request(app.getHttpServer()).get('/').expect(200);

        expect(response.headers['x-content-type-options']).toBe('nosniff');
        expect(response.headers['x-powered-by']).toBeUndefined();
    });

    it('refuses any other route without a token', async () => {
        await request(app.getHttpServer()).get('/notifications').expect(401);
    });

    it('serves an empty list to a signed-in account that is not provisioned yet', async () => {
        const response = await request(app.getHttpServer())
            .get('/notifications')
            .set(TEST_CLERK_ID_HEADER, 'clerk_not_provisioned')
            .expect(200);

        expect(response.body).toEqual([]);
    });

    it('refuses to act as a player before the account is provisioned', async () => {
        await request(app.getHttpServer())
            .post('/circle')
            .set(TEST_CLERK_ID_HEADER, 'clerk_not_provisioned')
            .send({ name: 'Nope', allowNewBet: true })
            .expect(403);
    });
});
