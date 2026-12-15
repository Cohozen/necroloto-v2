import { expect, test } from '@playwright/test';
// @ts-expect-error the API's seed script is untyped CommonJS
import testDb from '../../api/scripts/test-db.cjs';
import { signInAsTestUser } from './sign-in';

const {
    joinWebCircleAsE2eUser,
    resetWebBetLimit,
    resetWebMemberships,
    seedE2eUserWebBet,
    setWebPastSeasonPresent,
} = testDb;

const currentYear = new Date().getUTCFullYear();
const pastYear = currentYear - 1;

test.describe('Circle year selector', () => {
    test.afterEach(async () => {
        await setWebPastSeasonPresent(false);
        await resetWebBetLimit();
        await resetWebMemberships();
    });

    test('opens on the year with bets and greys the year without any', async ({ page }) => {
        await signInAsTestUser(page);
        const summary = page.waitForResponse((response) =>
            /\/circle\/user\/[^/]+\/summary/.test(response.url()),
        );
        await page.goto('/celebrities');
        expect((await summary).status()).toBe(200);
        await joinWebCircleAsE2eUser();
        await seedE2eUserWebBet(1);
        await setWebPastSeasonPresent(true);

        await page.goto('/circles');
        await page
            .getByRole('link', { name: /Join Fixture Circle/ })
            .first()
            .click();
        await expect(page).toHaveURL(/\/circles\/[0-9a-f-]{36}$/);

        const current = page.getByRole('button', { name: String(currentYear), exact: true });
        const past = page.getByRole('button', { name: String(pastYear), exact: true });
        await expect(current.first()).toBeVisible();
        await expect(current.first()).toBeEnabled();
        await expect(current.first()).toHaveAttribute('aria-pressed', 'true');
        await expect(past.first()).toBeDisabled();
    });
});
