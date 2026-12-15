import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    initialsOf,
    inProgressSeasonYear,
    isSeasonRevealed,
    monthYearLabel,
    nextCountdownTarget,
    pickCircleYearTabs,
    relativeDayLabel,
    seasonStatus,
    toAdminCelebrity,
    toCelebrityDetail,
    toCelebritySummary,
    toCircleMember,
    toCircleSummary,
    toDeathFeedEntry,
    toHubCircle,
    toLeaderboardEntry,
    toLeaderPicks,
    toMemberRole,
    toSeason,
    userDisplayName,
} from './adapters';
import type {
    ApiBet,
    ApiCelebrity,
    ApiCelebrityDetail,
    ApiCelebrityListItem,
    ApiMembership,
    ApiPublicUser,
    ApiSeason,
    CircleSummaryDto,
    PodiumSlotDto,
    RankedBet,
} from './types';

const NOW = new Date('2026-06-15T12:00:00Z');

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
});

afterEach(() => {
    vi.useRealTimers();
});

const publicUser = (overrides: Partial<ApiPublicUser> = {}): ApiPublicUser => ({
    id: 'u1',
    username: 'alice',
    firstname: null,
    lastname: null,
    image: null,
    ...overrides,
});

const celebrity = (overrides: Partial<ApiCelebrity> = {}): ApiCelebrity => ({
    id: 'c1',
    name: 'Jane Doe',
    birth: '1950-01-01T00:00:00.000Z',
    death: null,
    photo: null,
    wikidataId: null,
    role: null,
    category: null,
    nationality: null,
    gender: null,
    status: 'APPROVED',
    ...overrides,
});

const season = (overrides: Partial<ApiSeason> = {}): ApiSeason => ({
    id: 's1',
    year: 2026,
    name: null,
    betStartDate: '2026-01-01T00:00:00.000Z',
    betEndDate: '2026-02-01T00:00:00.000Z',
    openDate: '2026-03-01T00:00:00.000Z',
    closeDate: '2026-12-31T00:00:00.000Z',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...overrides,
});

const podiumSlot = (overrides: Partial<PodiumSlotDto> = {}): PodiumSlotDto => ({
    place: 2,
    userId: 'u2',
    name: 'Bob Martin',
    points: 7,
    isYou: false,
    ...overrides,
});

const circleSummary = (overrides: Partial<CircleSummaryDto> = {}): CircleSummaryDto => ({
    id: 'circle1',
    name: 'Les Amis',
    visibility: 'PRIVATE',
    members: 4,
    myRank: 2,
    myPoints: 9,
    isLeader: false,
    allowEdit: false,
    allowNewBet: true,
    maxBetCelebrities: 50,
    bettingOpen: true,
    seasonPhase: 'betting',
    revealed: false,
    podium: [podiumSlot({ place: 1, userId: 'u9', name: 'Zoe Ray', points: 12 }), podiumSlot()],
    ...overrides,
});

describe('initialsOf', () => {
    it('takes the first and last word initials', () => {
        expect(initialsOf('Jean Pierre Dupont')).toBe('JD');
    });

    it('takes two letters of a single word', () => {
        expect(initialsOf('alice')).toBe('AL');
    });

    it('returns ?? for an empty or blank name', () => {
        expect(initialsOf('')).toBe('??');
        expect(initialsOf('   ')).toBe('??');
    });
});

describe('userDisplayName', () => {
    it('prefers the username', () => {
        expect(userDisplayName({ username: 'alice', firstname: 'A', lastname: 'B' })).toBe('alice');
    });

    it('falls back to the full name', () => {
        expect(userDisplayName({ username: null, firstname: 'Ada', lastname: 'Lovelace' })).toBe(
            'Ada Lovelace',
        );
        expect(userDisplayName({ username: null, firstname: 'Ada', lastname: null })).toBe('Ada');
    });

    it('falls back to the email local part, then to "Joueur"', () => {
        expect(
            userDisplayName({
                username: null,
                firstname: null,
                lastname: null,
                email: 'ada@example.com',
            }),
        ).toBe('ada');
        expect(userDisplayName({ username: null, firstname: null, lastname: null })).toBe('Joueur');
    });
});

describe('toMemberRole', () => {
    it('lowercases the role, MEMBER included', () => {
        expect(toMemberRole('ADMIN')).toBe('admin');
        expect(toMemberRole('MEMBER')).toBe('member');
    });
});

describe('toCircleMember', () => {
    const membership = (overrides: Partial<ApiMembership> = {}): ApiMembership => ({
        id: 'm1',
        userId: 'u1',
        circleId: 'circle1',
        role: 'MEMBER',
        joinedAt: '2026-01-01T00:00:00.000Z',
        user: publicUser(),
        ...overrides,
    });

    it('maps rank and points from the ranked bet and flags you / creator', () => {
        const ranked = { rank: 3, total: 11 } as RankedBet;
        expect(toCircleMember(membership({ role: 'ADMIN' }), ranked, 'u1', 'u1')).toEqual({
            id: 'u1',
            name: 'alice',
            handle: '@alice',
            initials: 'AL',
            rank: 3,
            points: 11,
            role: 'admin',
            isYou: true,
            isCreator: true,
        });
    });

    it('flags you and the creator independently when they are different users', () => {
        const asYou = toCircleMember(membership(), undefined, 'u1', 'creator');
        expect(asYou.isYou).toBe(true);
        expect(asYou.isCreator).toBe(false);
        const asCreator = toCircleMember(membership(), undefined, 'me', 'u1');
        expect(asCreator.isYou).toBe(false);
        expect(asCreator.isCreator).toBe(true);
    });

    it('defaults to rank 0 / 0 points without a bet and does not flag others', () => {
        const member = toCircleMember(membership(), undefined, 'other', 'someone');
        expect(member.rank).toBe(0);
        expect(member.points).toBe(0);
        expect(member.isYou).toBe(false);
        expect(member.isCreator).toBe(false);
        expect(member.role).toBe('member');
    });

    it('builds the handle from the display name when there is no username', () => {
        const user = publicUser({ username: null, firstname: 'Ada', lastname: 'Lovelace' });
        expect(toCircleMember(membership({ user }), undefined, undefined, undefined).handle).toBe(
            '@ada_lovelace',
        );
    });

    it('falls back to @joueur when the slug is empty', () => {
        const user = publicUser({ username: '!!!' });
        expect(toCircleMember(membership({ user }), undefined, undefined, undefined).handle).toBe(
            '@joueur',
        );
    });
});

describe('monthYearLabel', () => {
    it('formats a French short month and the year', () => {
        const label = monthYearLabel('2024-12-10T00:00:00.000Z');
        expect(label).toContain('2024');
        expect(label.toLowerCase()).toContain('déc');
    });
});

describe('relativeDayLabel', () => {
    const now = new Date('2026-06-15T12:00:00Z');

    it('says today for less than a day, and for a future date', () => {
        expect(relativeDayLabel('2026-06-15T00:00:00Z', now)).toBe("aujourd'hui");
        expect(relativeDayLabel('2026-06-20T00:00:00Z', now)).toBe("aujourd'hui");
    });

    it('says yesterday for one full day', () => {
        expect(relativeDayLabel('2026-06-14T12:00:00Z', now)).toBe('hier');
    });

    it('counts days beyond', () => {
        expect(relativeDayLabel('2026-06-13T12:00:00Z', now)).toBe('il y a 2 j');
    });

    it('defaults now to the current time', () => {
        expect(relativeDayLabel('2026-06-10T12:00:00Z')).toBe('il y a 5 j');
    });
});

describe('toHubCircle', () => {
    it('marks the leader with the lead state, tag and #1', () => {
        const hub = toHubCircle(circleSummary({ myRank: 1, isLeader: true, myPoints: 12 }));
        expect(hub.myRank).toBe('#1');
        expect(hub.rankState).toBe('lead');
        expect(hub.tag).toBe('En tête');
        expect(hub.points).toBe(12);
    });

    it('uses mid for ranks 2 and 3, low beyond', () => {
        expect(toHubCircle(circleSummary({ myRank: 2 })).rankState).toBe('mid');
        expect(toHubCircle(circleSummary({ myRank: 3 })).rankState).toBe('mid');
        expect(toHubCircle(circleSummary({ myRank: 4 })).rankState).toBe('low');
    });

    it('shows a dash and low state when I have no bet (rank 0), without tag', () => {
        const hub = toHubCircle(circleSummary({ myRank: 0 }));
        expect(hub.myRank).toBe('—');
        expect(hub.rankState).toBe('low');
        expect(hub.tag).toBeUndefined();
    });

    it('maps the podium: "Vous" for me (neon), magenta ring for first place', () => {
        const hub = toHubCircle(
            circleSummary({
                podium: [
                    podiumSlot({ place: 1, name: 'Zoe Ray' }),
                    podiumSlot({ place: 2, name: 'Alice Wu', isYou: true }),
                    podiumSlot({ place: 3, name: 'Cy Dan' }),
                ],
            }),
        );
        expect(hub.podium).toEqual([
            { place: 1, name: 'Zoe Ray', initials: 'ZR', points: 7, ring: 'mag' },
            { place: 2, name: 'Vous', initials: 'AW', points: 7, ring: 'neon' },
            { place: 3, name: 'Cy Dan', initials: 'CD', points: 7, ring: undefined },
        ]);
    });
});

describe('toCircleSummary', () => {
    it('maps the card fields and the avatar stack', () => {
        const summary = toCircleSummary(
            circleSummary({
                podium: [
                    podiumSlot({ place: 1, userId: 'u9', name: 'Zoe Ray' }),
                    podiumSlot({ place: 2, userId: 'u2', isYou: true }),
                    podiumSlot({ place: 3, userId: 'u3', name: 'Cy Dan' }),
                ],
            }),
        );
        expect(summary).toMatchObject({
            id: 'circle1',
            name: 'Les Amis',
            members: 4,
            rank: 2,
            points: 9,
            isLeader: false,
        });
        expect(summary.topMembers).toEqual([
            { id: 'u9', initials: 'ZR', ring: 'mag' },
            { id: 'u2', initials: 'BM', ring: 'neon' },
            { id: 'u3', initials: 'CD', ring: undefined },
        ]);
    });
});

describe('toLeaderboardEntry', () => {
    const ranked = {
        id: 'bet1',
        userId: 'u1',
        user: publicUser(),
        rank: 2,
        total: 8,
        deathCount: 3,
        CelebritiesOnBet: [{}, {}, {}, {}],
    } as unknown as RankedBet;

    it('maps rank, points, hits and the number of picks', () => {
        expect(toLeaderboardEntry(ranked, 'u1')).toEqual({
            id: 'bet1',
            name: 'alice',
            initials: 'AL',
            rank: 2,
            points: 8,
            hits: 3,
            bets: 4,
            isYou: true,
        });
    });

    it('does not flag you without a matching or known current user', () => {
        expect(toLeaderboardEntry(ranked, 'other').isYou).toBe(false);
        expect(toLeaderboardEntry(ranked).isYou).toBe(false);
    });
});

describe('toAdminCelebrity', () => {
    const item = (overrides: Partial<ApiCelebrityListItem> = {}): ApiCelebrityListItem => ({
        ...celebrity(),
        CelebritiesOnBet: [{ points: 0 }, { points: 0 }],
        ...overrides,
    });

    it('maps a living celebrity with the potential points of the current year', () => {
        // Born 1950-01-01, hypothetical death 2026-12-31: 76 years -> 2 points.
        expect(
            toAdminCelebrity(item({ role: 'Actrice', wikidataId: 'Q1', gender: 'Femme' })),
        ).toEqual({
            id: 'c1',
            name: 'Jane Doe',
            role: 'Actrice',
            born: 1950,
            status: 'alive',
            proposalStatus: 'approved',
            hasWikidata: true,
            gender: 'Femme',
            photo: undefined,
            points: 2,
            bettors: 2,
        });
    });

    it('scores a deceased celebrity from the real death date', () => {
        // Born 1950-01-01, died 2000-06-01: 50 years -> 5 points.
        const admin = toAdminCelebrity(item({ death: '2000-06-01T00:00:00.000Z' }));
        expect(admin.status).toBe('deceased');
        expect(admin.points).toBe(5);
    });

    it('handles missing birth (born 0, no points) and the pending / rejected statuses', () => {
        const unknown = toAdminCelebrity(item({ birth: null, status: 'PENDING' }));
        expect(unknown.born).toBe(0);
        expect(unknown.points).toBe(0);
        expect(unknown.proposalStatus).toBe('pending');
        expect(toAdminCelebrity(item({ status: 'REJECTED' })).proposalStatus).toBe('rejected');
        expect(unknown.role).toBe('');
        expect(unknown.hasWikidata).toBe(false);
    });
});

describe('toCelebritySummary', () => {
    it('computes the current age of a living celebrity from now', () => {
        // 1950-01-01 -> 2026-06-15: 76.
        const summary = toCelebritySummary(celebrity({ category: 'Cinéma' }), 2026);
        expect(summary.age).toBe(76);
        expect(summary.born).toBe(1950);
        expect(summary.status).toBe('alive');
        expect(summary.category).toBe('Cinéma');
    });

    it('computes the age at death for a deceased celebrity', () => {
        const summary = toCelebritySummary(celebrity({ death: '2010-01-01T00:00:00.000Z' }), 2026);
        expect(summary.age).toBe(60);
        expect(summary.status).toBe('deceased');
    });

    it('does not count a birthday that has not happened yet (UTC dates)', () => {
        // 1950-06-16 -> 2026-06-15: still 75.
        expect(toCelebritySummary(celebrity({ birth: '1950-06-16T00:00:00.000Z' }), 2026).age).toBe(
            75,
        );
        // 1950-06-15 -> 2026-06-15: birthday today, 76.
        expect(toCelebritySummary(celebrity({ birth: '1950-06-15T00:00:00.000Z' }), 2026).age).toBe(
            76,
        );
    });

    it('returns age 0 and born 0 without a birth date, nulls become undefined', () => {
        const summary = toCelebritySummary(celebrity({ birth: null }), 2026);
        expect(summary.age).toBe(0);
        expect(summary.born).toBe(0);
        expect(summary.role).toBeUndefined();
        expect(summary.photo).toBeUndefined();
        expect(summary.proposalStatus).toBe('approved');
    });
});

describe('toCelebritySummary: under-18 picks', () => {
    it('flags a celebrity under 18 on January 1st of a decade-scale season', () => {
        const birth = '2009-01-02T00:00:00.000Z'; // turns 18 on 2027-01-02
        expect(toCelebritySummary(celebrity({ birth }), 2027).tooYoung).toBe(true);
        expect(
            toCelebritySummary(celebrity({ birth: '2009-01-01T00:00:00.000Z' }), 2027).tooYoung,
        ).toBe(false);
    });

    it('never flags a legacy season nor an unknown birth date', () => {
        const minor = celebrity({ birth: '2015-06-15T00:00:00.000Z' });
        expect(toCelebritySummary(minor, 2026).tooYoung).toBe(false);
        expect(toCelebritySummary(celebrity({ birth: null }), 2027).tooYoung).toBe(false);
    });
});

describe('potential points of a living celebrity', () => {
    it('uses the season year of the fiche, so the 2027 scale shows while betting for 2027', () => {
        vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
        // Born 1940-06-15: 86 on 2026-12-31 (legacy: 1 point), 87 on 2027-12-31 (decade: 2).
        const living = {
            ...celebrity({ birth: '1940-06-15T00:00:00.000Z' }),
            CelebritiesOnBet: [],
        };
        expect(toCelebrityDetail(living, new Set(), 'me', 2026).points).toBe(1);
        expect(toCelebrityDetail(living, new Set(), 'me', 2027).points).toBe(2);
    });

    it('uses the UTC year of now, not the local one', () => {
        // 2026-12-31T23:30Z is already 2027 in Europe/Paris. Born 1962-06-15: aged 64 on
        // 2026-12-31 (4 points) but 65 on 2027-12-31 (3 points).
        vi.setSystemTime(new Date('2026-12-31T23:30:00Z'));
        const item: ApiCelebrityListItem = {
            ...celebrity({ birth: '1962-06-15T00:00:00.000Z' }),
            CelebritiesOnBet: [],
        };
        expect(toAdminCelebrity(item).points).toBe(4);
    });
});

describe('toCelebrityDetail', () => {
    const bettorEntry = (
        betId: string,
        userId: string,
        year: number,
        points: number,
        circleId: string | null = 'circle1',
        name = 'alice',
    ): ApiCelebrityDetail['CelebritiesOnBet'][number] => ({
        betId,
        celebrityId: 'c1',
        points,
        bet: {
            id: betId,
            userId,
            circleId,
            year,
            user: publicUser({ id: userId, username: name }),
            Circle: circleId
                ? ({
                      id: circleId,
                      name: 'Les Amis',
                  } as ApiCelebrityDetail['CelebritiesOnBet'][number]['bet']['Circle'])
                : null,
        },
    });

    const detail = (
        entries: ApiCelebrityDetail['CelebritiesOnBet'],
        overrides: Partial<ApiCelebrity> = {},
    ): ApiCelebrityDetail => ({ ...celebrity(overrides), CelebritiesOnBet: entries });

    const mine = new Set(['circle1']);

    it('maps the hero of a living celebrity with the potential points', () => {
        const result = toCelebrityDetail(
            detail([], { role: 'Acteur', wikidataId: 'Q42' }),
            mine,
            'me',
            2026,
        );
        expect(result).toMatchObject({
            id: 'c1',
            status: 'alive',
            points: 2,
            age: 76,
            born: 1950,
            role: 'Acteur',
            wikidataId: 'Q42',
            deathLabel: undefined,
            bettors: [],
            impactedBettors: 0,
        });
    });

    it('shows a potential bettor row on the scale of its bet year', () => {
        // Born 1940-06-15: 86 on 2026-12-31 (legacy: 1 point), 87 on 2027-12-31 (decade: 2).
        const result = toCelebrityDetail(
            detail([bettorEntry('b2027', 'me', 2027, 0)], { birth: '1940-06-15T00:00:00.000Z' }),
            mine,
            'me',
            2026,
        );
        expect(result.points).toBe(1);
        expect(result.bettors[0]).toMatchObject({ outcome: 'potential', points: 2 });
    });

    it('renders a French long death date and the awarded points', () => {
        const result = toCelebrityDetail(
            detail([], { death: '2026-03-12T00:00:00.000Z' }),
            mine,
            'me',
            2026,
        );
        expect(result.status).toBe('deceased');
        expect(result.deathLabel).toBe('12 mars 2026');
        expect(result.points).toBe(2); // 76 at death
    });

    it('keeps only bettors from my circles', () => {
        const result = toCelebrityDetail(
            detail([
                bettorEntry('b1', 'u1', 2026, 0, 'circle1'),
                bettorEntry('b2', 'u2', 2026, 0, 'circle2'),
                bettorEntry('b3', 'u3', 2026, 0, null),
            ]),
            mine,
            'me',
            2026,
        );
        expect(result.bettors.map((b) => b.id)).toEqual(['b1']);
    });

    it('marks my own row "Vous"/ME and shows the circle name', () => {
        const result = toCelebrityDetail(
            detail([bettorEntry('b1', 'me', 2026, 0)]),
            mine,
            'me',
            2026,
        );
        expect(result.bettors[0]).toMatchObject({
            name: 'Vous',
            initials: 'ME',
            isYou: true,
            circle: 'Les Amis',
            year: 2026,
        });
    });

    it('outcome scored keeps the awarded points', () => {
        const result = toCelebrityDetail(
            detail([bettorEntry('b1', 'u1', 2026, 4)], { death: '2026-03-12T00:00:00.000Z' }),
            mine,
            'me',
            2026,
        );
        expect(result.bettors[0]).toMatchObject({ outcome: 'scored', points: 4 });
    });

    it('outcome potential for a live bet of the active year, with the potential points', () => {
        const result = toCelebrityDetail(
            detail([bettorEntry('b1', 'u1', 2026, 0)]),
            mine,
            'me',
            2026,
        );
        expect(result.bettors[0]).toMatchObject({ outcome: 'potential', points: 2 });
    });

    it('outcome missed when points are 0 and the celebrity is dead', () => {
        const result = toCelebrityDetail(
            detail([bettorEntry('b1', 'u1', 2026, 0)], { death: '2025-03-12T00:00:00.000Z' }),
            mine,
            'me',
            2026,
        );
        expect(result.bettors[0]).toMatchObject({ outcome: 'missed', points: 0 });
    });

    it('outcome missed when points are 0, alive, and the bet year is over', () => {
        const result = toCelebrityDetail(
            detail([bettorEntry('b1', 'u1', 2025, 0)]),
            mine,
            'me',
            2026,
        );
        expect(result.bettors[0]).toMatchObject({ outcome: 'missed', points: 0 });
    });

    it('a bet of a future year on a living celebrity stays potential', () => {
        const result = toCelebrityDetail(
            detail([bettorEntry('b1', 'u1', 2027, 0)]),
            mine,
            'me',
            2026,
        );
        expect(result.bettors[0].outcome).toBe('potential');
    });

    it('counts impacted players of the active year once, even across circles', () => {
        const result = toCelebrityDetail(
            detail([
                bettorEntry('b1', 'u1', 2026, 0, 'circle1'),
                bettorEntry('b2', 'u1', 2026, 0, 'circle2'),
                bettorEntry('b3', 'u2', 2026, 0, 'circle1'),
                bettorEntry('b4', 'u3', 2025, 0, 'circle1'),
            ]),
            new Set(['circle1', 'circle2']),
            'me',
            2026,
        );
        expect(result.bettors).toHaveLength(4);
        expect(result.impactedBettors).toBe(2);
    });

    it('scopes impacted players to the death year when deceased', () => {
        const result = toCelebrityDetail(
            detail(
                [
                    bettorEntry('b1', 'u1', 2025, 3),
                    bettorEntry('b2', 'u2', 2026, 0),
                    bettorEntry('b3', 'u3', 2025, 3),
                ],
                { death: '2025-03-12T00:00:00.000Z' },
            ),
            mine,
            'me',
            2026,
        );
        expect(result.impactedBettors).toBe(2);
    });
});

describe('toLeaderPicks', () => {
    it('shows points only for deceased picks', () => {
        const bet = {
            CelebritiesOnBet: [
                {
                    celebrityId: 'c1',
                    points: 3,
                    celebrity: celebrity({ name: 'Dead One', death: '2026-01-01T00:00:00.000Z' }),
                },
                {
                    celebrityId: 'c2',
                    points: 0,
                    celebrity: celebrity({ id: 'c2', name: 'Alive One', photo: 'p.jpg' }),
                },
            ],
        } as unknown as ApiBet;
        expect(toLeaderPicks(bet)).toEqual([
            {
                id: 'c1',
                name: 'Dead One',
                role: '',
                status: 'deceased',
                photo: null,
                points: 3,
            },
            {
                id: 'c2',
                name: 'Alive One',
                role: '',
                status: 'alive',
                photo: 'p.jpg',
                points: undefined,
            },
        ]);
    });
});

describe('toDeathFeedEntry', () => {
    it('maps the feed entry with a relative date', () => {
        expect(
            toDeathFeedEntry({
                celebrityId: 'c1',
                celebrityName: 'Jane Doe',
                age: 80,
                death: '2026-06-13T12:00:00.000Z',
                scorers: 3,
                points: 6,
            }),
        ).toEqual({
            id: 'c1',
            celebrityName: 'Jane Doe',
            age: 80,
            scorers: 3,
            when: 'il y a 2 j',
            points: 6,
        });
    });
});

describe('seasonStatus', () => {
    const at = (iso: string) => new Date(iso).getTime();

    it('is upcoming before the betting window', () => {
        expect(seasonStatus(season(), at('2025-12-31T23:59:59Z'))).toBe('upcoming');
    });

    it('is bets-open inside the window, boundaries included', () => {
        expect(seasonStatus(season(), at('2026-01-01T00:00:00Z'))).toBe('bets-open');
        expect(seasonStatus(season(), at('2026-02-01T00:00:00Z'))).toBe('bets-open');
    });

    it('is upcoming between the end of betting and the opening', () => {
        expect(seasonStatus(season(), at('2026-02-15T00:00:00Z'))).toBe('upcoming');
    });

    it('is open from openDate to closeDate included', () => {
        expect(seasonStatus(season(), at('2026-03-01T00:00:00Z'))).toBe('open');
        expect(seasonStatus(season(), at('2026-12-31T00:00:00Z'))).toBe('open');
    });

    it('is closed after closeDate', () => {
        expect(seasonStatus(season(), at('2026-12-31T00:00:01Z'))).toBe('closed');
    });

    it('defaults now to the current time', () => {
        expect(seasonStatus(season())).toBe('open'); // 2026-06-15
    });
});

describe('nextCountdownTarget', () => {
    const at = (iso: string) => new Date(iso).getTime();
    const s2026 = season();
    const s2027 = season({
        id: 's2',
        year: 2027,
        betStartDate: '2027-01-01T00:00:00.000Z',
        betEndDate: '2027-02-01T00:00:00.000Z',
        openDate: '2027-03-01T00:00:00.000Z',
        closeDate: '2027-12-31T00:00:00.000Z',
    });

    it('returns null without seasons', () => {
        expect(nextCountdownTarget(undefined)).toBeNull();
        expect(nextCountdownTarget([])).toBeNull();
    });

    it('counts down to betEndDate (closing) while the bet window is open', () => {
        const target = nextCountdownTarget([s2027, s2026], at('2026-01-15T00:00:00Z'));
        expect(target).toEqual({
            season: s2026,
            mode: 'closing',
            deadline: at('2026-02-01T00:00:00Z'),
        });
    });

    it('treats the window boundaries as open', () => {
        expect(nextCountdownTarget([s2026], at('2026-01-01T00:00:00Z'))?.mode).toBe('closing');
        expect(nextCountdownTarget([s2026], at('2026-02-01T00:00:00Z'))?.mode).toBe('closing');
    });

    it('counts down to the nearest upcoming betStartDate (opening) otherwise', () => {
        const s2028 = season({
            id: 's3',
            year: 2028,
            betStartDate: '2028-01-01T00:00:00.000Z',
        });
        const target = nextCountdownTarget([s2028, s2027, s2026], at('2026-06-15T00:00:00Z'));
        expect(target).toEqual({
            season: s2027,
            mode: 'opening',
            deadline: at('2027-01-01T00:00:00Z'),
        });
    });

    it('returns null when every bet window is in the past', () => {
        expect(nextCountdownTarget([s2026], at('2026-06-15T00:00:00Z'))).toBeNull();
    });

    it('defaults now to the current time', () => {
        // System time is 2026-06-15: only the 2027 window is ahead.
        expect(nextCountdownTarget([s2026, s2027])?.season.id).toBe('s2');
    });
});

describe('isSeasonRevealed', () => {
    it('is true without a season (V1 compat)', () => {
        expect(isSeasonRevealed(undefined)).toBe(true);
    });

    it('is false before openDate, true from openDate on', () => {
        const s = season();
        expect(isSeasonRevealed(s, new Date('2026-02-28T23:59:59Z').getTime())).toBe(false);
        expect(isSeasonRevealed(s, new Date('2026-03-01T00:00:00Z').getTime())).toBe(true);
    });

    it('defaults now to the current time', () => {
        expect(isSeasonRevealed(season())).toBe(true); // 2026-06-15 >= 2026-03-01
        expect(isSeasonRevealed(season({ openDate: '2027-03-01T00:00:00.000Z' }))).toBe(false);
    });
});

describe('toSeason', () => {
    it('copies the dates and derives the status', () => {
        const dto = season({ name: 'Saison 2026' });
        expect(toSeason(dto)).toEqual({
            id: 's1',
            year: 2026,
            name: 'Saison 2026',
            openDate: dto.openDate,
            betStartDate: dto.betStartDate,
            betEndDate: dto.betEndDate,
            closeDate: dto.closeDate,
            status: 'open',
        });
    });
});

describe('inProgressSeasonYear', () => {
    const y2026 = season({
        year: 2026,
        openDate: '2026-03-01T00:00:00.000Z',
        closeDate: '2026-12-31T23:59:59.000Z',
    });
    const y2027 = season({
        year: 2027,
        openDate: '2027-03-01T00:00:00.000Z',
        closeDate: '2027-12-31T23:59:59.000Z',
    });
    const at = (iso: string) => new Date(iso).getTime();

    it('returns the season being played, not the one whose bets are open', () => {
        // 2027 bets open in December 2026 but its season has not started
        expect(inProgressSeasonYear([y2027, y2026], at('2026-12-15T00:00:00Z'))).toBe(2026);
    });

    it('includes both boundaries', () => {
        expect(inProgressSeasonYear([y2026], at('2026-03-01T00:00:00Z'))).toBe(2026);
        expect(inProgressSeasonYear([y2026], at('2026-12-31T23:59:59Z'))).toBe(2026);
    });

    it('is undefined before openDate and after closeDate', () => {
        expect(inProgressSeasonYear([y2026], at('2026-02-28T23:59:59Z'))).toBeUndefined();
        expect(inProgressSeasonYear([y2026], at('2027-01-01T00:00:00Z'))).toBeUndefined();
    });

    it('is undefined without seasons', () => {
        expect(inProgressSeasonYear([], at('2026-12-15T00:00:00Z'))).toBeUndefined();
    });

    it('defaults now to the current time', () => {
        expect(inProgressSeasonYear([season({ year: 2026 })])).toBe(2026); // 2026-06-15
    });
});

describe('pickCircleYearTabs', () => {
    it('falls back to the current year when there is no season', () => {
        expect(pickCircleYearTabs([], 2026, undefined)).toEqual({
            years: [2026],
            defaultYear: 2026,
            disabledYears: [],
        });
    });

    it('sorts the years without mutating the input', () => {
        const input = [2027, 2025, 2026];
        expect(pickCircleYearTabs(input, 2026, undefined).years).toEqual([2025, 2026, 2027]);
        expect(input).toEqual([2027, 2025, 2026]);
    });

    it('defaults to the current year and disables nothing while betYears is unknown', () => {
        expect(pickCircleYearTabs([2025, 2026, 2027], 2026, undefined)).toEqual({
            years: [2025, 2026, 2027],
            defaultYear: 2026,
            disabledYears: [],
        });
    });

    it('defaults to the current year when the circle has bets for it, greying the other years', () => {
        expect(pickCircleYearTabs([2025, 2026, 2027], 2026, [2026, 2027])).toEqual({
            years: [2025, 2026, 2027],
            defaultYear: 2026,
            disabledYears: [2025],
        });
    });

    it('defaults to the latest year with bets when the current year has none', () => {
        expect(pickCircleYearTabs([2024, 2025, 2026], 2026, [2024, 2025])).toEqual({
            years: [2024, 2025, 2026],
            defaultYear: 2025,
            disabledYears: [2026],
        });
    });

    it('defaults to the current year and greys every year when the circle has no bet', () => {
        expect(pickCircleYearTabs([2025, 2026], 2026, [])).toEqual({
            years: [2025, 2026],
            defaultYear: 2026,
            disabledYears: [2025, 2026],
        });
    });

    it('never defaults to a bet year missing from the tabs', () => {
        expect(pickCircleYearTabs([2026, 2027], 2026, [2025])).toEqual({
            years: [2026, 2027],
            defaultYear: 2026,
            disabledYears: [2026, 2027],
        });
        expect(pickCircleYearTabs([2025, 2026, 2027], 2026, [2025, 2030]).defaultYear).toBe(2025);
    });

    it('ignores bet years without a season', () => {
        expect(pickCircleYearTabs([2026], 2026, [2020, 2026]).disabledYears).toEqual([]);
    });
});
