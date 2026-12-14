import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { MAX_SEARCH_LENGTH } from '../../../common/validation.constants';

export class SearchCelebrityDto {
    @IsOptional()
    @IsString()
    @MaxLength(MAX_SEARCH_LENGTH)
    name?: string;

    @IsOptional()
    @IsBoolean()
    isAlive?: boolean;

    @IsOptional()
    @IsInt()
    @Min(1800)
    @Max(2100)
    birthYear?: number;
}
