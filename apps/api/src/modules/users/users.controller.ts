import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentClerkId } from '../auth/decorators/current-clerk-id.decorator';
import { ClerkAuthGuard } from '../auth/guards/clerk-auth.guard';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

/** A player only ever reads, provisions or edits their own row. */
@UseGuards(ClerkAuthGuard)
@Controller('users')
export class UsersController {
    constructor(private readonly usersService: UsersService) {}

    @Post()
    create(@Body() createUserDto: CreateUserDto, @CurrentClerkId() clerkId?: string) {
        return this.usersService.create(createUserDto, clerkId);
    }

    @Get('clerk/:clerkId')
    findByClerkId(@Param('clerkId') clerkId: string, @CurrentClerkId() viewerClerkId?: string) {
        return this.usersService.findByClerkId(clerkId, viewerClerkId);
    }

    @Patch(':id')
    update(
        @Param('id') id: string,
        @Body() updateUserDto: UpdateUserDto,
        @CurrentClerkId() clerkId?: string,
    ) {
        return this.usersService.update(id, updateUserDto, clerkId);
    }
}
