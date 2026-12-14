import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { SeasonsService } from '../seasons/seasons.service';
import type { StorageService } from '../storage/storage.service';
import type { WikidataService } from '../wikidata/wikidata.service';
import { CelebritiesService } from './celebrities.service';

/** Two players propose the same Wikidata entity at once: the loser re-reads the winner's row. */
describe('CelebritiesService.propose, unique-constraint race', () => {
    const uniqueViolation = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
    });

    function serviceWhereTheWinnerIs(winner: { status: string; proposedBy: string | null }) {
        const findUnique = jest
            .fn()
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({ id: 'celebrity-1', ...winner });
        const prisma = {
            celebrity: { findUnique, create: jest.fn().mockRejectedValue(uniqueViolation) },
        } as unknown as PrismaService;
        return new CelebritiesService(
            prisma,
            {} as WikidataService,
            {} as StorageService,
            {} as SeasonsService,
            { emit: jest.fn() } as unknown as EventEmitter2,
        );
    }

    const dto = { name: 'Someone', wikidataId: 'Q42' };

    it("hides another player's pending proposal behind a 409", async () => {
        const service = serviceWhereTheWinnerIs({ status: 'PENDING', proposedBy: 'user-other' });

        await expect(service.propose(dto, 'user-me')).rejects.toBeInstanceOf(ConflictException);
    });

    it('refuses a rejected entity', async () => {
        const service = serviceWhereTheWinnerIs({ status: 'REJECTED', proposedBy: 'user-other' });

        await expect(service.propose(dto, 'user-me')).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('returns an approved row', async () => {
        const service = serviceWhereTheWinnerIs({ status: 'APPROVED', proposedBy: null });

        await expect(service.propose(dto, 'user-me')).resolves.toMatchObject({ id: 'celebrity-1' });
    });
});
