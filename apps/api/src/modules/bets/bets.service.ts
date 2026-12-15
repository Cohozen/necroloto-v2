import { deathYear, isTooYoungToBet, MIN_BETTING_AGE } from '@necroloto/shared';
import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CelebritiesService } from '../celebrities/celebrities.service';
import { SeasonsService } from '../seasons/seasons.service';
import { publicUserSelect } from '../users/public-user.select';
import type { RankKeys } from './bets.types';
import { CreateBetDto } from './dto/create-bet.dto';

export type SortByRank = 'points' | 'death';

const betInclude = {
    user: { select: publicUserSelect },
    Circle: true,
    CelebritiesOnBet: { include: { celebrity: true } },
} as const;

@Injectable()
export class BetsService {
    constructor(
        private prisma: PrismaService,
        private celebrities: CelebritiesService,
        private seasons: SeasonsService,
    ) {}

    /**
     * Gates a bet create/edit against the season phase and the circle flags.
     * Betting happens before the season opens, so:
     *  - `betting`      → always allowed (the window IS the betting time);
     *  - `season-open`  → allowed only via the circle "rallonge" flag
     *                     (`allowNewBet` for a new bet, `allowEdit` for an edit);
     *  - `before`/`closed`/`none` → forbidden. A year without a Season row has no
     *    betting window: a bet written for it (a past year, say) could list
     *    celebrities whose death in that year is already known.
     * A bet without a circle has no flags → the phase alone decides.
     */
    private async assertCanBet(
        year: number,
        mode: 'create' | 'edit',
        flag: boolean | undefined,
    ): Promise<void> {
        const phase = await this.seasons.getSeasonPhase(year);
        const allowedByFlag = flag ?? true;
        const newBetMsg = 'Les nouveaux paris sont fermés pour ce cercle.';
        const editMsg = "La liste n'est pas modifiable pour ce cercle.";
        const windowMsg = 'Les paris ne sont pas ouverts pour cette saison.';

        switch (phase) {
            case 'betting':
                return;
            case 'season-open':
                if (!allowedByFlag) {
                    throw new ForbiddenException(mode === 'create' ? newBetMsg : editMsg);
                }
                return;
            default: // 'before' | 'closed' | 'none'
                throw new ForbiddenException(windowMsg);
        }
    }

    /**
     * Checks that every picked id names a celebrity the viewer may see (approved,
     * or a pending proposal of their own) and returns the de-duplicated ids. A
     * free-typed name no longer creates a celebrity: new entries go through
     * `POST /celebrities/propose`, and a rejected or someone else's pending row
     * cannot be slipped into a bet by id.
     */
    private async resolveCelebrityIds(ids: string[], viewerId: string): Promise<string[]> {
        const unique = [...new Set(ids)];
        if (unique.length === 0) return [];
        const visible = await this.prisma.celebrity.findMany({
            where: {
                id: { in: unique },
                OR: [{ status: 'APPROVED' }, { status: 'PENDING', proposedBy: viewerId }],
            },
            select: { id: true },
        });
        if (visible.length !== unique.length) {
            throw new BadRequestException('Célébrité inconnue dans la liste.');
        }
        return unique;
    }

    /** A bet of a circle lists at most the circle's `maxBetCelebrities` picks (de-duplicated ids). */
    private assertWithinCircleLimit(
        celebrityIds: string[],
        circle: { maxBetCelebrities: number } | null,
    ): void {
        if (!circle || celebrityIds.length <= circle.maxBetCelebrities) return;
        throw new BadRequestException(
            `Ce cercle limite les paris à ${circle.maxBetCelebrities} célébrités.`,
        );
    }

    /**
     * Refuses picks that cannot be bet on for this year. We trust the stored
     * `Celebrity.birth`/`death` (no Wikidata call) — a Wikidata proposal is enriched
     * inline, so a freshly added pick already carries its dates here.
     *  - Already deceased: a death in the bet's own year is allowed (it's the winning
     *    pick); only deaths from another year (i.e. dead before the season) are blocked.
     *  - Too young: under 18 on January 1st of the season (decade-scale seasons only).
     *    A missing birth date is let through.
     */
    private async assertPickable(celebrityIds: string[], year: number): Promise<void> {
        if (celebrityIds.length === 0) return;
        const celebrities = await this.prisma.celebrity.findMany({
            where: { id: { in: celebrityIds } },
            select: { name: true, birth: true, death: true },
        });

        const alreadyDead = celebrities.filter((c) => c.death && deathYear(c.death) !== year);
        if (alreadyDead.length > 0) {
            const names = alreadyDead.map((c) => c.name).join(', ');
            throw new BadRequestException(
                `Ces célébrités sont déjà décédées et ne peuvent pas être pariées : ${names}.`,
            );
        }

        const tooYoung = celebrities.filter((c) => c.birth && isTooYoungToBet(c.birth, year));
        if (tooYoung.length > 0) {
            const names = tooYoung.map((c) => c.name).join(', ');
            throw new BadRequestException(
                `Ces célébrités ont moins de ${MIN_BETTING_AGE} ans au 1er janvier ${year} et ne peuvent pas être pariées : ${names}.`,
            );
        }
    }

    async create(createBetDto: CreateBetDto, viewerId: string) {
        const { celebrityIds = [], userId, ...betData } = createBetDto;

        // The bet belongs to the caller, in a circle they are a member of.
        if (userId !== undefined && userId !== viewerId) {
            throw new ForbiddenException('A bet can only be created for yourself');
        }
        const membership = await this.prisma.membership.findFirst({
            where: { circleId: betData.circleId, userId: viewerId },
            include: { circle: true },
        });
        if (!membership) throw new ForbiddenException('Not a member of this circle');
        const { circle } = membership;

        // Gate against the season phase + the circle's "new bets" flag.
        await this.assertCanBet(betData.year, 'create', circle.allowNewBet);

        const ids = await this.resolveCelebrityIds(celebrityIds, viewerId);
        this.assertWithinCircleLimit(ids, circle);
        await this.assertPickable(ids, betData.year);

        let bet: { id: string };
        try {
            bet = await this.prisma.bet.create({
                data: {
                    ...betData,
                    userId: viewerId,
                    CelebritiesOnBet: {
                        create: ids.map((celebrityId) => ({ celebrityId })),
                    },
                },
                include: betInclude,
            });
        } catch (error) {
            // One bet per (userId, circleId, year): a duplicate is a conflict, not a 500.
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                throw new ConflictException('Un pari existe déjà pour cette saison.');
            }
            throw error;
        }

        // A freshly listed celebrity may already be deceased -> score it now.
        await this.scoreCelebrities(ids);
        return this.findOne(bet.id);
    }

    /**
     * Replaces the full celebrity list of a bet (ported from the prod app's
     * updateBetWithCelebrities). pgBouncer-safe: uses a batched transaction
     * instead of an interactive one.
     */
    async replaceCelebrities(betId: string, celebrityIds: string[], viewerId: string) {
        const bet = await this.prisma.bet.findUnique({
            where: { id: betId },
            include: { Circle: true },
        });
        if (!bet) throw new NotFoundException('Bet not found');
        if (bet.userId !== viewerId) throw new ForbiddenException('Not your bet');
        // Circle-less bets are V1 leftovers, kept read-only.
        if (!bet.circleId) throw new ForbiddenException('This bet has no circle');
        // A player removed from the circle keeps their old bet but may not edit it.
        const membership = await this.prisma.membership.findFirst({
            where: { circleId: bet.circleId, userId: viewerId },
            select: { id: true },
        });
        if (!membership) throw new ForbiddenException('Not a member of this circle');

        // Gate against the season phase + the circle's "editable list" flag.
        await this.assertCanBet(bet.year, 'edit', bet.Circle?.allowEdit);

        const ids = await this.resolveCelebrityIds(celebrityIds, viewerId);
        this.assertWithinCircleLimit(ids, bet.Circle);
        await this.assertPickable(ids, bet.year);

        await this.prisma.$transaction([
            // Row lock first: two concurrent replaces would otherwise both delete,
            // then both insert, and keep the union of their picks.
            this.prisma.$queryRaw`SELECT 1 FROM "Bet" WHERE id = ${betId} FOR UPDATE`,
            this.prisma.celebritiesOnBet.deleteMany({ where: { betId } }),
            ...ids.map((celebrityId) =>
                this.prisma.celebritiesOnBet.create({ data: { betId, celebrityId } }),
            ),
            this.prisma.bet.update({
                where: { id: betId },
                data: { updatedAt: new Date() },
            }),
        ]);

        await this.scoreCelebrities(ids);
        return this.findOne(betId);
    }

    /** Recomputes points for each affected celebrity (delegates to the scoring source of truth). */
    private async scoreCelebrities(celebrityIds: string[]): Promise<void> {
        for (const id of celebrityIds) {
            await this.celebrities.recalculatePoints(id);
        }
    }

    /**
     * Leaderboard for a circle and year. Ported from the prod app
     * (RankBetsByYearWithTotalPoints): dense ranking where tied bets share a rank.
     * Ties on the main key (points, or deaths with `sort = 'death'`) are broken by the
     * other one; only bets equal on both share a rank. Deaths count only in the bet's year.
     */
    async rankByYearAndCircle(
        circleId: string,
        year: number,
        sort: SortByRank = 'points',
        viewerId?: string,
    ) {
        const bets = await this.prisma.bet.findMany({
            where: { year, circleId },
            include: betInclude,
        });

        const totals = bets.map((b) => ({
            ...b,
            total: b.CelebritiesOnBet.reduce((acc, c) => acc + c.points, 0),
            deathCount: b.CelebritiesOnBet.filter(
                (c) => !!c.celebrity.death && deathYear(c.celebrity.death) === b.year,
            ).length,
        }));

        const keys = (b: RankKeys) =>
            sort === 'death' ? [b.deathCount, b.total] : [b.total, b.deathCount];
        const compare = (a: RankKeys, b: RankKeys) => {
            const [aMain, aTie] = keys(a);
            const [bMain, bTie] = keys(b);
            return bMain - aMain || bTie - aTie;
        };

        const sorted = [...totals].sort(compare);

        // Keep rosters secret until the season is revealed (now ≥ openDate) and
        // the circle has betsVisible — except the viewer's own bet. Totals/ranks
        // are already computed above, so blanking the picks doesn't affect them.
        const revealed = (await this.seasons.isRevealed(year)) && sorted[0]?.Circle?.betsVisible;

        let currentRank = 1;
        return sorted.map((bet, index) => {
            if (index > 0 && compare(sorted[index - 1], bet) !== 0) currentRank += 1;
            const visible = bet.userId === viewerId || revealed;
            return {
                ...bet,
                rank: currentRank,
                CelebritiesOnBet: visible ? bet.CelebritiesOnBet : [],
            };
        });
    }

    /** The leaderboard route: members only, like the "Paris" tab (non-members get nothing). */
    async rankForViewer(circleId: string, year: number, sort: SortByRank, viewerId: string) {
        const membership = await this.prisma.membership.findFirst({
            where: { circleId, userId: viewerId },
            select: { id: true },
        });
        if (!membership) return [];
        return this.rankByYearAndCircle(circleId, year, sort, viewerId);
    }

    async findOne(id: string) {
        return this.prisma.bet.findUnique({
            where: { id },
            include: {
                user: { select: publicUserSelect },
                Circle: true,
                CelebritiesOnBet: {
                    include: {
                        celebrity: true,
                    },
                },
            },
        });
    }

    /** The caller's own bets, every season (their picks are never secret to them). */
    async findByUser(userId: string, viewerId: string) {
        if (userId !== viewerId) throw new ForbiddenException("Another player's bets are private");

        return this.prisma.bet.findMany({
            where: { userId },
            include: {
                user: true,
                // A former member must not keep the invite code through their history.
                Circle: { omit: { code: true } },
                CelebritiesOnBet: {
                    include: {
                        celebrity: true,
                    },
                },
            },
        });
    }

    /**
     * Bets of a circle/year for the "Paris" tab, viewer-aware: the viewer must
     * be a member; they always see their own bet, but others' bets only once the
     * season is revealed (now ≥ openDate) AND the circle has `betsVisible`.
     * Before reveal the others' picks stay secret.
     */
    async listVisibleByCircle(circleId: string, year: number, viewerId: string | null) {
        if (!viewerId) return [];

        const membership = await this.prisma.membership.findFirst({
            where: { circleId, userId: viewerId },
            select: { id: true },
        });
        if (!membership) return [];

        const circle = await this.prisma.circle.findUnique({
            where: { id: circleId },
            select: { betsVisible: true },
        });
        const revealed = (await this.seasons.isRevealed(year)) && !!circle?.betsVisible;

        const bets = await this.prisma.bet.findMany({
            where: { year, circleId },
            include: betInclude,
        });
        return revealed ? bets : bets.filter((b) => b.userId === viewerId);
    }
}
