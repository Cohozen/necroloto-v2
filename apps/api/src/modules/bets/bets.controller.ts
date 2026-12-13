import {
    Body,
    Controller,
    DefaultValuePipe,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Query,
} from '@nestjs/common';
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator';
import { SeasonsService } from '../seasons/seasons.service';
import type { SortByRank } from './bets.service';
import { BetsService } from './bets.service';
import { CreateBetDto } from './dto/create-bet.dto';
import { ReplaceCelebritiesDto } from './dto/replace-celebrities.dto';

@Controller('bets')
export class BetsController {
    constructor(
        private readonly betsService: BetsService,
        private readonly seasons: SeasonsService,
    ) {}

    @Post()
    create(@Body() createBetDto: CreateBetDto, @CurrentUserId() viewerId: string) {
        return this.betsService.create(createBetDto, viewerId);
    }

    @Get('user/:userId')
    findByUser(@Param('userId') userId: string, @CurrentUserId() viewerId: string) {
        return this.betsService.findByUser(userId, viewerId);
    }

    @Get('circle/:circleId/rank')
    async rank(
        @Param('circleId') circleId: string,
        @Query('year', new ParseIntPipe({ optional: true })) year: number | undefined,
        @Query('sort', new DefaultValuePipe('points')) sort: SortByRank,
        @CurrentUserId() viewerId: string,
    ) {
        const y = year ?? (await this.seasons.getActiveYear());
        return this.betsService.rankForViewer(circleId, y, sort, viewerId);
    }

    @Patch(':id/celebrities')
    replaceCelebrities(
        @Param('id') id: string,
        @Body() dto: ReplaceCelebritiesDto,
        @CurrentUserId() viewerId: string,
    ) {
        return this.betsService.replaceCelebrities(id, dto.celebrities, viewerId);
    }
}
