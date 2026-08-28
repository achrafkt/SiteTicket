import path from 'node:path';
import { test, expect } from '@playwright/test';
import { readE2eContext } from './utils/context';

test.use({ storageState: path.resolve(__dirname, '..', '.auth', 'qse.json') });

test.describe('RBAC — chantier access', () => {
  test('lets a qse account open the chantier it is a member of', async ({ page }) => {
    const { qseOwnProjectId } = readE2eContext();

    await page.goto(`/projects/${qseOwnProjectId}`);

    // The full hub renders — a human sees their chantier's data, not an error screen.
    await expect(page.getByRole('heading', { name: 'Avancement' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Informations' })).toBeVisible();
    await expect(page.getByText('Chantier introuvable.')).toBeHidden();
    await expect(page.getByText('Vous n’avez pas accès à ce chantier.')).toBeHidden();
  });

  test('blocks a qse account from viewing another chantier via a direct URL and shows the access-denied message on screen', async ({
    page,
  }) => {
    const { qseForeignProjectId } = readE2eContext();

    await page.goto(`/projects/${qseForeignProjectId}`);

    // What a human actually sees: the real backend denial message, not a
    // silent redirect or a generic crash — and none of the other chantier's
    // data (budget, tasks, address...) ever renders.
    await expect(page.getByText('Vous n’avez pas accès à ce chantier.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Avancement' })).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Informations' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Retour aux chantiers' })).toBeVisible();
  });
});
