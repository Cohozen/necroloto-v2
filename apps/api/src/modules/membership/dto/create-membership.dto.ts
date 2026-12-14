import { IsOptional, IsString } from 'class-validator';

export class CreateMembershipDto {
    /** Deprecated, removal planned: the caller comes from the JWT. Still checked when sent, for clients older than GET /users/me. */
    @IsOptional()
    @IsString()
    userId?: string;

    @IsString()
    circleId: string;

    @IsString()
    code: string;
}
