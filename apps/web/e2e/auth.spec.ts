import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';

// These go through the app's own Clerk wiring (Show, RedirectToSignIn, the legacy useSignIn
// form), which signInAsTestUser bypasses.
test.describe('Authentication', () => {
    test('sends an anonymous visitor of the app to the sign-in page', async ({ page }) => {
        await page.goto('/dashboard');
        await expect(page).toHaveURL(/\/sign-in/);
        await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible();
    });

    test('signs in through the custom form and lands on the dashboard', async ({ page }) => {
        const identifier = process.env.LOGIN_TEST;
        const password = process.env.PASSWORD_TEST;
        if (!identifier || !password) {
            throw new Error('LOGIN_TEST / PASSWORD_TEST missing from apps/web/.env.test.local');
        }
        await setupClerkTestingToken({ page });

        await page.goto('/sign-in');
        await page.getByPlaceholder('vous@exemple.com').fill(identifier);
        await page.locator('input[type="password"]').fill(password);
        await page.getByRole('button', { name: 'Continuer', exact: true }).click();

        await expect(page).toHaveURL(/\/dashboard$/);
    });

    test('shows the Clerk error on a wrong password', async ({ page }) => {
        const identifier = process.env.LOGIN_TEST;
        if (!identifier) throw new Error('LOGIN_TEST missing from apps/web/.env.test.local');
        await setupClerkTestingToken({ page });

        await page.goto('/sign-in');
        await page.getByPlaceholder('vous@exemple.com').fill(identifier);
        await page.locator('input[type="password"]').fill('not-the-password-123');
        await page.getByRole('button', { name: 'Continuer', exact: true }).click();

        await expect(page.getByText(/password is incorrect/i).first()).toBeVisible();
        await expect(page).toHaveURL(/\/sign-in/);
    });
});
