import { Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import type { Viewer } from '../auth/auth.types';
import { CurrentViewer } from '../auth/decorators/current-viewer.decorator';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
export class NotificationsController {
    constructor(private readonly notifications: NotificationsService) {}

    @Get()
    list(@CurrentViewer() viewer: Viewer) {
        return this.notifications.listForUser(viewer.userId);
    }

    @Get('unread-count')
    unreadCount(@CurrentViewer() viewer: Viewer) {
        return this.notifications.unreadCount(viewer.userId);
    }

    @Post('read')
    @HttpCode(204)
    markAllRead(@CurrentViewer() viewer: Viewer) {
        return this.notifications.markAllRead(viewer.userId);
    }

    @Delete(':id')
    @HttpCode(204)
    remove(@Param('id') id: string, @CurrentViewer() viewer: Viewer) {
        return this.notifications.remove(viewer.userId, id);
    }

    @Delete()
    @HttpCode(204)
    clear(@CurrentViewer() viewer: Viewer) {
        return this.notifications.clear(viewer.userId);
    }
}
