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
    UseGuards,
} from '@nestjs/common';
import { CurrentClerkId } from '../auth/decorators/current-clerk-id.decorator';
import { ClerkAuthGuard } from '../auth/guards/clerk-auth.guard';
import { SeasonsService } from '../seasons/seasons.service';
import type { SortByRank } from './bets.service';
import { BetsService } from './bets.service';
import { CreateBetDto } from './dto/create-bet.dto';
import { ReplaceCelebritiesDto } from './dto/replace-celebrities.dto';

@UseGuards(ClerkAuthGuard)
@Controller('bets')
export class BetsController {
    constructor(
        private readonly betsService: BetsService,
        private readonly seasons: SeasonsService,
    ) {}

    @Post()
    create(@Body() createBetDto: CreateBetDto, @CurrentClerkId() clerkId?: string) {
        return this.betsService.create(createBetDto, clerkId);
    }

    @Get('user/:userId')
    findByUser(@Param('userId') userId: string, @CurrentClerkId() clerkId?: string) {
        return this.betsService.findByUser(userId, clerkId);
    }

    @Get('circle/:circleId/rank')
    async rank(
        @Param('circleId') circleId: string,
        @Query('year', new ParseIntPipe({ optional: true })) year: number | undefined,
        @Query('sort', new DefaultValuePipe('points')) sort: SortByRank,
        @CurrentClerkId() clerkId?: string,
    ) {
        const y = year ?? (await this.seasons.getActiveYear());
        return this.betsService.rankForViewer(circleId, y, sort, clerkId);
    }

    @Patch(':id/celebrities')
    replaceCelebrities(
        @Param('id') id: string,
        @Body() dto: ReplaceCelebritiesDto,
        @CurrentClerkId() clerkId?: string,
    ) {
        return this.betsService.replaceCelebrities(id, dto.celebrities, clerkId);
    }
}
