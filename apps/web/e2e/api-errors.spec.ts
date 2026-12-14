import { expect, type Page, test } from '@playwright/test';
// @ts-expect-error the API's seed script is untyped CommonJS
import testDb from '../../api/scripts/test-db.cjs';
import { signInAsTestUser } from './sign-in';

const {
    addWebCircleMember,
    deleteWebCreatedCircles,
    joinWebCircleAsE2eUser,
    makeE2eUserWebCircleAdmin,
    resetWebBetLimit,
    resetWebMemberships,
    WEB_JOIN_CIRCLE,
} = testDb;

/** Answers every API request whose path matches `pathPattern` and method with a JSON error. */
async function failApi(
    page: Page,
    method: string,
    pathPattern: RegExp,
    status: number,
    body: Record<string, unknown>,
) {
    await page.route(
        (url) => isApiRequestFromBase(url) && pathPattern.test(url.pathname),
        async (route) => {
            if (route.request().method() !== method) {
                await route.fallback();
                return;
            }
            await route.fulfill({
                status,
                contentType: 'application/json',
                body: JSON.stringify(body),
            });
        },
    );
}

/** The API runs on 3100, the Vite app on 5174. */
function isApiRequestFromBase(url: URL): boolean {
    return url.port === '3100';
}

test.describe('API failures are shown, not hidden', () => {
    test.afterEach(async () => {
        await resetWebBetLimit();
        await deleteWebCreatedCircles();
        await resetWebMemberships();
    });

    test('a failed celebrity load shows the error text and one toast', async ({ page }) => {
        await signInAsTestUser(page);
        const id = '00000000-0000-4000-8000-000000000001';
        await failApi(page, 'GET', new RegExp(`/celebrities/${id}$`), 500, {
            message: 'Internal server error',
        });

        await page.goto(`/celebrities/${id}`);

        await expect(page.getByText('Impossible de charger la fiche.')).toBeVisible();
        await expect(page.getByText('Impossible de charger les données.')).toHaveCount(1);
        await expect(page.getByText('Célébrité introuvable.')).toHaveCount(0);
    });

    test.describe('circle members', () => {
        async function openMembers(page: Page) {
            await signInAsTestUser(page);
            const summary = page.waitForResponse((response) =>
                /\/circle\/user\/[^/]+\/summary/.test(response.url()),
            );
            await page.goto('/celebrities');
            expect((await summary).status()).toBe(200);
            await joinWebCircleAsE2eUser();
            await makeE2eUserWebCircleAdmin();
            await addWebCircleMember();

            await page.goto('/circles');
            await page.getByText(WEB_JOIN_CIRCLE.name).click();
            await expect(page).toHaveURL(/\/circles\/[0-9a-f-]{36}$/);
            await page.goto(`${page.url()}/members`);
            await expect(page.getByRole('button', { name: /^Gérer fixture-member/ })).toBeVisible();
        }

        test('a refused role change toasts the API reason', async ({ page }) => {
            await openMembers(page);
            await failApi(page, 'PATCH', /\/circle\/[^/]+\/members\/[^/]+/, 403, {
                message: 'Le cercle doit garder un admin.',
            });

            await page.getByRole('button', { name: /^Gérer fixture-member/ }).click();
            await page.getByRole('menuitem', { name: /Promouvoir admin/ }).click();

            await expect(page.getByText('Le cercle doit garder un admin.')).toBeVisible();
        });

        test('a refused removal toasts the API reason', async ({ page }) => {
            await openMembers(page);
            await failApi(page, 'DELETE', /\/circle\/[^/]+\/members\/[^/]+/, 403, {
                message: 'Le créateur ne peut pas être retiré.',
            });

            await page.getByRole('button', { name: /^Gérer fixture-member/ }).click();
            await page.getByRole('menuitem', { name: /Retirer du cercle/ }).click();
            await page.getByRole('button', { name: /^Retirer$/ }).click();

            await expect(page.getByText('Le créateur ne peut pas être retiré.')).toBeVisible();
        });
    });

    test('a failed first-sign-in provisioning is attempted once and toasted', async ({ page }) => {
        let posts = 0;
        await page.route(
            (url) => isApiRequestFromBase(url) && url.pathname.startsWith('/users'),
            async (route) => {
                const request = route.request();
                const path = new URL(request.url()).pathname;
                if (request.method() === 'GET' && path.startsWith('/users/clerk/')) {
                    await route.fulfill({ status: 200, contentType: 'application/json', body: '' });
                    return;
                }
                if (request.method() === 'POST' && path === '/users') {
                    posts += 1;
                    await route.fulfill({
                        status: 400,
                        contentType: 'application/json',
                        body: JSON.stringify({ message: 'Pseudo déjà pris.' }),
                    });
                    return;
                }
                await route.fallback();
            },
        );

        // The landing sends a signed-in visitor to /dashboard in the same document:
        // a page.goto here would reload the app and legitimately provision again.
        await signInAsTestUser(page);
        await expect(page).toHaveURL(/\/dashboard$/);

        await expect(page.getByText('Pseudo déjà pris.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
        await page.waitForTimeout(1500);
        expect(posts).toBe(1);
    });
});
