import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { MAX_BET_CELEBRITIES, MAX_BET_YEAR, MIN_BET_YEAR } from '../bets.constants';

export class CreateBetDto {
    @IsString()
    userId: string;

    @IsOptional()
    @IsString()
    circleId?: string;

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
