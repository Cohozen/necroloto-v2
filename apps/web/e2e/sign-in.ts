import { clerk } from '@clerk/testing/playwright';
import type { Page } from '@playwright/test';

/** Signs the e2e Clerk account in (LOGIN_TEST / PASSWORD_TEST from .env.test.local). */
export async function signInAsTestUser(page: Page): Promise<void> {
    const identifier = process.env.LOGIN_TEST;
    const password = process.env.PASSWORD_TEST;
    if (!identifier || !password) {
        throw new Error('LOGIN_TEST / PASSWORD_TEST missing from apps/web/.env.test.local');
    }

    await page.goto('/');
    // On a cold Vite start, window.Clerk appears after @clerk/testing starts polling it.
    await page.waitForFunction(() => 'Clerk' in window);
    await clerk.signIn({ page, signInParams: { strategy: 'password', identifier, password } });
}
