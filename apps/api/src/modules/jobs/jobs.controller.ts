import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Post,
    Query,
    UseGuards,
} from '@nestjs/common';
import { SyncJobType } from '@/prisma/client';
import { BoundedIntPipe } from '../../common/bounded-int.pipe';
import { AdminGuard } from '../auth/guards/admin.guard';
import { BulkCelebritiesDto } from '../celebrities/dto/bulk-celebrities.dto';
import { JobsService } from './jobs.service';

@Controller('jobs')
export class JobsController {
    constructor(private readonly jobs: JobsService) {}

    // Admin-only: enqueue a bulk Wikidata enrich. Returns the job immediately;
    // the front polls GET /jobs/:id for progress.
    @Post('bulk-enrich')
    @HttpCode(HttpStatus.ACCEPTED)
    @UseGuards(AdminGuard)
    bulkEnrich(@Body() dto: BulkCelebritiesDto) {
        return this.jobs.enqueueBulkEnrich(dto.ids);
    }

    // Admin-only: recent jobs for the automation history (optional type filter).
    @Get()
    @UseGuards(AdminGuard)
    list(@Query('type') type?: string, @Query('limit', new BoundedIntPipe(1, 100, 20)) limit = 20) {
        const parsed = type && type in SyncJobType ? (type as SyncJobType) : undefined;
        return this.jobs.findRecent(limit, parsed);
    }

    // Admin-only: a single job, polled by the front for live progress.
    @Get(':id')
    @UseGuards(AdminGuard)
    get(@Param('id') id: string) {
        return this.jobs.findOne(id);
    }
}
