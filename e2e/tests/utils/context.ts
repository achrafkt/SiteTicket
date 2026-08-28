import fs from 'node:fs';
import path from 'node:path';

// Written by ../../global-setup.js once the backend has finished seeding.
export type E2eContext = {
  qseOwnProjectId: string;
  qseForeignProjectId: string;
  chefChantierProjectId: string;
};

export function readE2eContext(): E2eContext {
  const file = path.resolve(__dirname, '..', '..', '.fixtures', 'context.json');
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}
