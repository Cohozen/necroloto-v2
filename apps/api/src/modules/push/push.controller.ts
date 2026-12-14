import { Body, Controller, Delete, Get, Headers, HttpCode, Post, UseGuards } from '@nestjs/common';
import type { Viewer } from '../auth/auth.types';
import { CurrentViewer } from '../auth/decorators/current-viewer.decorator';
import { RateLimit } from '../auth/decorators/rate-limit.decorator';
import { AdminGuard } from '../auth/guards/admin.guard';
import { SubscribeDto, UnsubscribeDto } from './dto/subscribe.dto';
import { PushService } from './push.service';

@Controller('push')
export class PushController {
    constructor(private readonly push: PushService) {}

    /** The VAPID public key the browser uses to subscribe. */
    @Get('vapid-public-key')
    vapidPublicKey() {
        return this.push.getPublicKey();
    }

    @Post('subscribe')
    @RateLimit(20)
    @HttpCode(204)
    subscribe(
        @Body() dto: SubscribeDto,
        @CurrentViewer() viewer: Viewer,
        @Headers('user-agent') userAgent?: string,
    ) {
        return this.push.subscribe(viewer.userId, dto, userAgent);
    }

    @Delete('subscribe')
    @HttpCode(204)
    unsubscribe(@Body() dto: UnsubscribeDto, @CurrentViewer() viewer: Viewer) {
        return this.push.unsubscribe(viewer.userId, dto.endpoint);
    }

    /** Sends a test push to the caller's own devices (global admins only). */
    @Post('test')
    @UseGuards(AdminGuard)
    sendTest(@CurrentViewer() viewer: Viewer) {
        return this.push.sendTest(viewer.userId);
    }
}
