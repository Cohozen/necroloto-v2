import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { createCelebrity, createUser, resetDatabase } from './fixtures';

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

        expect(response.body).toMatchObject({ status: 'PENDING' });
        expect(response.body.death).toBeNull();
        const created = await prisma.celebrity.findUniqueOrThrow({
            where: { id: response.body.id },
        });
        expect(created.proposedBy).toBe(player.id);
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

    it.each([
        ['a photo URL', { photo: 'https://tracker.example/pixel.gif' }],
        ['a malformed Wikidata id', { wikidataId: 'Q1&action=edit' }],
        ['an overlong Wikidata id', { wikidataId: `Q${'1'.repeat(30)}` }],
        ['an overlong name', { name: 'x'.repeat(101) }],
    ])('refuses %s', async (_label, fields) => {
        const player = await createUser(prisma, 'player');

        await proposeAs(player.clerkId, { name: 'Somebody', ...fields }).expect(400);
    });

    it("makes a fresh proposal rather than returning another player's pending one", async () => {
        const player = await createUser(prisma, 'player');
        const other = await createUser(prisma, 'other');
        const foreign = await createCelebrity(prisma, 'Same Name', {
            status: 'PENDING',
            proposedBy: other.id,
        });

        const response = await proposeAs(player.clerkId, { name: 'same name' }).expect(201);

        expect(response.body.id).not.toBe(foreign.id);
        const created = await prisma.celebrity.findUniqueOrThrow({
            where: { id: response.body.id },
        });
        expect(created.proposedBy).toBe(player.id);
    });

    it("refuses a Wikidata entity another player's proposal already holds", async () => {
        const player = await createUser(prisma, 'player');
        const other = await createUser(prisma, 'other');
        await prisma.celebrity.create({
            data: { name: 'Held', wikidataId: 'Q42', status: 'PENDING', proposedBy: other.id },
        });

        const response = await proposeAs(player.clerkId, {
            name: 'Held',
            wikidataId: 'Q42',
        }).expect(409);

        expect(JSON.stringify(response.body)).not.toContain(other.id);
    });

    it('reuses an approved celebrity of the same name', async () => {
        const player = await createUser(prisma, 'player');
        const other = await createUser(prisma, 'other');
        const approved = await createCelebrity(prisma, 'Approved Name', { proposedBy: other.id });

        const response = await proposeAs(player.clerkId, { name: 'approved name' }).expect(201);

        expect(response.body.id).toBe(approved.id);
        // Who proposed it stays admin-only.
        expect(response.body).not.toHaveProperty('proposedBy');
        expect(JSON.stringify(response.body)).not.toContain(other.id);
    });
});

describe('GET /celebrities/wikidata/search', () => {
    let app: INestApplication;
    let prisma: PrismaService;

    beforeAll(async () => {
        ({ app, prisma } = await createTestApp());
    });

    afterAll(async () => {
        await app?.close();
    });

    it('refuses an overlong query before calling Wikidata', async () => {
        await resetDatabase(prisma);
        const player = await createUser(prisma, 'player');

        await request(app.getHttpServer())
            .get('/celebrities/wikidata/search')
            .query({ name: 'x'.repeat(151) })
            .set(TEST_CLERK_ID_HEADER, player.clerkId)
            .expect(400);
    });
});
