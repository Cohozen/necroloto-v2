import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { MAX_BET_CELEBRITIES, MAX_BET_YEAR, MIN_BET_YEAR } from '../bets.constants';

export class CreateBetDto {
    /** Deprecated, removal planned: the caller comes from the JWT. Still checked when sent, for clients older than GET /users/me. */
    @IsOptional()
    @IsString()
    userId?: string;

    @IsString()
    circleId: string;

    @IsInt()
    @Min(MIN_BET_YEAR)
    @Max(MAX_BET_YEAR)
    year: number;

    @IsOptional()
    @IsArray()
    @ArrayMaxSize(MAX_BET_CELEBRITIES)
    @IsString({ each: true })
    celebrityIds?: string[];
}
