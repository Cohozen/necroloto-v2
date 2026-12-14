import { Body, Controller, Delete, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator';
import { RateLimit } from '../auth/decorators/rate-limit.decorator';
import { MembershipOwnerGuard } from '../auth/guards/membership-owner.guard';
import { CreateMembershipDto } from './dto/create-membership.dto';
import { MembershipService } from './membership.service';

@Controller('membership')
export class MembershipController {
    constructor(private readonly membershipService: MembershipService) {}

    /** Join a circle with its invite code, as yourself and as a plain member. */
    @Post()
    @RateLimit(20)
    create(@Body() createMembershipDto: CreateMembershipDto, @CurrentUserId() viewerId: string) {
        return this.membershipService.create(createMembershipDto, viewerId);
    }

    @Delete(':id')
    @UseGuards(MembershipOwnerGuard)
    remove(@Param('id') id: string) {
        return this.membershipService.remove(id);
    }
}
