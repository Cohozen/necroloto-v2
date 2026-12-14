import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import type { Viewer } from '../auth/auth.types';
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator';
import { CurrentViewer } from '../auth/decorators/current-viewer.decorator';
import { RateLimit } from '../auth/decorators/rate-limit.decorator';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

/** A player only ever reads, provisions or edits their own row. */
@Controller('users')
export class UsersController {
    constructor(private readonly usersService: UsersService) {}

    @Post()
    @RateLimit(20)
    create(@Body() createUserDto: CreateUserDto, @CurrentViewer() viewer: Viewer) {
        return this.usersService.create(createUserDto, viewer.clerkId);
    }

    /** The caller's own row, or an empty body before provisioning. */
    @Get('me')
    findMe(@CurrentViewer() viewer: Viewer) {
        return this.usersService.findByClerkId(viewer.clerkId, viewer.clerkId);
    }

    @Get('clerk/:clerkId')
    findByClerkId(@Param('clerkId') clerkId: string, @CurrentViewer() viewer: Viewer) {
        return this.usersService.findByClerkId(clerkId, viewer.clerkId);
    }

    @Patch(':id')
    update(
        @Param('id') id: string,
        @Body() updateUserDto: UpdateUserDto,
        @CurrentUserId() viewerId: string,
    ) {
        return this.usersService.update(id, updateUserDto, viewerId);
    }
}
