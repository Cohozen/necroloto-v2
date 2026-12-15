import type { PrismaService } from '../src/prisma/prisma.service';

const DAY = 24 * 60 * 60 * 1000;

export async function resetDatabase(prisma: PrismaService): Promise<void> {
    await prisma.$executeRawUnsafe(
        'TRUNCATE "CelebritiesOnBet", "Bet", "Membership", "Circle", "Notification", "PushSubscription", "Celebrity", "Season", "SyncJob", "User" CASCADE',
    );
}

export function createUser(prisma: PrismaService, name: string) {
    return prisma.user.create({
        data: { clerkId: `clerk_${name}`, email: `${name}@test.local`, username: name },
    });
}

/** A circle whose first member is its admin. */
export async function createCircle(
    prisma: PrismaService,
    members: { id: string }[],
    settings: {
        betsVisible?: boolean;
        allowEdit?: boolean;
        allowNewBet?: boolean;
        maxBetCelebrities?: number;
    } = {},
) {
    const [admin, ...others] = members;
    return prisma.circle.create({
        data: {
            name: 'Test circle',
            allowNewBet: settings.allowNewBet ?? false,
            allowEdit: settings.allowEdit ?? false,
            betsVisible: settings.betsVisible ?? true,
            ...(settings.maxBetCelebrities && { maxBetCelebrities: settings.maxBetCelebrities }),
            memberships: {
                create: [
                    { userId: admin.id, role: 'ADMIN' },
                    ...others.map((member) => ({ userId: member.id })),
                ],
            },
        },
    });
}

function seasonDates(phase: 'betting' | 'season-open' | 'closed', now: number) {
    switch (phase) {
        case 'betting':
            return {
                betStart: now - DAY,
                betEnd: now + 10 * DAY,
                open: now + 20 * DAY,
                close: now + 300 * DAY,
            };
        case 'closed':
            return {
                betStart: now - 400 * DAY,
                betEnd: now - 390 * DAY,
                open: now - 380 * DAY,
                close: now - 10 * DAY,
            };
        case 'season-open':
            return {
                betStart: now - 40 * DAY,
                betEnd: now - 30 * DAY,
                open: now - 20 * DAY,
                close: now + 300 * DAY,
            };
    }
}

/**
 * A season for the current UTC year, positioned around now: `betting` (bets
 * open, season not revealed yet), `season-open` (bets closed, revealed) or
 * `closed` (season over). The row can carry another `year` (dates stay around now).
 */
export function createSeason(
    prisma: PrismaService,
    phase: 'betting' | 'season-open' | 'closed',
    year = new Date().getUTCFullYear(),
) {
    const now = Date.now();
    const dates = seasonDates(phase, now);

    return prisma.season.create({
        data: {
            year,
            betStartDate: new Date(dates.betStart),
            betEndDate: new Date(dates.betEnd),
            openDate: new Date(dates.open),
            closeDate: new Date(dates.close),
        },
    });
}

export function createCelebrity(
    prisma: PrismaService,
    name: string,
    fields: {
        birth?: Date;
        death?: Date;
        status?: 'PENDING' | 'APPROVED';
        proposedBy?: string;
    } = {},
) {
    return prisma.celebrity.create({
        data: { name, birth: fields.birth ?? new Date('1950-01-01'), ...fields },
    });
}

export function createBet(
    prisma: PrismaService,
    user: { id: string },
    circle: { id: string },
    celebrities: { id: string }[],
    year = new Date().getUTCFullYear(),
) {
    return prisma.bet.create({
        data: {
            userId: user.id,
            circleId: circle.id,
            year,
            CelebritiesOnBet: {
                create: celebrities.map((celebrity) => ({ celebrityId: celebrity.id })),
            },
        },
    });
}
