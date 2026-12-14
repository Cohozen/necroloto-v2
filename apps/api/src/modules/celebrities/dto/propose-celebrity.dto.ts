import { Type } from 'class-transformer';
import { IsDate, IsOptional, IsString } from 'class-validator';

/**
 * Payload for a player proposing a missing celebrity from the bet draft.
 * When `wikidataId` is set the service enriches from Wikidata (and dedupes on
 * the unique entity); otherwise the manual fields are stored verbatim.
 * No `death`: a PENDING row still scores, so only Wikidata or an admin records
 * a death (a player-typed one would turn an invented celebrity into points).
 */
export class ProposeCelebrityDto {
    @IsString()
    name: string;

    @IsOptional()
    @IsString()
    wikidataId?: string;

    @IsOptional()
    @Type(() => Date)
    @IsDate()
    birth?: Date;

    @IsOptional()
    @IsString()
    photo?: string;

    @IsOptional()
    @IsString()
    role?: string;

    @IsOptional()
    @IsString()
    category?: string;
}
