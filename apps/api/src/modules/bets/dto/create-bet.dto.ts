import { IsArray, IsInt, IsOptional, IsString } from 'class-validator';

export class CreateBetDto {
    @IsString()
    userId: string;

    @IsOptional()
    @IsString()
    circleId?: string;

    @IsInt()
    year: number;

    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    celebrityIds?: string[];
}
