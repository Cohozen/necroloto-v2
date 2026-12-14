import { expect, test } from '@playwright/test';
// @ts-expect-error the API's seed script is untyped CommonJS
import testDb from '../../api/scripts/test-db.cjs';
import { signInAsTestUser } from './sign-in';

const { joinWebCircleAsE2eUser, resetWebMemberships, setWebSeasonPresent } = testDb;

/** Without a season for the year, the draft is read-only (the API refuses the write too). */
test.describe('Bet draft without a season', () => {
    test.afterEach(async () => {
        await setWebSeasonPresent(true);
        await resetWebMemberships();
    });

    test('locks the draft of a circle member when the year has no season', async ({ page }) => {
        await signInAsTestUser(page);
        // The summary needs the provisioned user: once it answers, the row exists.
        const summary = page.waitForResponse((response) =>
            /\/circle\/user\/[^/]+\/summary/.test(response.url()),
        );
        await page.goto('/celebrities');
        expect((await summary).status()).toBe(200);

        await joinWebCircleAsE2eUser();
        await setWebSeasonPresent(false);
        await page.reload();

        await expect(
            page.getByText('🔒 Les paris ne sont pas ouverts pour cette saison.'),
        ).toBeVisible();
        // The list itself is frozen, not only the (already disabled when empty) save button.
        await expect(page.getByRole('button', { name: /Alpha Fixture/ })).toBeDisabled();
        await expect(page.getByRole('button', { name: /Valider/ })).toBeDisabled();
    });
});
