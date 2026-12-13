import { expect, test } from '@playwright/test';
// @ts-expect-error the API's seed script is untyped CommonJS
import testDb from '../../api/scripts/test-db.cjs';
import { signInAsTestUser } from './sign-in';

const { resetWebMemberships, WEB_JOIN_CIRCLE } = testDb;

test.describe('Join a circle by code', () => {
    // Joining writes a membership: clean up so the specs that expect no circle still hold.
    test.beforeEach(async ({ page }) => {
        await resetWebMemberships();
        await signInAsTestUser(page);
    });
    test.afterAll(async () => {
        await resetWebMemberships();
    });

    test('joins the circle with its code and finds it in "Mes cercles"', async ({ page }) => {
        await page.goto('/circles/join');
        await page.getByRole('textbox').fill(WEB_JOIN_CIRCLE.code);

        const membership = page.waitForResponse(
            (response) =>
                response.url().endsWith('/membership') && response.request().method() === 'POST',
        );
        await page.getByRole('button', { name: /Rejoindre le cercle/ }).click();
        expect((await membership).status()).toBe(201);

        await expect(page).toHaveURL(/\/circles\/[0-9a-f-]{36}$/);
        await expect(page.getByText(WEB_JOIN_CIRCLE.name).first()).toBeVisible();

        await page.goto('/circles');
        await expect(page.getByText(WEB_JOIN_CIRCLE.name)).toBeVisible();
    });

    test('refuses an unknown code and stays on the join screen', async ({ page }) => {
        await page.goto('/circles/join');
        await page.getByRole('textbox').fill('ZZZ999');
        await page.getByRole('button', { name: /Rejoindre le cercle/ }).click();

        await expect(page.getByText('Aucun cercle ne correspond à ce code.')).toBeVisible();
        await expect(page).toHaveURL(/\/circles\/join$/);
    });
});
