import fs from 'node:fs';
import path from 'node:path';
import { test as setup } from '@playwright/test';
import { ACCOUNTS, type AccountKey } from './utils/accounts';
import { BACKEND_URL, WEB_URL } from '../playwright.config';

// Official Playwright "auth setup project" pattern: log in once per role via
// the API (not the UI — cheaper, and we don't want every spec re-spending
// the login route's 5-requests-per-60s throttle) and persist localStorage to
// disk. Specs that don't specifically test the login form itself (ticket
// creation, RBAC, kanban) load one of these instead of logging in again.
const STORAGE_DIR = path.resolve(__dirname, '..', '.auth');
fs.mkdirSync(STORAGE_DIR, { recursive: true });

const ROLES_TO_AUTHENTICATE: AccountKey[] = ['chefChantier', 'qse', 'observateur'];

for (const role of ROLES_TO_AUTHENTICATE) {
  setup(`authenticate as ${role}`, async ({ page, request }) => {
    const account = ACCOUNTS[role];

    const response = await request.post(`${BACKEND_URL}/auth/login`, {
      data: { email: account.email, password: account.password },
    });
    if (!response.ok()) {
      throw new Error(
        `Login setup failed for ${account.email}: ${response.status()} ${await response.text()}`,
      );
    }
    const { accessToken, user } = await response.json();

    // Needs a real page on the app's origin before localStorage is settable.
    await page.goto(WEB_URL);
    await page.evaluate(
      ({ token, storedUser }) => {
        localStorage.setItem('site-ticket-token', token);
        localStorage.setItem('site-ticket-user', JSON.stringify(storedUser));
      },
      { token: accessToken, storedUser: user },
    );

    await page.context().storageState({ path: path.join(STORAGE_DIR, `${role}.json`) });
  });
}
