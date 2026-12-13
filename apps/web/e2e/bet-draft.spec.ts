import { expect, test } from '@playwright/test';
import { signInAsTestUser } from './sign-in';

test.describe('Bet draft', () => {
    test.beforeEach(async ({ page }) => {
        await signInAsTestUser(page);
    });

    test('lists the seeded celebrities from the API', async ({ page }) => {
        await page.goto('/celebrities');

        for (const name of ['Alpha Fixture', 'Beta Fixture', 'Gamma Fixture']) {
            await expect(page.getByText(name, { exact: true })).toBeVisible();
        }
    });

    test('asks a player without a circle to join or create one', async ({ page }) => {
        await page.goto('/celebrities');

        await expect(
            page.getByText('Rejoignez ou créez un cercle pour enregistrer un pari.'),
        ).toBeVisible();
    });
});
