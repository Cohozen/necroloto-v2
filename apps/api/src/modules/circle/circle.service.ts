import { randomInt } from 'node:crypto';
import { ForbiddenException, Injectable } from '@nestjs/common';
import type { CircleVisibility } from '@/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { BetsService } from '../bets/bets.service';
import { type SeasonPhase, SeasonsService } from '../seasons/seasons.service';
import { publicUserSelect } from '../users/public-user.select';
import { CreateCircleDto } from './dto/create-circle.dto';
import { UpdateCircleDto } from './dto/update-circle.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';

/** One podium slot (top 3) in a circle summary. */
export interface PodiumSlot {
    place: 1 | 2 | 3;
    userId: string;
    name: string;
    points: number;
    isYou: boolean;
}

/** Lightweight circle hit for the global search palette. */
export interface CircleSearchResult {
    id: string;
    name: string;
    visibility: CircleVisibility;
    members: number;
    isMember: boolean;
}

/** Per-circle summary for a user (powers the hub + dashboard cards). */
export interface CircleSummary {
    id: string;
    name: string;
    visibility: CircleVisibility;
    members: number;
    myRank: number;
    myPoints: number;
    isLeader: boolean;
    /** Whether members may still edit their bet list (gates the draft). */
    allowEdit: boolean;
    /** Whether new bets may still be created in this circle. */
    allowNewBet: boolean;
    /** Most celebrities a bet of this circle may list. */
    maxBetCelebrities: number;
    /** Whether the season's betting window is currently open for this year. */
    bettingOpen: boolean;
    /** Lifecycle phase of the season for this year (drives the draft UI). */
    seasonPhase: SeasonPhase;
    /** Whether other members' bets may be revealed (now ≥ openDate). */
    revealed: boolean;
    podium: PodiumSlot[];
}

/** Best display name for a user (username → full name). The email stays private. */
function displayName(user: {
    username: string | null;
    firstname: string | null;
    lastname: string | null;
}): string {
    if (user.username) return user.username;
    const full = [user.firstname, user.lastname].filter(Boolean).join(' ').trim();
    if (full) return full;
    return 'Joueur';
}

// Code charset without ambiguous chars (no 0/O, 1/I).
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

@Injectable()
export class CircleService {
    constructor(
        private prisma: PrismaService,
        private bets: BetsService,
        private seasons: SeasonsService,
    ) {}

    async create(createCircleDto: CreateCircleDto, viewerId: string) {
        const { creatorUserId, ...rest } = createCircleDto;
        // The creator is always the caller, so a circle never starts without an admin.
        if (creatorUserId !== undefined && creatorUserId !== viewerId) {
            throw new ForbiddenException('A circle can only be created by yourself');
        }
        const code = await this.generateUniqueCode();

        return this.prisma.circle.create({
            data: {
                ...rest,
                code,
                // The creator becomes the first member, as circle admin.
                memberships: { create: { userId: viewerId, role: 'ADMIN' } },
            },
            include: {
                memberships: {
                    include: {
                        user: { select: publicUserSelect },
                    },
                },
            },
        });
    }

    /** Generates a short, human-friendly invite code unique across circles. */
    private async generateUniqueCode(): Promise<string> {
        for (let attempt = 0; attempt < 10; attempt += 1) {
            const code = Array.from(
                { length: 6 },
                () => CODE_CHARS[randomInt(CODE_CHARS.length)],
            ).join('');
            const existing = await this.prisma.circle.findFirst({ where: { code } });
            if (!existing) return code;
        }
        throw new Error('Could not generate a unique circle code');
    }

    /**
     * Per-circle summaries for a user: member count, my rank/points, top-3 podium.
     * Reuses the bets ranking (single source of truth for leaderboards).
     */
    async findUserSummaries(
        userId: string,
        year: number,
        viewerId: string,
    ): Promise<CircleSummary[]> {
        // Which circles a player is in (private ones included) is theirs to know.
        if (viewerId !== userId) throw new ForbiddenException("Another player's circles");

        const circles = await this.prisma.circle.findMany({
            where: { memberships: { some: { userId } } },
            include: { _count: { select: { memberships: true } } },
        });

        // Season state is global per year (same for every circle).
        const bettingOpen = await this.seasons.isBettingOpen(year);
        const seasonPhase = await this.seasons.getSeasonPhase(year);
        const revealed = await this.seasons.isRevealed(year);

        return Promise.all(
            circles.map(async (circle): Promise<CircleSummary> => {
                const ranked = await this.bets.rankByYearAndCircle(circle.id, year, 'points');
                const mine = ranked.find((bet) => bet.userId === userId);
                const podium: PodiumSlot[] = ranked.slice(0, 3).map((bet, index) => ({
                    place: (index + 1) as 1 | 2 | 3,
                    userId: bet.userId,
                    name: displayName(bet.user),
                    points: bet.total,
                    isYou: bet.userId === userId,
                }));

                return {
                    id: circle.id,
                    name: circle.name,
                    visibility: circle.visibility,
                    members: circle._count.memberships,
                    myRank: mine?.rank ?? 0,
                    myPoints: mine?.total ?? 0,
                    isLeader: mine?.rank === 1,
                    allowEdit: circle.allowEdit,
                    allowNewBet: circle.allowNewBet,
                    maxBetCelebrities: circle.maxBetCelebrities,
                    bettingOpen,
                    seasonPhase,
                    revealed,
                    podium,
                };
            }),
        );
    }

    /** Bets of a circle for the "Paris" tab (viewer-aware secrecy, delegated). */
    listBets(circleId: string, year: number, viewerId: string | null) {
        return this.bets.listVisibleByCircle(circleId, year, viewerId);
    }

    /** A circle's page; its invite code stays reserved to its members. */
    async findOne(id: string, viewerId: string | null) {
        const circle = await this.prisma.circle.findUnique({
            where: { id },
            include: {
                memberships: {
                    include: {
                        user: { select: publicUserSelect },
                    },
                },
            },
        });
        if (!circle) return circle;
        const isMember = circle.memberships.some((membership) => membership.userId === viewerId);
        // Non-members (a public circle opened from search) see neither the code nor who is in it.
        if (!isMember) return { ...circle, code: null, memberships: [], betYears: [] };
        // Years with at least one bet: the web greys out the empty seasons of the year selector.
        const years = await this.prisma.bet.findMany({
            where: { circleId: id },
            distinct: ['year'],
            select: { year: true },
            orderBy: { year: 'asc' },
        });
        return { ...circle, betYears: years.map((bet) => bet.year) };
    }

    /**
     * Name search for the global search palette: public circles + the viewer's
     * own circles (any visibility) matching the query. Lightweight payload.
     */
    async search(query: string, viewerId: string | null): Promise<CircleSearchResult[]> {
        const trimmed = query.trim();
        if (trimmed.length === 0) return [];

        const circles = await this.prisma.circle.findMany({
            where: {
                name: { contains: trimmed, mode: 'insensitive' },
                OR: [
                    { visibility: 'PUBLIC' },
                    ...(viewerId ? [{ memberships: { some: { userId: viewerId } } }] : []),
                ],
            },
            include: {
                _count: { select: { memberships: true } },
                ...(viewerId
                    ? { memberships: { where: { userId: viewerId }, select: { id: true } } }
                    : {}),
            },
            orderBy: { name: 'asc' },
            take: 8,
        });

        return circles.map((circle) => ({
            id: circle.id,
            name: circle.name,
            visibility: circle.visibility,
            members: circle._count.memberships,
            isMember: viewerId ? (circle.memberships?.length ?? 0) > 0 : false,
        }));
    }

    /** Resolves an invite code to its circle, for the join flow: no member list. */
    async findByCode(code: string) {
        return this.prisma.circle.findFirst({ where: { code } });
    }

    async update(id: string, updateCircleDto: UpdateCircleDto) {
        await this.assertCanChangeBetLimit(id, updateCircleDto);
        return this.prisma.circle.update({
            where: { id },
            data: updateCircleDto,
            include: {
                memberships: {
                    include: {
                        user: { select: publicUserSelect },
                    },
                },
            },
        });
    }

    /**
     * The bet limit changes only while bets of the active year can be written: the betting
     * window, or the open season with the circle's "editable list" flag (the value this same
     * update sets, if any). The settings form sends every field, so resending the stored value
     * is not a change.
     */
    private async assertCanChangeBetLimit(id: string, dto: UpdateCircleDto): Promise<void> {
        if (dto.maxBetCelebrities === undefined) return;
        const circle = await this.prisma.circle.findUnique({
            where: { id },
            select: { maxBetCelebrities: true, allowEdit: true },
        });
        if (!circle || circle.maxBetCelebrities === dto.maxBetCelebrities) return;

        const phase = await this.seasons.getSeasonPhase(await this.seasons.getActiveYear());
        if (phase === 'betting') return;
        if (phase === 'season-open' && (dto.allowEdit ?? circle.allowEdit)) return;
        throw new ForbiddenException(
            'La limite de célébrités ne se modifie que pendant la période de paris ou quand la liste est modifiable.',
        );
    }

    async updateMemberRole(circleId: string, userId: string, dto: UpdateMemberRoleDto) {
        if (dto.role !== 'ADMIN') await this.assertNotLastAdmin(circleId, userId);
        return this.prisma.membership.update({
            where: {
                userId_circleId: {
                    userId,
                    circleId,
                },
            },
            data: { role: dto.role },
            include: {
                user: { select: publicUserSelect },
                circle: true,
            },
        });
    }

    async removeMember(circleId: string, userId: string) {
        await this.assertNotLastAdmin(circleId, userId);
        return this.prisma.membership.delete({
            where: {
                userId_circleId: {
                    userId,
                    circleId,
                },
            },
        });
    }

    /** A circle must never be left without an admin (same rule as `MembershipService.remove`). */
    private async assertNotLastAdmin(circleId: string, userId: string): Promise<void> {
        const target = await this.prisma.membership.findUnique({
            where: { userId_circleId: { userId, circleId } },
            select: { role: true },
        });
        if (target?.role !== 'ADMIN') return;
        const adminCount = await this.prisma.membership.count({
            where: { circleId, role: 'ADMIN' },
        });
        if (adminCount === 1) {
            throw new ForbiddenException('Le cercle doit garder au moins un admin.');
        }
    }

    async remove(id: string) {
        return this.prisma.circle.delete({
            where: { id },
        });
    }
}
