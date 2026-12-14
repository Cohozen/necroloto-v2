import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsString } from 'class-validator';
import { MAX_BET_CELEBRITIES } from '../bets.constants';

export class ReplaceCelebritiesDto {
    // Celebrity ids the caller may see (approved, or their own pending proposal).
    @IsArray()
    @ArrayNotEmpty()
    @ArrayMaxSize(MAX_BET_CELEBRITIES)
    @IsString({ each: true })
    celebrities: string[];
}
