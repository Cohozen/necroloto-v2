import {
    Body,
    Controller,
    Delete,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Query,
    UseGuards,
} from '@nestjs/common';
import { SearchQueryPipe } from '../../common/search-query.pipe';
import type { Viewer } from '../auth/auth.types';
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator';
import { CurrentViewer } from '../auth/decorators/current-viewer.decorator';
import { RateLimit } from '../auth/decorators/rate-limit.decorator';
import { CircleAdminGuard } from '../auth/guards/circle-admin.guard';
import { SeasonsService } from '../seasons/seasons.service';
import { CircleService } from './circle.service';
import { CreateCircleDto } from './dto/create-circle.dto';
import { UpdateCircleDto } from './dto/update-circle.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';

@Controller('circle')
export class CircleController {
    constructor(
        private readonly circleService: CircleService,
        private readonly seasons: SeasonsService,
    ) {}

    @Post()
    create(@Body() createCircleDto: CreateCircleDto, @CurrentUserId() viewerId: string) {
        return this.circleService.create(createCircleDto, viewerId);
    }

    // Name search for the global search palette (public + own circles).
    // Declared before ':id' so "search" isn't captured as a circle id.
    @Get('search')
    search(@Query('q', SearchQueryPipe) q: string | undefined, @CurrentViewer() viewer: Viewer) {
        return this.circleService.search(q ?? '', viewer.userId);
    }

    @Get(':id')
    findOne(@Param('id') id: string, @CurrentViewer() viewer: Viewer) {
        return this.circleService.findOne(id, viewer.userId);
    }

    // Invite codes are the only secret of a private circle: slow down guessing.
    @Get('code/:code')
    @RateLimit(20)
    findByCode(@Param('code') code: string) {
        return this.circleService.findByCode(code);
    }

    @Get('user/:userId/summary')
    async findUserSummaries(
        @Param('userId') userId: string,
        @Query('year', new ParseIntPipe({ optional: true })) year: number | undefined,
        @CurrentUserId() viewerId: string,
    ) {
        const y = year ?? (await this.seasons.getActiveYear());
        return this.circleService.findUserSummaries(userId, y, viewerId);
    }

    @Get(':id/bets')
    async listBets(
        @Param('id') id: string,
        @Query('year', new ParseIntPipe({ optional: true })) year: number | undefined,
        @CurrentViewer() viewer: Viewer,
    ) {
        const y = year ?? (await this.seasons.getActiveYear());
        return this.circleService.listBets(id, y, viewer.userId);
    }

    @Patch(':id')
    @UseGuards(CircleAdminGuard)
    update(@Param('id') id: string, @Body() updateCircleDto: UpdateCircleDto) {
        return this.circleService.update(id, updateCircleDto);
    }

    @Patch(':id/members/:userId')
    @UseGuards(CircleAdminGuard)
    updateMemberRole(
        @Param('id') id: string,
        @Param('userId') userId: string,
        @Body() dto: UpdateMemberRoleDto,
    ) {
        return this.circleService.updateMemberRole(id, userId, dto);
    }

    @Delete(':id/members/:userId')
    @UseGuards(CircleAdminGuard)
    removeMember(@Param('id') id: string, @Param('userId') userId: string) {
        return this.circleService.removeMember(id, userId);
    }

    @Delete(':id')
    @UseGuards(CircleAdminGuard)
    remove(@Param('id') id: string) {
        return this.circleService.remove(id);
    }
}
