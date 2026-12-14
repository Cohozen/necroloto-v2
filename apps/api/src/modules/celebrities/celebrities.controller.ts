import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    FileTypeValidator,
    Get,
    MaxFileSizeValidator,
    Param,
    ParseFilePipe,
    ParseIntPipe,
    ParseUUIDPipe,
    Patch,
    Post,
    Query,
    UploadedFile,
    UseGuards,
    UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { BoundedIntPipe } from '../../common/bounded-int.pipe';
import { SearchQueryPipe } from '../../common/search-query.pipe';
import { MAX_PHOTO_BYTES, MAX_SEARCH_LENGTH } from '../../common/validation.constants';
import type { Viewer } from '../auth/auth.types';
import { CurrentViewer } from '../auth/decorators/current-viewer.decorator';
import { RateLimit } from '../auth/decorators/rate-limit.decorator';
import { AdminGuard } from '../auth/guards/admin.guard';
import { SeasonsService } from '../seasons/seasons.service';
import { StorageService } from '../storage/storage.service';
import { CelebritiesService } from './celebrities.service';
import { BulkCelebritiesDto } from './dto/bulk-celebrities.dto';
import { CreateCelebrityDto } from './dto/create-celebrity.dto';
import { EnrichCelebrityDto } from './dto/enrich-celebrity.dto';
import { ProposeCelebrityDto } from './dto/propose-celebrity.dto';
import { SearchCelebrityDto } from './dto/search-celebrity.dto';
import { UpdateCelebrityDto } from './dto/update-celebrity.dto';

@Controller('celebrities')
export class CelebritiesController {
    constructor(
        private readonly celebritiesService: CelebritiesService,
        private readonly storage: StorageService,
        private readonly seasons: SeasonsService,
    ) {}

    // Admin-only: upload/replace a celebrity photo (multipart field "file").
    @Post(':id/photo')
    @UseGuards(AdminGuard)
    @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PHOTO_BYTES } }))
    async uploadPhoto(
        // The id becomes a Storage path: only a real celebrity id may reach it.
        @Param('id', ParseUUIDPipe) id: string,
        @UploadedFile(
            new ParseFilePipe({
                validators: [
                    new MaxFileSizeValidator({ maxSize: MAX_PHOTO_BYTES }),
                    // Raster formats only: an SVG served from the bucket can carry script.
                    new FileTypeValidator({ fileType: /^image\/(jpeg|png|webp|gif)$/ }),
                ],
            }),
        )
        file: Express.Multer.File,
    ) {
        const url = await this.storage.uploadCelebrityPhoto(id, file);
        return this.celebritiesService.setPhoto(id, url);
    }

    @Post()
    @UseGuards(AdminGuard)
    create(@Body() createCelebrityDto: CreateCelebrityDto) {
        return this.celebritiesService.create(createCelebrityDto);
    }

    // Any authenticated player may propose a missing celebrity from the bet
    // draft. The entry is created PENDING (visible only to the proposer) until
    // an admin approves it.
    @Post('propose')
    @RateLimit(20)
    async propose(@Body() dto: ProposeCelebrityDto, @CurrentViewer() viewer: Viewer) {
        const celebrity = await this.celebritiesService.propose(dto, viewer.userId);
        if (!celebrity) return null;
        // A reused row may be someone else's approved proposal: its proposer stays admin-only.
        const { proposedBy, proposedAt, ...playerView } = celebrity;
        return playerView;
    }

    // Admin-only: validate a proposed celebrity (optionally enrich first).
    @Post(':id/approve')
    @UseGuards(AdminGuard)
    approve(@Param('id') id: string, @Body() dto: EnrichCelebrityDto) {
        return this.celebritiesService.approve(id, dto.wikidataId);
    }

    // Admin-only: reject a proposed celebrity (kept REJECTED, pulled from bets).
    @Post(':id/reject')
    @UseGuards(AdminGuard)
    reject(@Param('id') id: string) {
        return this.celebritiesService.reject(id);
    }

    // Admin-only: delete several celebrities at once.
    @Delete('bulk')
    @UseGuards(AdminGuard)
    bulkRemove(@Body() dto: BulkCelebritiesDto) {
        return this.celebritiesService.bulkRemove(dto.ids);
    }

    @Post('search')
    search(@Body() searchCelebrityDto: SearchCelebrityDto, @CurrentViewer() viewer: Viewer) {
        return this.celebritiesService.search(searchCelebrityDto, viewer.userId);
    }

    @Post(':sourceId/merge/:targetId')
    @UseGuards(AdminGuard)
    merge(@Param('sourceId') sourceId: string, @Param('targetId') targetId: string) {
        return this.celebritiesService.merge(sourceId, targetId);
    }

    // Wikidata candidates for a name (disambiguation before enrich / proposal).
    // Read-only, so any authenticated user may call it — the bet-draft proposal
    // flow searches Wikidata first.
    @Get('wikidata/search')
    @RateLimit(30)
    searchWikidata(@Query('name') name?: string) {
        const trimmed = name?.trim() ?? '';
        if (trimmed.length > MAX_SEARCH_LENGTH)
            throw new BadRequestException('Recherche trop longue.');
        if (!trimmed) return [];
        return this.celebritiesService.searchWikidata(trimmed);
    }

    // Admin-only: fill birth/death/photo from Wikidata and link the entity.
    @Post(':id/enrich')
    @UseGuards(AdminGuard)
    enrich(@Param('id') id: string, @Body() dto: EnrichCelebrityDto) {
        return this.celebritiesService.enrich(id, dto.wikidataId, {
            forcePhoto: dto.forcePhoto,
            photoOnly: dto.photoOnly,
        });
    }

    // Admin-only: detach the Wikidata link (keeps the already-filled data).
    @Delete(':id/wikidata')
    @UseGuards(AdminGuard)
    unlinkWikidata(@Param('id') id: string) {
        return this.celebritiesService.unlinkWikidata(id);
    }

    @Get()
    findAll(@CurrentViewer() viewer: Viewer) {
        return this.celebritiesService.findAll(viewer.userId);
    }

    // Paginated, alphabetically-ordered catalogue for the bet draft (living picks
    // only, name search). Declared before ":id" so "catalogue" is not parsed as
    // an id. Any authenticated user — visibility filters pending to its proposer.
    @Get('catalogue')
    findCataloguePage(
        @CurrentViewer() viewer: Viewer,
        @Query('search', SearchQueryPipe) search?: string,
        @Query('category') category?: string,
        @Query('nationality') nationality?: string,
        @Query('gender') gender?: string,
        @Query('ageMin', new ParseIntPipe({ optional: true })) ageMin?: number,
        @Query('ageMax', new ParseIntPipe({ optional: true })) ageMax?: number,
        @Query('take', new BoundedIntPipe(1, 100, 24)) take = 24,
        @Query('skip', new BoundedIntPipe(0, 1_000_000, 0)) skip = 0,
    ) {
        return this.celebritiesService.findCataloguePage(
            { search, category, nationality, gender, ageMin, ageMax, take, skip },
            viewer.userId,
        );
    }

    // Distinct categories/nationalities present in the visible catalogue, to
    // populate the filter menus. Declared before ":id" so "facets" isn't an id.
    @Get('facets')
    findFacets(@CurrentViewer() viewer: Viewer) {
        return this.celebritiesService.findFacets(viewer.userId);
    }

    // Admin-only: paginated catalogue (name search, status filter, alphabetical).
    // Declared before ":id" so "admin" is not parsed as an id.
    @Get('admin/list')
    @UseGuards(AdminGuard)
    findPage(
        @Query('search', SearchQueryPipe) search?: string,
        @Query('status') status?: 'all' | 'alive' | 'deceased' | 'pending',
        @Query('wikidata') wikidata?: 'linked' | 'unlinked',
        @Query('category') category?: string,
        @Query('nationality') nationality?: string,
        @Query('gender') gender?: string,
        @Query('ageMin', new ParseIntPipe({ optional: true })) ageMin?: number,
        @Query('ageMax', new ParseIntPipe({ optional: true })) ageMax?: number,
        @Query('take', new BoundedIntPipe(1, 100, 24)) take = 24,
        @Query('skip', new BoundedIntPipe(0, 1_000_000, 0)) skip = 0,
    ) {
        return this.celebritiesService.findPage({
            search,
            status,
            wikidata,
            category,
            nationality,
            gender,
            ageMin,
            ageMax,
            take,
            skip,
        });
    }

    // Recent deaths for the dashboard feed. Declared before ":id" for clarity.
    @Get('deaths/feed')
    async deathFeed(
        @Query('year', new ParseIntPipe({ optional: true })) year: number | undefined,
        @Query('limit', new BoundedIntPipe(1, 50, 10)) limit: number,
    ) {
        const y = year ?? (await this.seasons.getActiveYear());
        return this.celebritiesService.deathFeed(y, limit);
    }

    @Get(':id')
    findOne(@Param('id') id: string, @CurrentViewer() viewer: Viewer) {
        return this.celebritiesService.findOne(id, viewer.userId, viewer.hasAdminClaim);
    }

    @Patch(':id')
    @UseGuards(AdminGuard)
    update(@Param('id') id: string, @Body() updateCelebrityDto: UpdateCelebrityDto) {
        return this.celebritiesService.update(id, updateCelebrityDto);
    }

    @Delete(':id')
    @UseGuards(AdminGuard)
    remove(@Param('id') id: string) {
        return this.celebritiesService.remove(id);
    }
}
