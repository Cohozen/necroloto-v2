import { Body, Controller, Delete, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentClerkId } from '../auth/decorators/current-clerk-id.decorator';
import { ClerkAuthGuard } from '../auth/guards/clerk-auth.guard';
import { MembershipOwnerGuard } from '../auth/guards/membership-owner.guard';
import { CreateMembershipDto } from './dto/create-membership.dto';
import { MembershipService } from './membership.service';

@UseGuards(ClerkAuthGuard)
@Controller('membership')
export class MembershipController {
    constructor(private readonly membershipService: MembershipService) {}

    /** Join a circle with its invite code, as yourself and as a plain member. */
    @Post()
    create(@Body() createMembershipDto: CreateMembershipDto, @CurrentClerkId() clerkId?: string) {
        return this.membershipService.create(createMembershipDto, clerkId);
    }

    @Delete(':id')
    @UseGuards(MembershipOwnerGuard)
    remove(@Param('id') id: string) {
        return this.membershipService.remove(id);
    }
}
