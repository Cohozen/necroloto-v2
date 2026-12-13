import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { ClerkAuthGuard } from '../src/modules/auth/guards/clerk-auth.guard';
import { WikidataService } from '../src/modules/wikidata/wikidata.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { FakeClerkAuthGuard } from './fake-clerk-auth.guard';

/** The real AppModule on the test database, with Clerk faked and Wikidata cut off. */
export async function createTestApp(): Promise<{ app: INestApplication; prisma: PrismaService }> {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        // The global guard is the ClerkAuthGuard provider (APP_GUARD useExisting).
        .overrideProvider(ClerkAuthGuard)
        .useClass(FakeClerkAuthGuard)
        .overrideProvider(WikidataService)
        // No method: any Wikidata call fails loudly instead of reaching the network.
        .useValue({})
        .compile();

    const app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
    return { app, prisma: app.get(PrismaService) };
}
