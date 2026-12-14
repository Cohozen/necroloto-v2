import { Type } from 'class-transformer';
import { IsDate, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { CLERK_IMAGE_URL_PATTERN, MAX_NAME_LENGTH } from '../../../common/validation.constants';

export class CreateUserDto {
    @IsString()
    clerkId: string;

    @IsOptional()
    @IsString()
    email?: string;

    @IsOptional()
    @Matches(CLERK_IMAGE_URL_PATTERN)
    image?: string;

    @IsOptional()
    @IsString()
    @MaxLength(MAX_NAME_LENGTH)
    username?: string;

    @IsOptional()
    @IsString()
    @MaxLength(MAX_NAME_LENGTH)
    firstname?: string;

    @IsOptional()
    @IsString()
    @MaxLength(MAX_NAME_LENGTH)
    lastname?: string;

    @IsOptional()
    @Type(() => Date)
    @IsDate()
    clerkCreatedAt?: Date;

    @IsOptional()
    @Type(() => Date)
    @IsDate()
    clerkUpdatedAt?: Date;
}
