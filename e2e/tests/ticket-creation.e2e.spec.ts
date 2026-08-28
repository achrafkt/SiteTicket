import path from 'node:path';
import { test, expect } from '@playwright/test';

test.use({ storageState: path.resolve(__dirname, '..', '.auth', 'chefChantier.json') });

test.describe('Ticket creation', () => {
  test('creates a ticket end-to-end and shows it in the ticket list', async ({ page }) => {
    const title = `E2E création ticket ${Date.now()}`;

    await page.goto('/helpdesk');
    await expect(page.getByText('Mes tickets', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Créer', exact: true }).click();
    await page.getByRole('button', { name: 'Réserve', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Nouveau ticket' })).toBeVisible();
    await page.getByPlaceholder('Résumé court du ticket').fill(title);
    // Self-assign so the ticket shows up under the default "Mes tickets" view.
    await page.getByRole('button', { name: "M'assigner ce ticket" }).click();

    const submitButton = page.getByRole('button', { name: 'Créer le ticket' });
    await expect(submitButton).toBeEnabled();
    await submitButton.click();

    // The create panel closes, the ticket a human just typed is now in
    // their list, and its detail view (opened automatically) shows the same
    // title — the actual, on-screen proof of creation, not just a 2xx.
    await expect(page.getByRole('heading', { name: 'Nouveau ticket' })).toBeHidden();
    await expect(page.getByRole('button', { name: title })).toBeVisible();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  });

  test('keeps the submit button disabled and creates nothing while the title is empty', async ({
    page,
  }) => {
    await page.goto('/helpdesk');
    await expect(page.getByText('Mes tickets', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Créer', exact: true }).click();
    await page.getByRole('button', { name: 'Réserve', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Nouveau ticket' })).toBeVisible();

    const submitButton = page.getByRole('button', { name: 'Créer le ticket' });
    const titleInput = page.getByPlaceholder('Résumé court du ticket');

    // Empty title: a human sees a greyed-out, unclickable submit button.
    await expect(titleInput).toHaveValue('');
    await expect(submitButton).toBeDisabled();

    // Typing enables it, clearing disables it again — the same visible
    // validation a human would probe by trial before giving up and typing
    // a real title.
    await titleInput.fill('Titre temporaire');
    await expect(submitButton).toBeEnabled();
    await titleInput.fill('');
    await expect(submitButton).toBeDisabled();

    // Closing without a title creates nothing.
    await page.getByRole('button', { name: 'Annuler' }).click();
    await expect(page.getByRole('heading', { name: 'Nouveau ticket' })).toBeHidden();
  });
});
