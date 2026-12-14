import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../prisma/prisma.service';
import { type MembershipCreatedEvent, NotificationEvents } from '../notifications/events';
import { publicUserSelect } from '../users/public-user.select';
import { CreateMembershipDto } from './dto/create-membership.dto';

@Injectable()
export class MembershipService {
    constructor(
        private prisma: PrismaService,
        private events: EventEmitter2,
    ) {}

    async create(createMembershipDto: CreateMembershipDto, viewerId: string) {
        const { userId, circleId, code } = createMembershipDto;
        if (userId !== undefined && userId !== viewerId) {
            throw new ForbiddenException('You can only join a circle yourself');
        }
        const circle = await this.prisma.circle.findUnique({
            where: { id: circleId },
            select: { code: true },
        });
        if (!circle?.code || circle.code !== code) {
            throw new ForbiddenException('Wrong circle code');
        }

        const membership = await this.prisma.membership.create({
            data: { userId: viewerId, circleId, role: 'MEMBER' },
            include: {
                user: { select: publicUserSelect },
                circle: true,
            },
        });
        this.events.emit(NotificationEvents.MembershipCreated, {
            circleId: membership.circleId,
            userId: membership.userId,
        } satisfies MembershipCreatedEvent);
        return membership;
    }

    async remove(id: string) {
        const membership = await this.prisma.membership.findUnique({
            where: { id },
            select: { role: true, circleId: true },
        });
        if (!membership) throw new NotFoundException('Membership not found');

        // A circle must never be left without an admin.
        if (membership.role === 'ADMIN') {
            const adminCount = await this.prisma.membership.count({
                where: { circleId: membership.circleId, role: 'ADMIN' },
            });
            if (adminCount === 1) {
                throw new ForbiddenException('Impossible de quitter : vous êtes le seul admin');
            }
        }

        return this.prisma.membership.delete({
            where: { id },
        });
    }
}
