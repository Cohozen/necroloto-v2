// Dedicated test database on the local Supabase Postgres, used by the API e2e
// tests (Jest) and the web e2e tests (Playwright). It never points anywhere but
// 127.0.0.1, so a test run can't touch prod or the local clone of prod data.
//
//   node scripts/test-db.cjs   create the database if missing + apply migrations
//   seedWebFixtures()          reset it to the data the Playwright specs expect

const { execSync } = require('node:child_process');
const path = require('node:path');
const { Client } = require('pg');

const TEST_DB_NAME = 'necroloto_test';
const ADMIN_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const TEST_DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:54322/${TEST_DB_NAME}`;

/**
 * The current env with the test database forced, and dotenv's DOTENV_CONFIG_*
 * switches dropped: prisma.config.ts and main.ts both import 'dotenv/config',
 * and DOTENV_CONFIG_OVERRIDE would let apps/api/.env win over the test URL.
 */
function testDatabaseEnv(extra = {}) {
    const env = {
        ...process.env,
        DATABASE_URL: TEST_DATABASE_URL,
        DIRECT_URL: TEST_DATABASE_URL,
        ...extra,
    };
    for (const key of Object.keys(env)) {
        if (key.startsWith('DOTENV_CONFIG_')) delete env[key];
    }
    return env;
}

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
        env: testDatabaseEnv(),
        stdio: ['ignore', 'ignore', 'inherit'],
    });
}

const WEB_FIXTURE_CELEBRITIES = ['Alpha Fixture', 'Beta Fixture', 'Gamma Fixture'];
const WEB_JOIN_CIRCLE = { name: 'Join Fixture Circle', code: 'JOIN42' };

/**
 * Wipes the test database and seeds what the web e2e specs rely on: a season of
 * the current UTC year in its betting window, and a few living celebrities. The
 * e2e Clerk account gets its User row from the app itself on first sign-in.
 */
async function seedWebFixtures() {
    const client = new Client({ connectionString: TEST_DATABASE_URL });
    await client.connect();
    try {
        await client.query(
            'TRUNCATE "CelebritiesOnBet", "Bet", "Membership", "Circle", "Notification", "PushSubscription", "Celebrity", "Season", "SyncJob", "User" CASCADE',
        );
        await insertWebSeason(client);
        for (const name of WEB_FIXTURE_CELEBRITIES) {
            await client.query(
                `INSERT INTO "Celebrity" (id, name, birth, "updatedAt") VALUES (gen_random_uuid(), $1, '1950-01-01', now())`,
                [name],
            );
        }
        // A private circle with a known code, owned by someone other than the e2e account.
        const owner = await client.query(
            `INSERT INTO "User" (id, "clerkId", username, "updatedAt")
             VALUES (gen_random_uuid(), 'seed-circle-owner', 'circle-owner', now()) RETURNING id`,
        );
        const circle = await client.query(
            `INSERT INTO "Circle" (id, name, visibility, code, "allowNewBet", "updatedAt")
             VALUES (gen_random_uuid(), $1, 'PRIVATE', $2, true, now()) RETURNING id`,
            [WEB_JOIN_CIRCLE.name, WEB_JOIN_CIRCLE.code],
        );
        await client.query(
            `INSERT INTO "Membership" (id, "userId", "circleId", role)
             VALUES (gen_random_uuid(), $1, $2, 'ADMIN')`,
            [owner.rows[0].id, circle.rows[0].id],
        );
    } finally {
        await client.end();
    }
}

/** The current UTC year's season, in its betting window. */
async function insertWebSeason(client) {
    await client.query(
        `INSERT INTO "Season" (id, year, "betStartDate", "betEndDate", "openDate", "closeDate", "updatedAt")
         VALUES (gen_random_uuid(), extract(year from now() at time zone 'utc'),
                 now() - interval '1 day', now() + interval '10 days',
                 now() + interval '20 days', now() + interval '300 days', now())`,
    );
}

async function withTestClient(run) {
    const client = new Client({ connectionString: TEST_DATABASE_URL });
    await client.connect();
    try {
        return await run(client);
    } finally {
        await client.end();
    }
}

/** Drops the current year's season (phase `none`), or puts it back as seeded. */
async function setWebSeasonPresent(present) {
    await withTestClient(async (client) => {
        await client.query(
            `DELETE FROM "Season" WHERE year = extract(year from now() at time zone 'utc')`,
        );
        if (present) await insertWebSeason(client);
    });
}

/**
 * Makes the e2e account (the only provisioned user besides the seeded owner) a
 * member of the fixture circle. `resetWebMemberships` undoes it.
 */
async function joinWebCircleAsE2eUser() {
    await withTestClient(async (client) => {
        const { rowCount } = await client.query(
            `INSERT INTO "Membership" (id, "userId", "circleId", role)
             SELECT gen_random_uuid(), u.id, c.id, 'MEMBER'
             FROM "User" u, "Circle" c
             WHERE u."clerkId" <> 'seed-circle-owner' AND c.code = $1`,
            [WEB_JOIN_CIRCLE.code],
        );
        if (rowCount !== 1) {
            throw new Error(`Expected one provisioned e2e user, found ${rowCount}`);
        }
    });
}

/**
 * Adds a plain MEMBER (username `fixture-member`) to the fixture circle, so the
 * members screen has a row with admin actions. `resetWebMemberships` removes it (and its user). Call it after
 * `makeE2eUserWebCircleAdmin`, which promotes every non-owner membership.
 */
async function addWebCircleMember() {
    await withTestClient(async (client) => {
        const user = await client.query(
            `INSERT INTO "User" (id, "clerkId", username, "updatedAt")
             VALUES (gen_random_uuid(), 'seed-circle-member', 'fixture-member', now())
             ON CONFLICT ("clerkId") DO UPDATE SET username = EXCLUDED.username
             RETURNING id`,
        );
        await client.query(
            `INSERT INTO "Membership" (id, "userId", "circleId", role)
             SELECT gen_random_uuid(), $1, id, 'MEMBER' FROM "Circle" WHERE code = $2`,
            [user.rows[0].id, WEB_JOIN_CIRCLE.code],
        );
    });
}

/**
 * Removes every membership except the circle owner's, so a spec that joins the
 * fixture circle leaves the e2e account circle-less for the specs that follow.
 */
async function resetWebMemberships() {
    const client = new Client({ connectionString: TEST_DATABASE_URL });
    await client.connect();
    try {
        await client.query(`DELETE FROM "Membership" WHERE role <> 'ADMIN'`);
        // The helpers above assume the e2e account is the only non-owner user.
        await client.query(`DELETE FROM "User" WHERE "clerkId" = 'seed-circle-member'`);
    } finally {
        await client.end();
    }
}

/** Sets the fixture circle's per-circle bet limit. */
async function setWebCircleBetLimit(limit) {
    await withTestClient(async (client) => {
        await client.query(`UPDATE "Circle" SET "maxBetCelebrities" = $1 WHERE code = $2`, [
            limit,
            WEB_JOIN_CIRCLE.code,
        ]);
    });
}

/** Makes the e2e account an ADMIN of the fixture circle (the settings screen needs it). */
async function makeE2eUserWebCircleAdmin() {
    await withTestClient(async (client) => {
        await client.query(
            `UPDATE "Membership" SET role = 'ADMIN'
             WHERE "userId" IN (SELECT id FROM "User" WHERE "clerkId" <> 'seed-circle-owner')`,
        );
    });
}

/** A bet of the e2e account in the fixture circle (current year) holding the first `count` fixture celebrities. */
async function seedE2eUserWebBet(count) {
    await withTestClient(async (client) => {
        const bet = await client.query(
            `INSERT INTO "Bet" (id, "userId", "circleId", year, "updatedAt")
             SELECT gen_random_uuid(), u.id, c.id, extract(year from now() at time zone 'utc'), now()
             FROM "User" u, "Circle" c
             WHERE u."clerkId" <> 'seed-circle-owner' AND c.code = $1 RETURNING id`,
            [WEB_JOIN_CIRCLE.code],
        );
        await client.query(
            `INSERT INTO "CelebritiesOnBet" ("betId", "celebrityId", "updatedAt")
             SELECT $1, id, now() FROM "Celebrity" ORDER BY name LIMIT $2`,
            [bet.rows[0].id, count],
        );
    });
}

/** Resets what the bet-limit specs wrote: bets, limit and the e2e account's role. */
async function resetWebBetLimit() {
    await withTestClient(async (client) => {
        await client.query('TRUNCATE "CelebritiesOnBet", "Bet" CASCADE');
        await client.query(
            `UPDATE "Membership" SET role = 'MEMBER'
             WHERE "userId" IN (SELECT id FROM "User" WHERE "clerkId" <> 'seed-circle-owner')`,
        );
        await client.query(`UPDATE "Circle" SET "maxBetCelebrities" = 50 WHERE code = $1`, [
            WEB_JOIN_CIRCLE.code,
        ]);
    });
}

/** Deletes the circles a spec created (every circle but the fixture one). */
async function deleteWebCreatedCircles() {
    await withTestClient(async (client) => {
        await client.query(
            `DELETE FROM "Membership" WHERE "circleId" IN (SELECT id FROM "Circle" WHERE code IS DISTINCT FROM $1)`,
            [WEB_JOIN_CIRCLE.code],
        );
        await client.query(`DELETE FROM "Circle" WHERE code IS DISTINCT FROM $1`, [
            WEB_JOIN_CIRCLE.code,
        ]);
    });
}

/** Adds (or removes) a closed season for the previous UTC year, a second tab in the year selector. */
async function setWebPastSeasonPresent(present) {
    await withTestClient(async (client) => {
        await client.query(
            `DELETE FROM "Season" WHERE year = extract(year from now() at time zone 'utc') - 1`,
        );
        if (!present) return;
        await client.query(
            `INSERT INTO "Season" (id, year, "betStartDate", "betEndDate", "openDate", "closeDate", "updatedAt")
             VALUES (gen_random_uuid(), extract(year from now() at time zone 'utc') - 1,
                     now() - interval '700 days', now() - interval '600 days',
                     now() - interval '500 days', now() - interval '400 days', now())`,
        );
    });
}

module.exports = {
    setWebPastSeasonPresent,
    addWebCircleMember,
    deleteWebCreatedCircles,
    makeE2eUserWebCircleAdmin,
    resetWebBetLimit,
    seedE2eUserWebBet,
    setWebCircleBetLimit,
    TEST_DATABASE_URL,
    assertTestDatabase,
    prepareTestDatabase,
    joinWebCircleAsE2eUser,
    resetWebMemberships,
    seedWebFixtures,
    setWebSeasonPresent,
    WEB_JOIN_CIRCLE,
    testDatabaseEnv,
};

if (require.main === module) {
    prepareTestDatabase().then(
        () => console.log(`✓ ${TEST_DB_NAME} ready`),
        (error) => {
            console.error(error.message);
            process.exit(1);
        },
    );
}
