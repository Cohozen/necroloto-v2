// Dedicated test database on the local Supabase Postgres, used by the API e2e
// tests (Jest) and the web e2e tests (Playwright). It never points anywhere but
// 127.0.0.1, so a test run can't touch prod or the local clone of prod data.
//
//   node scripts/test-db.cjs   create the database if missing + apply migrations

const { execSync } = require('node:child_process');
const path = require('node:path');
const { Client } = require('pg');

const TEST_DB_NAME = 'necroloto_test';
const ADMIN_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const TEST_DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:54322/${TEST_DB_NAME}`;

function assertTestDatabase(url) {
    const { hostname, pathname } = new URL(url);
    if (hostname !== '127.0.0.1' || pathname !== `/${TEST_DB_NAME}`) {
        throw new Error(
            `Refusing to run tests against ${hostname}${pathname}: not the local test database`,
        );
    }
}

async function prepareTestDatabase() {
    const admin = new Client({ connectionString: ADMIN_URL });
    try {
        await admin.connect();
    } catch (error) {
        throw new Error(
            `Local Postgres unreachable on 127.0.0.1:54322 (colima start, then supabase start in apps/api): ${error.message}`,
        );
    }
    const { rowCount } = await admin.query('select 1 from pg_database where datname = $1', [
        TEST_DB_NAME,
    ]);
    if (rowCount === 0) await admin.query(`create database ${TEST_DB_NAME}`);
    await admin.end();

    execSync('pnpm exec prisma migrate deploy', {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL, DIRECT_URL: TEST_DATABASE_URL },
        stdio: ['ignore', 'ignore', 'inherit'],
    });
}

module.exports = { TEST_DATABASE_URL, assertTestDatabase, prepareTestDatabase };

if (require.main === module) {
    prepareTestDatabase().then(
        () => console.log(`✓ ${TEST_DB_NAME} ready`),
        (error) => {
            console.error(error.message);
            process.exit(1);
        },
    );
}
