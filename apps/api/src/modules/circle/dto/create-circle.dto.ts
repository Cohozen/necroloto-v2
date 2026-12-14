import {
    IsBoolean,
    IsEnum,
    IsInt,
    IsOptional,
    IsString,
    Max,
    MaxLength,
    Min,
    ValidateIf,
} from 'class-validator';
import { CircleStatus, CircleVisibility } from '@/prisma/enums';
import { MAX_NAME_LENGTH } from '../../../common/validation.constants';
import { MAX_BET_CELEBRITIES, MIN_BET_CELEBRITIES } from '../../bets/bets.constants';

export class CreateCircleDto {
    @IsString()
    @MaxLength(MAX_NAME_LENGTH)
    name: string;

    @IsOptional()
    @IsEnum(CircleVisibility)
    visibility?: CircleVisibility;

    @IsOptional()
    @IsEnum(CircleStatus)
    status?: CircleStatus;

    @IsBoolean()
    allowNewBet: boolean;

    @IsOptional()
    @IsBoolean()
    allowEdit?: boolean;

    @IsOptional()
    @IsBoolean()
    betsVisible?: boolean;

    // Only an absent field is skipped: `null` must be a 400, not reach the non-null column.
    @ValidateIf((_, value) => value !== undefined)
    @IsInt()
    @Min(MIN_BET_CELEBRITIES)
    @Max(MAX_BET_CELEBRITIES)
    maxBetCelebrities?: number;

    /** Deprecated, removal planned: the caller comes from the JWT. Still checked when sent, for clients older than GET /users/me. */
    @IsOptional()
    @IsString()
    creatorUserId?: string;
}
