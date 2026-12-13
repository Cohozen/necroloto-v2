import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { TEST_ADMIN_HEADER, TEST_CLERK_ID_HEADER } from './fake-clerk-auth.guard';
import { createCelebrity, createUser, resetDatabase } from './fixtures';

describe('PENDING celebrity visibility on GET /celebrities/:id', () => {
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

    async function seedPendingProposal() {
        const proposer = await createUser(prisma, 'proposer');
        const other = await createUser(prisma, 'other');
        const pending = await createCelebrity(prisma, 'Pending Proposal', {
            status: 'PENDING',
            proposedBy: proposer.id,
        });
        return { proposer, other, pending };
    }

    function getCelebrityAs(clerkId: string, celebrityId: string) {
        return request(app.getHttpServer())
            .get(`/celebrities/${celebrityId}`)
            .set(TEST_CLERK_ID_HEADER, clerkId);
    }

    it('shows a pending proposal to its proposer', async () => {
        const { proposer, pending } = await seedPendingProposal();

        const response = await getCelebrityAs(proposer.clerkId, pending.id).expect(200);

        expect(response.body.id).toBe(pending.id);
    });

    it('hides a pending proposal from another player', async () => {
        const { other, pending } = await seedPendingProposal();

        // findOne returns null, which Nest serializes as an empty 200 body.
        const response = await getCelebrityAs(other.clerkId, pending.id).expect(200);

        expect(response.text).toBe('');
    });

    it('shows a pending proposal to a global admin', async () => {
        const { other, pending } = await seedPendingProposal();

        const response = await getCelebrityAs(other.clerkId, pending.id)
            .set(TEST_ADMIN_HEADER, '1')
            .expect(200);

        expect(response.body.id).toBe(pending.id);
    });

    it('hides a proposal without proposer from an account that is not provisioned yet', async () => {
        const orphan = await createCelebrity(prisma, 'Orphan Proposal', { status: 'PENDING' });

        const response = await getCelebrityAs('clerk_not_provisioned', orphan.id).expect(200);

        expect(response.text).toBe('');
    });
});
