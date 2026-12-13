import { IsString } from 'class-validator';

export class CreateMembershipDto {
    @IsString()
    userId: string;

    @IsString()
    circleId: string;

    @IsString()
    code: string;
}
