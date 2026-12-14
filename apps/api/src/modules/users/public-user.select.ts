import type { Prisma } from '@/prisma/client';

/**
 * The fields of another player that any payload may carry: what a name and an
 * avatar need, never the email or the Clerk id. A player's own full row only
 * comes from their own routes (`GET /users/clerk/:clerkId`, `GET /bets/user/:userId`).
 */
export const publicUserSelect = {
    id: true,
    username: true,
    firstname: true,
    lastname: true,
    image: true,
} satisfies Prisma.UserSelect;
