import { IsBoolean, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { CircleStatus, CircleVisibility } from '@/prisma/enums';
import { MAX_NAME_LENGTH } from '../../../common/validation.constants';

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

    /** Clerk-resolved creator; added as the circle's first ADMIN member. */
    @IsOptional()
    @IsString()
    creatorUserId?: string;
}
