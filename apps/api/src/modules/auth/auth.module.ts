import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from '../../prisma/prisma.module';
import { ClerkAuthGuard } from './guards/clerk-auth.guard';

/** Registers ClerkAuthGuard globally: routes are authenticated unless `@Public()`. */
@Module({
    imports: [PrismaModule],
    providers: [ClerkAuthGuard, { provide: APP_GUARD, useExisting: ClerkAuthGuard }],
})
export class AuthModule {}
