// Load apps/api/.env into process.env before anything reads it (PrismaService,
// guards, StorageService). Must stay first. In prod (Railway) the real env vars
// are already set and no .env file exists, so dotenv is a harmless no-op and
// never overrides them.
import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { frontendOrigins } from './common/frontend-origins';
import { configureApp } from './configure-app';

async function bootstrap() {
    const app = await NestFactory.create(AppModule, {
        logger: ['log', 'error', 'warn'],
    });

    configureApp(app);

    // Allow the web/mobile clients to call the API. Comma-separated origins in
    // FRONTEND_ORIGIN, or all origins when unset (dev). Auth is a Bearer token,
    // never a cookie, so credentialed CORS is not needed.
    const origins = frontendOrigins();
    if (origins.length === 0) {
        new Logger('Bootstrap').warn('FRONTEND_ORIGIN not set — CORS allows every origin.');
    }
    app.enableCors({ origin: origins.length > 0 ? origins : true });

    // Bind to all interfaces so the container is reachable (e.g. Railway).
    await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
bootstrap();
