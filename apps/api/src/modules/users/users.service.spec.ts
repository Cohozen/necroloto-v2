import { createClerkClient } from '@clerk/backend';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from './users.service';

jest.mock('../../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('@clerk/backend', () => ({ createClerkClient: jest.fn() }));

const createClerkClientMock = createClerkClient as jest.MockedFunction<typeof createClerkClient>;

describe('UsersService.create', () => {
    const user = { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() };
    const prisma = { user } as unknown as PrismaService;
    const events = { emit: jest.fn() } as unknown as EventEmitter2;
    const service = new UsersService(prisma, events);

    function clerkReports(addresses: { emailAddress: string; status: string }[]) {
        createClerkClientMock.mockReturnValue({
            users: {
                getUser: jest.fn().mockResolvedValue({
                    emailAddresses: addresses.map(({ emailAddress, status }) => ({
                        emailAddress,
                        verification: { status },
                    })),
                }),
            },
        } as never);
    }

    beforeEach(() => {
        jest.resetAllMocks();
        process.env.CLERK_SECRET_KEY = 'sk_test';
        user.findUnique.mockResolvedValue(null);
        user.create.mockImplementation(({ data }) => Promise.resolve({ id: 'user-1', ...data }));
    });

    afterAll(() => {
        delete process.env.CLERK_SECRET_KEY;
    });

    it('keeps an email Clerk reports verified for the account', async () => {
        clerkReports([{ emailAddress: 'Alice@Example.test', status: 'verified' }]);

        await service.create(
            { clerkId: 'clerk_alice', email: 'alice@example.test' },
            'clerk_alice',
        );

        expect(user.create).toHaveBeenCalledWith({
            data: { clerkId: 'clerk_alice', email: 'alice@example.test' },
        });
    });

    it('drops an email Clerk has not verified for the account', async () => {
        clerkReports([{ emailAddress: 'alice@example.test', status: 'unverified' }]);

        await service.create(
            { clerkId: 'clerk_alice', email: 'someone-else@example.test' },
            'clerk_alice',
        );

        expect(user.create).toHaveBeenCalledWith({ data: { clerkId: 'clerk_alice', email: null } });
    });
});
