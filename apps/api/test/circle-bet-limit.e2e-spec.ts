import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { createCircle, createSeason, createUser, resetDatabase } from './fixtures';

type Phase = 'betting' | 'season-open' | 'closed' | 'none';

describe('Circle bet limit settings', () => {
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

    async function seed(phase: Phase, settings: { allowEdit?: boolean } = {}) {
        if (phase !== 'none') await createSeason(prisma, phase);
        const admin = await createUser(prisma, 'admin');
        const member = await createUser(prisma, 'member');
        const circle = await createCircle(prisma, [admin, member], settings);
        return { admin, member, circle };
    }

    function patchCircle(clerkId: string, circleId: string, body: object) {
        return request(app.getHttpServer())
            .patch(`/circle/${circleId}`)
            .set(TEST_CLERK_ID_HEADER, clerkId)
            .send(body);
    }

    function postCircle(clerkId: string, body: object) {
        return request(app.getHttpServer())
            .post('/circle')
            .set(TEST_CLERK_ID_HEADER, clerkId)
            .send(body);
    }

    async function storedLimit(circleId: string) {
        const circle = await prisma.circle.findUniqueOrThrow({ where: { id: circleId } });
        return circle.maxBetCelebrities;
    }

    describe('PATCH /circle/:id', () => {
        it('changes the limit during the betting window', async () => {
            const { admin, circle } = await seed('betting');

            await patchCircle(admin.clerkId, circle.id, { maxBetCelebrities: 7 }).expect(200);

            expect(await storedLimit(circle.id)).toBe(7);
        });

        it('refuses a change once the season is open without allowEdit', async () => {
            const { admin, circle } = await seed('season-open');

            await patchCircle(admin.clerkId, circle.id, { maxBetCelebrities: 7 }).expect(403);

            expect(await storedLimit(circle.id)).toBe(50);
        });

        it('accepts a change once the season is open when the circle has allowEdit', async () => {
            const { admin, circle } = await seed('season-open', { allowEdit: true });

            await patchCircle(admin.clerkId, circle.id, { maxBetCelebrities: 7 }).expect(200);

            expect(await storedLimit(circle.id)).toBe(7);
        });

        it('accepts a change when the same PATCH turns allowEdit on', async () => {
            const { admin, circle } = await seed('season-open');

            await patchCircle(admin.clerkId, circle.id, {
                maxBetCelebrities: 7,
                allowEdit: true,
            }).expect(200);

            expect(await storedLimit(circle.id)).toBe(7);
        });

        it('refuses a change when the same PATCH turns allowEdit off', async () => {
            const { admin, circle } = await seed('season-open', { allowEdit: true });

            await patchCircle(admin.clerkId, circle.id, {
                maxBetCelebrities: 7,
                allowEdit: false,
            }).expect(403);

            expect(await storedLimit(circle.id)).toBe(50);
        });

        it.each<Phase>(['closed', 'none'])(
            'refuses a change when the season phase is %s',
            async (phase) => {
                const { admin, circle } = await seed(phase, { allowEdit: true });

                await patchCircle(admin.clerkId, circle.id, { maxBetCelebrities: 7 }).expect(403);

                expect(await storedLimit(circle.id)).toBe(50);
            },
        );

        it.each<Phase>(['season-open', 'closed', 'none'])(
            'accepts resending the stored value when the phase is %s',
            async (phase) => {
                const { admin, circle } = await seed(phase);

                await patchCircle(admin.clerkId, circle.id, {
                    maxBetCelebrities: 50,
                    name: 'Renamed',
                }).expect(200);

                expect(await storedLimit(circle.id)).toBe(50);
            },
        );

        it.each([0, 101, '7', 2.5, null])('rejects %p with 400', async (value) => {
            const { admin, circle } = await seed('betting');

            await patchCircle(admin.clerkId, circle.id, { maxBetCelebrities: value }).expect(400);

            expect(await storedLimit(circle.id)).toBe(50);
        });

        it('refuses a plain member', async () => {
            const { member, circle } = await seed('betting');

            await patchCircle(member.clerkId, circle.id, { maxBetCelebrities: 7 }).expect(403);

            expect(await storedLimit(circle.id)).toBe(50);
        });
    });

    describe('POST /circle', () => {
        it('stores the requested limit', async () => {
            const admin = await createUser(prisma, 'admin');

            const response = await postCircle(admin.clerkId, {
                name: 'Limited',
                allowNewBet: false,
                maxBetCelebrities: 10,
            }).expect(201);

            expect(await storedLimit(response.body.id)).toBe(10);
        });

        it('defaults to 50 when omitted', async () => {
            const admin = await createUser(prisma, 'admin');

            const response = await postCircle(admin.clerkId, {
                name: 'Default',
                allowNewBet: false,
            }).expect(201);

            expect(await storedLimit(response.body.id)).toBe(50);
        });

        it('creates with a limit whatever the season phase', async () => {
            await createSeason(prisma, 'closed');
            const admin = await createUser(prisma, 'admin');

            const response = await postCircle(admin.clerkId, {
                name: 'Late',
                allowNewBet: false,
                maxBetCelebrities: 12,
            }).expect(201);

            expect(await storedLimit(response.body.id)).toBe(12);
        });

        it.each([0, 101, null])('rejects %p with 400', async (value) => {
            const admin = await createUser(prisma, 'admin');

            await postCircle(admin.clerkId, {
                name: 'Bad',
                allowNewBet: false,
                maxBetCelebrities: value,
            }).expect(400);

            expect(await prisma.circle.count()).toBe(0);
        });
    });

    describe('GET /circle/user/:userId/summary', () => {
        it('carries the circle limit', async () => {
            await createSeason(prisma, 'betting');
            const alice = await createUser(prisma, 'alice');
            await createCircle(prisma, [alice]);
            await prisma.circle.updateMany({ data: { maxBetCelebrities: 12 } });

            const response = await request(app.getHttpServer())
                .get(`/circle/user/${alice.id}/summary`)
                .set(TEST_CLERK_ID_HEADER, alice.clerkId)
                .expect(200);

            expect(response.body).toHaveLength(1);
            expect(response.body[0].maxBetCelebrities).toBe(12);
        });
    });
});
