import type { Locator, Page } from '@playwright/test';

// dnd-kit's PointerSensor reacts to real pointer events, so a plain
// `locator.dragTo()` teleport isn't reliable — this moves the mouse in
// steps like an actual drag gesture (press, move partway, move to target,
// release), which is the pattern that consistently triggers dnd-kit's
// activation constraint and collision detection in a headless browser.
export async function dragCardToColumn(page: Page, card: Locator, column: Locator): Promise<void> {
  const cardBox = await card.boundingBox();
  const columnBox = await column.boundingBox();
  if (!cardBox || !columnBox) {
    throw new Error('Could not read bounding box for the drag source or target.');
  }

  const start = { x: cardBox.x + cardBox.width / 2, y: cardBox.y + cardBox.height / 2 };
  const end = { x: columnBox.x + columnBox.width / 2, y: columnBox.y + columnBox.height / 2 };
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(mid.x, mid.y, { steps: 10 });
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
}
