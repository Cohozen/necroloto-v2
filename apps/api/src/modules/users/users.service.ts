import { createClerkClient } from '@clerk/backend';
import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationEvents, type UserWelcomedEvent } from '../notifications/events';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
    constructor(
        private prisma: PrismaService,
        private events: EventEmitter2,
    ) {}

    /**
     * Emails Clerk has verified for this account. Without CLERK_SECRET_KEY (e2e,
     * misconfigured env) nothing is verified, so no row is ever relinked by email.
     */
    private async verifiedEmails(clerkId: string): Promise<string[]> {
        const secretKey = process.env.CLERK_SECRET_KEY;
        if (!secretKey) return [];
        const user = await createClerkClient({ secretKey }).users.getUser(clerkId);
        return user.emailAddresses
            .filter((address) => address.verification?.status === 'verified')
            .map((address) => address.emailAddress.toLowerCase());
    }

    async create(createUserDto: CreateUserDto, viewerClerkId: string | undefined) {
        // The row is provisioned for the JWT's own account, never another one.
        if (!viewerClerkId || createUserDto.clerkId !== viewerClerkId) {
            throw new ForbiddenException('You can only provision your own account');
        }

        // Idempotent provisioning. A Clerk user may already have a row (re-login),
        // or the same verified email may already exist under a *different* clerkId
        // (e.g. a prod row cloned locally, or a Clerk instance migration). In that
        // case we relink the existing row instead of hitting the unique(email)
        // constraint. The email in the body is client-supplied: relink only when
        // Clerk itself reports that address as verified for this account.
        const existingByClerk = await this.prisma.user.findUnique({
            where: { clerkId: createUserDto.clerkId },
        });
        if (existingByClerk) return existingByClerk;

        if (createUserDto.email) {
            const existingByEmail = await this.prisma.user.findUnique({
                where: { email: createUserDto.email },
            });
            if (existingByEmail) {
                const verified = await this.verifiedEmails(viewerClerkId);
                if (!verified.includes(createUserDto.email.toLowerCase())) {
                    throw new ConflictException('This email belongs to another account');
                }
                return this.prisma.user.update({
                    where: { id: existingByEmail.id },
                    data: {
                        clerkId: createUserDto.clerkId,
                        // Backfill profile fields only when the row lacks them.
                        image: existingByEmail.image ?? createUserDto.image,
                        username: existingByEmail.username ?? createUserDto.username,
                        firstname: existingByEmail.firstname ?? createUserDto.firstname,
                        lastname: existingByEmail.lastname ?? createUserDto.lastname,
                    },
                });
            }
        }

        const created = await this.prisma.user.create({
            data: createUserDto,
        });
        // Genuinely new player (not a re-login or email relink) → welcome them.
        this.events.emit(NotificationEvents.UserWelcomed, {
            userId: created.id,
        } satisfies UserWelcomedEvent);
        return created;
    }

    async findByClerkId(clerkId: string, viewerClerkId: string | undefined) {
        if (clerkId !== viewerClerkId) throw new ForbiddenException("Another player's account");
        return this.prisma.user.findUnique({
            where: { clerkId },
            include: {
                Bets: true,
                Membership: true,
            },
        });
    }

    async update(id: string, updateUserDto: UpdateUserDto, viewerClerkId: string | undefined) {
        const target = await this.prisma.user.findUnique({
            where: { id },
            select: { clerkId: true },
        });
        if (!viewerClerkId || target?.clerkId !== viewerClerkId) {
            throw new ForbiddenException("Another player's account");
        }
        return this.prisma.user.update({
            where: { id },
            data: updateUserDto,
        });
    }
}
