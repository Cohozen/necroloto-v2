import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from '../../prisma/prisma.module';
import { ClerkAuthGuard } from './guards/clerk-auth.guard';
import { RateLimitGuard } from './guards/rate-limit.guard';

/**
 * Registers the global guards, in this order: ClerkAuthGuard (routes are
 * authenticated unless `@Public()`), then RateLimitGuard, which needs the viewer.
 */
@Module({
    imports: [PrismaModule],
    providers: [
        ClerkAuthGuard,
        { provide: APP_GUARD, useExisting: ClerkAuthGuard },
        { provide: APP_GUARD, useClass: RateLimitGuard },
    ],
})
export class AuthModule {}
