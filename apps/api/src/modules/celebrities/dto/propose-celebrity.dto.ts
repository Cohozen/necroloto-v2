import { Type } from 'class-transformer';
import { IsDate, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { MAX_NAME_LENGTH, WIKIDATA_ID_PATTERN } from '../../../common/validation.constants';

/**
 * Payload for a player proposing a missing celebrity from the bet draft.
 * When `wikidataId` is set the service enriches from Wikidata (and dedupes on
 * the unique entity); otherwise the manual fields are stored verbatim.
 * No `photo` (an arbitrary URL every player would load once approved) and no
 * `death`: a PENDING row still scores, so only Wikidata or an admin records
 * a death (a player-typed one would turn an invented celebrity into points).
 */
export class ProposeCelebrityDto {
    @IsString()
    @MaxLength(MAX_NAME_LENGTH)
    name: string;

    @IsOptional()
    @Matches(WIKIDATA_ID_PATTERN)
    wikidataId?: string;

    @IsOptional()
    @Type(() => Date)
    @IsDate()
    birth?: Date;

    @IsOptional()
    @IsString()
    @MaxLength(MAX_NAME_LENGTH)
    role?: string;

    @IsOptional()
    @IsString()
    @MaxLength(MAX_NAME_LENGTH)
    category?: string;
}
