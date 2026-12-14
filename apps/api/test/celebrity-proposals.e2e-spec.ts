import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { createUser, resetDatabase } from './fixtures';

/**
 * A PENDING proposal still scores, so a death date typed by the player would
 * turn an invented celebrity into points. Only Wikidata or an admin records a
 * death.
 */
describe('POST /celebrities/propose', () => {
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

    function proposeAs(clerkId: string, body: object) {
        return request(app.getHttpServer())
            .post('/celebrities/propose')
            .set(TEST_CLERK_ID_HEADER, clerkId)
            .send(body);
    }

    it('creates a manual proposal as PENDING for its proposer', async () => {
        const player = await createUser(prisma, 'player');

        const response = await proposeAs(player.clerkId, {
            name: 'Manual Proposal',
            birth: '1940-05-01',
        }).expect(201);

        expect(response.body).toMatchObject({ status: 'PENDING', proposedBy: player.id });
        expect(response.body.death).toBeNull();
    });

    it('refuses a death date sent by the player', async () => {
        const player = await createUser(prisma, 'player');

        await proposeAs(player.clerkId, {
            name: 'Invented Celebrity',
            birth: '1940-05-01',
            death: `${year}-02-01`,
        }).expect(400);

        expect(await prisma.celebrity.count()).toBe(0);
    });
});
