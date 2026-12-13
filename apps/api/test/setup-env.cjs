// Runs before each e2e test file, before AppModule is imported. apps/api/.env is
// never loaded here (only main.ts imports dotenv), so the tests see the test
// database and no external service: Storage, Web Push and the Clerk admin
// fallback all stay off.
const { TEST_DATABASE_URL, assertTestDatabase } = require('../scripts/test-db.cjs');

process.env.DATABASE_URL = TEST_DATABASE_URL;
assertTestDatabase(process.env.DATABASE_URL);

for (const key of [
    'SUPABASE_URL',
    'SUPABASE_SECRET_KEY',
    'VAPID_PUBLIC_KEY',
    'VAPID_PRIVATE_KEY',
    'CLERK_SECRET_KEY',
    'ADMIN_CLERK_IDS',
]) {
    delete process.env[key];
}
