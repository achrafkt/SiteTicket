import { test, expect } from '@playwright/test';
import { ACCOUNTS } from './utils/accounts';

// No storageState here on purpose — these tests exercise the real login form
// itself, so each browser context must start logged out.
test.use({ storageState: { cookies: [], origins: [] } });

// POST /auth/login is throttled to 5 requests per 60s (real security control —
// see backend/src/auth/auth.controller.ts). This suite already spends 3 of
// that budget in tests/auth.setup.ts, so the two tests below (the only ones
// allowed to exercise the real login form) are deliberately combined into one
// live login rather than two, and the negative test below is the other —
// exactly 5 total, matching the limit instead of tripping it.
test.describe('Authentication', () => {
  test('logs in with a valid demo account, lands on the helpdesk, and keeps the session alive across a reload (F5)', async ({
    page,
  }) => {
    const account = ACCOUNTS.conducteurTravaux;

    await page.goto('/login');
    await page.getByLabel('Email').fill(account.email);
    await page.getByLabel('Mot de passe').fill(account.password);
    await page.getByRole('button', { name: 'Se connecter' }).click();

    await expect(page).toHaveURL(/\/helpdesk$/);
    // A human landing here sees the "Mes tickets" list, not a spinner or an error.
    await expect(page.getByText('Chargement des tickets...')).toBeHidden();
    await expect(page.getByText('Mes tickets', { exact: true })).toBeVisible();

    // Confirm it's really *this* account that's connected, not just "some" session.
    await page.getByTitle('Réglages').click();
    await expect(page.getByText(`${account.fullName} · ${account.roleName}`)).toBeVisible();

    await page.reload();

    // Still on the helpdesk, still authenticated — no bounce back to /login.
    await expect(page).toHaveURL(/\/helpdesk$/);
    await expect(page.getByText('Mes tickets', { exact: true })).toBeVisible();
    await page.getByTitle('Réglages').click();
    await expect(page.getByText(`${account.fullName} · ${account.roleName}`)).toBeVisible();
  });

  test('shows an inline error and stays on the login page when credentials are invalid', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(ACCOUNTS.conducteurTravaux.email);
    await page.getByLabel('Mot de passe').fill('WrongPassword123!');
    await page.getByRole('button', { name: 'Se connecter' }).click();

    await expect(page.getByText('Email ou mot de passe invalide.')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    // No token slipped into storage despite the failed attempt.
    expect(await page.evaluate(() => localStorage.getItem('site-ticket-token'))).toBeNull();
  });
});
