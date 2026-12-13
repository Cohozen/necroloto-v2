// Starts the API for the web e2e tests (Playwright webServer): test database
// migrated and seeded, then a build into dist-e2e/ (never dist/, which a running
// `start:dev` watcher owns) served on E2E_API_PORT. apps/api/.env still provides
// the Clerk dev keys; dotenv never overrides the variables set here.

const { execSync, spawn } = require('node:child_process');
const path = require('node:path');
const { prepareTestDatabase, seedWebFixtures, testDatabaseEnv } = require('./test-db.cjs');

const apiDir = path.join(__dirname, '..');

async function main() {
    await prepareTestDatabase();
    await seedWebFixtures();
    execSync(
        'pnpm --filter @necroloto/shared build && pnpm exec prisma generate && pnpm exec nest build -p tsconfig.e2e.json',
        {
            cwd: apiDir,
            stdio: 'inherit',
        },
    );

    const server = spawn(process.execPath, ['dist-e2e/src/main.js'], {
        cwd: apiDir,
        stdio: 'inherit',
        env: testDatabaseEnv({
            PORT: process.env.E2E_API_PORT ?? '3100',
            FRONTEND_ORIGIN: process.env.E2E_WEB_ORIGIN ?? 'http://localhost:5174',
        }),
    });
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
    server.on('exit', (code) => process.exit(code ?? 0));
}

main().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
