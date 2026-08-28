import path from 'node:path';
import { test, expect } from '@playwright/test';
import { dragCardToColumn } from './utils/dnd';

test.describe('Kanban drag-and-drop', () => {
  test.describe('chef de chantier (allowed to modify)', () => {
    test.use({ storageState: path.resolve(__dirname, '..', '.auth', 'chefChantier.json') });

    test('lets a chef de chantier drag a card to another column and the new status survives a reload', async ({
      page,
    }) => {
      const title = `E2E kanban ${Date.now()}`;

      await page.goto('/boards');
      await expect(page.getByText('Chargement des tickets...')).toBeHidden();

      const newColumn = page.getByTestId('board-column-NEW');
      const assignedColumn = page.getByTestId('board-column-ASSIGNED');

      // Create the card straight from the "Nouveau" column so we know
      // exactly where it starts, then drag it into "Assigné".
      await newColumn.getByTitle('Créer un ticket dans "Nouveau"').click();
      await page.getByRole('button', { name: 'Réserve', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Nouveau ticket' })).toBeVisible();
      await page.getByPlaceholder('Résumé court du ticket').fill(title);
      await page.getByRole('button', { name: 'Créer le ticket' }).click();
      await expect(page.getByRole('heading', { name: 'Nouveau ticket' })).toBeHidden();

      const card = page.getByTestId('kanban-card').filter({ hasText: title });
      await expect(newColumn.getByTestId('kanban-card').filter({ hasText: title })).toBeVisible();

      await dragCardToColumn(page, card, assignedColumn);

      // What a human watching the board sees: the card is now under
      // "Assigné" and gone from "Nouveau".
      await expect(assignedColumn.getByTestId('kanban-card').filter({ hasText: title })).toBeVisible();
      await expect(newColumn.getByTestId('kanban-card').filter({ hasText: title })).toBeHidden();

      await page.reload();
      await expect(page.getByText('Chargement des tickets...')).toBeHidden();
      await expect(
        page.getByTestId('board-column-ASSIGNED').getByTestId('kanban-card').filter({ hasText: title }),
      ).toBeVisible();
      await expect(
        page.getByTestId('board-column-NEW').getByTestId('kanban-card').filter({ hasText: title }),
      ).toBeHidden();
    });
  });

  test.describe('observateur (read-only)', () => {
    test.use({ storageState: path.resolve(__dirname, '..', '.auth', 'observateur.json') });

    test('prevents an observateur from dragging a card and surfaces the reason on hover', async ({
      page,
    }) => {
      await page.goto('/boards');
      await expect(page.getByText('Chargement des tickets...')).toBeHidden();

      const card = page.getByTestId('kanban-card').first();
      await expect(card).toBeVisible();

      // dnd-kit's useDraggable({ disabled: true }) plus the reason surfaced
      // as a native tooltip — exactly what a human hovering the card sees.
      await expect(card).toHaveAttribute('title', 'Votre rôle ne permet pas de modifier ce ticket.');
      await expect(card).toHaveClass(/cursor-not-allowed/);

      const originalColumn = card.locator('xpath=ancestor::*[@data-testid][1]');
      const originalColumnTestId = await originalColumn.getAttribute('data-testid');
      expect(originalColumnTestId).toBeTruthy();
      const cardTitle = (await card.locator('p').first().innerText()).trim();

      const otherColumnTestId =
        originalColumnTestId === 'board-column-NEW' ? 'board-column-ASSIGNED' : 'board-column-NEW';
      const otherColumn = page.getByTestId(otherColumnTestId);

      await dragCardToColumn(page, card, otherColumn);

      // Nothing moved: same card, same column, no board mutation was sent.
      await expect(
        page.getByTestId(originalColumnTestId as string).getByTestId('kanban-card').filter({ hasText: cardTitle }),
      ).toBeVisible();
      await expect(otherColumn.getByTestId('kanban-card').filter({ hasText: cardTitle })).toBeHidden();
    });
  });
});
