import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { createUser, resetDatabase } from './fixtures';

/** The server POSTs to every stored endpoint: only browser push services are accepted. */
describe('POST /push/subscribe', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    const keys = {
        p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
        auth: 'tBHItJI5svbpez7KI4CCXg',
    };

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

    function subscribeAs(clerkId: string, endpoint: string) {
        return request(app.getHttpServer())
            .post('/push/subscribe')
            .set(TEST_CLERK_ID_HEADER, clerkId)
            .send({ endpoint, keys });
    }

    it('stores a browser push service endpoint', async () => {
        const player = await createUser(prisma, 'player');

        await subscribeAs(player.clerkId, 'https://fcm.googleapis.com/fcm/send/abc').expect(204);

        expect(await prisma.pushSubscription.count({ where: { userId: player.id } })).toBe(1);
    });

    it.each([
        'http://fcm.googleapis.com/fcm/send/abc',
        'https://169.254.169.254/latest/meta-data',
        'https://api.railway.internal/hook',
        'https://fcm.googleapis.com.evil.example/x',
    ])('refuses %s', async (endpoint) => {
        const player = await createUser(prisma, 'player');

        await subscribeAs(player.clerkId, endpoint).expect(400);

        expect(await prisma.pushSubscription.count()).toBe(0);
    });

    it('keeps only the ten newest devices of a player', async () => {
        const player = await createUser(prisma, 'player');

        for (let index = 0; index < 12; index += 1) {
            await subscribeAs(
                player.clerkId,
                `https://updates.push.services.mozilla.com/wpush/v2/${index}`,
            ).expect(204);
        }

        expect(await prisma.pushSubscription.count({ where: { userId: player.id } })).toBe(10);
    });
});
