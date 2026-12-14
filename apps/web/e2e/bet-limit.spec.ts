import { expect, test } from '@playwright/test';
// @ts-expect-error the API's seed script is untyped CommonJS
import testDb from '../../api/scripts/test-db.cjs';
import { signInAsTestUser } from './sign-in';

const {
    deleteWebCreatedCircles,
    joinWebCircleAsE2eUser,
    makeE2eUserWebCircleAdmin,
    resetWebBetLimit,
    resetWebMemberships,
    seedE2eUserWebBet,
    setWebCircleBetLimit,
    WEB_JOIN_CIRCLE,
} = testDb;

/** Signs in (provisioning the e2e user row) then makes it a member of the fixture circle. */
async function signInAsCircleMember(page: import('@playwright/test').Page) {
    await signInAsTestUser(page);
    const summary = page.waitForResponse((response) =>
        /\/circle\/user\/[^/]+\/summary/.test(response.url()),
    );
    await page.goto('/celebrities');
    expect((await summary).status()).toBe(200);
    await joinWebCircleAsE2eUser();
}

test.describe('Per-circle bet limit', () => {
    test.afterEach(async () => {
        await resetWebBetLimit();
        await deleteWebCreatedCircles();
        await resetWebMemberships();
    });

    test('caps the draft at the circle limit and ignores picks beyond it', async ({ page }) => {
        await signInAsCircleMember(page);
        await setWebCircleBetLimit(2);
        await page.goto('/celebrities');

        await expect(page.getByText('/ 2', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: /Alpha Fixture/ }).click();
        await page.getByRole('button', { name: /Beta Fixture/ }).click();
        await page.getByRole('button', { name: /Gamma Fixture/ }).click();

        await expect(page.getByText('liste complète')).toBeVisible();
        await expect(page.getByRole('button', { name: /Valider/ })).toBeEnabled();
    });

    test('flags a bet above a lowered limit and blocks validation', async ({ page }) => {
        await signInAsCircleMember(page);
        await seedE2eUserWebBet(3);
        await setWebCircleBetLimit(2);
        await page.goto('/celebrities');

        await expect(page.getByText('1 en trop')).toBeVisible();
        await expect(
            page.getByText('Ce cercle limite les paris à 2 célébrités : retirez-en 1.'),
        ).toBeVisible();
        await expect(page.getByRole('button', { name: /Valider/ })).toBeDisabled();

        await page.getByRole('button', { name: /Gamma Fixture/ }).click();

        await expect(page.getByText('1 en trop')).toBeHidden();
        await expect(page.getByRole('button', { name: /Valider/ })).toBeEnabled();
    });

    test('lets a circle admin change the limit during the betting window', async ({ page }) => {
        await signInAsCircleMember(page);
        await makeE2eUserWebCircleAdmin();
        await page.goto('/circles');
        await page.getByText(WEB_JOIN_CIRCLE.name).first().click();
        await expect(page).toHaveURL(/\/circles\/[0-9a-f-]{36}$/);
        await page.goto(`${new URL(page.url()).pathname}/settings`);

        const field = page.getByRole('spinbutton');
        await expect(page.getByText('Célébrités par pari')).toBeVisible();
        await expect(field).toBeEnabled();
        await field.fill('7');

        const update = page.waitForResponse(
            (response) =>
                /\/circle\/[0-9a-f-]{36}$/.test(response.url()) &&
                response.request().method() === 'PATCH',
        );
        await page.getByRole('button', { name: /Enregistrer/ }).click();
        expect((await update).status()).toBe(200);

        await page.goto('/celebrities');
        await expect(page.getByText('/ 7', { exact: true })).toBeVisible();
    });

    test('creates a circle with a custom limit and saves a rename without resending it', async ({
        page,
    }) => {
        await signInAsTestUser(page);
        await page.goto('/circles/new');
        await page.getByPlaceholder('Nom du cercle').fill('Limit Twelve');
        await page.getByRole('spinbutton').fill('12');

        const created = page.waitForResponse(
            (response) =>
                new URL(response.url()).pathname === '/circle' &&
                response.request().method() === 'POST',
        );
        await page.getByRole('button', { name: /Créer le cercle/ }).click();
        const response = await created;
        expect(response.status()).toBe(201);
        expect((await response.json()).maxBetCelebrities).toBe(12);

        await expect(page).toHaveURL(/\/circles\/[0-9a-f-]{36}$/);
        await page.goto(`${new URL(page.url()).pathname}/settings`);
        await expect(page.getByRole('spinbutton')).toHaveValue('12');

        await page.getByRole('textbox').first().fill('Limit Twelve Renamed');
        const update = page.waitForResponse(
            (response) =>
                /\/circle\/[0-9a-f-]{36}$/.test(response.url()) &&
                response.request().method() === 'PATCH',
        );
        await page.getByRole('button', { name: /Enregistrer/ }).click();
        const patch = await update;
        expect(patch.status()).toBe(200);
        expect(patch.request().postDataJSON()).not.toHaveProperty('maxBetCelebrities');
    });
});
