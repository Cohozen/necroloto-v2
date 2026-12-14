import { IsBoolean, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { MAX_NAME_LENGTH } from '../../../common/validation.constants';
import { CircleStatus, CircleVisibility } from '@/prisma/enums';

export class UpdateCircleDto {
    @IsOptional()
    @IsString()
    @MaxLength(MAX_NAME_LENGTH)
    name?: string;

    @IsOptional()
    @IsEnum(CircleVisibility)
    visibility?: CircleVisibility;

    @IsOptional()
    @IsEnum(CircleStatus)
    status?: CircleStatus;

    @IsOptional()
    @IsBoolean()
    allowNewBet?: boolean;

    @IsOptional()
    @IsBoolean()
    allowEdit?: boolean;

    @IsOptional()
    @IsBoolean()
    betsVisible?: boolean;
}
