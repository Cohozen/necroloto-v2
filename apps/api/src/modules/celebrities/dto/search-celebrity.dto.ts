import { IsBoolean, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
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
    birthYear?: number;
}
