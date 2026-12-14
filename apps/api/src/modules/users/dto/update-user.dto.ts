import { Type } from 'class-transformer';
import { IsDate, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { CLERK_IMAGE_URL_PATTERN, MAX_NAME_LENGTH } from '../../../common/validation.constants';

export class UpdateUserDto {
    @IsOptional()
    @Matches(CLERK_IMAGE_URL_PATTERN)
    image?: string;

    // Nullable on purpose: a cleared username is sent as null. @IsOptional()
    // lets null/undefined through, so @IsString() only runs on a real string.
    @IsOptional()
    @IsString()
    @MaxLength(MAX_NAME_LENGTH)
    username?: string | null;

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
    clerkUpdatedAt?: Date;
}
