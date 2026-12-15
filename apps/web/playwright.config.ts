import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';

// Clerk dev keys and the e2e account: the web's own env files, plus the API's
// .env for CLERK_SECRET_KEY (needed by @clerk/testing to issue a testing token).
dotenv.config({ path: ['.env.local', '.env.test.local', '../api/.env'], quiet: true });
process.env.CLERK_PUBLISHABLE_KEY ??= process.env.VITE_CLERK_PUBLISHABLE_KEY;

// Own ports, so a run never collides with the dev servers on 3000 / 5173.
const API_PORT = 3100;
const WEB_PORT = 5174;
const WEB_URL = `http://localhost:${WEB_PORT}`;

export default defineConfig({
    testDir: './e2e',
    globalSetup: './e2e/global-setup.ts',
    // The specs share one seeded test database: run them one at a time.
    workers: 1,
    fullyParallel: false,
    reporter: 'list',
    use: {
        baseURL: WEB_URL,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
    webServer: [
        {
            command: 'pnpm --filter necroloto-api start:e2e',
            url: `http://localhost:${API_PORT}`,
            env: { E2E_API_PORT: String(API_PORT), E2E_WEB_ORIGIN: WEB_URL },
            reuseExistingServer: false,
            timeout: 180_000,
        },
        {
            command: `pnpm exec vite --port ${WEB_PORT} --strictPort --force`,
            url: WEB_URL,
            env: { VITE_API_URL: `http://localhost:${API_PORT}` },
            reuseExistingServer: false,
            timeout: 60_000,
        },
    ],
});
