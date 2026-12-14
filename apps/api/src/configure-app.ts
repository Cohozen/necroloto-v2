import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { AllExceptionsFilter } from './common/all-exceptions.filter';

/**
 * Global pipes and filters, shared by `main.ts` and the e2e tests so both run
 * the exact same request pipeline.
 */
export function configureApp(app: INestApplication): void {
    // Every DTO carries class-validator decorators, so we can validate and
    // lock down inputs: whitelist strips unknown properties, forbidNonWhitelisted
    // rejects them with a 400. transform coerces payloads (e.g. @Type(() => Date)
    // on ISO-string dates). enableImplicitConversion stays OFF on purpose — we
    // rely on explicit @Type decorators to keep coercion predictable.
    app.useGlobalPipes(
        new ValidationPipe({
            transform: true,
            whitelist: true,
            forbidNonWhitelisted: true,
        }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    // helmet-equivalent headers (nosniff, HSTS, frame-ancestors…), no X-Powered-By.
    app.useSecurityHeaders();
}
