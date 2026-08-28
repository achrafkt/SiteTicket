// Runs once, after the backend/web webServers Playwright manages are both
// healthy (see playwright.config.ts — Playwright starts webServer before
// globalSetup), so the backend has already finished its onApplicationBootstrap
// seed (SEED_DEMO_DATA=true) by the time this queries the database.
//
// Resolves the chantier ids the RBAC test needs (a qse account's own chantier
// vs. one it isn't a member of) and gives the observateur demo account a
// chantier to see on the Kanban board — the seed never adds observateur users
// as ProjectMember, so without this the "cannot drag" test would have no
// visible card to attempt dragging. Plain CommonJS + a direct Prisma query
// (reusing the backend's own generated client, not a second copy installed
// here) so this never has to go through the rate-limited POST /auth/login.
//
// Keep TEST_DATABASE_URL and the demo emails in sync with
// backend/src/prisma/prisma-seed.service.ts and e2e/tests/utils/accounts.ts.
const fs = require('node:fs');
const path = require('node:path');

const BACKEND_DIR = path.resolve(__dirname, '..', 'backend');
const TEST_DATABASE_URL =
  'postgresql://site_ticket_test:site_ticket_test@localhost:5433/site_ticket_test?schema=public';
const FIXTURES_DIR = path.resolve(__dirname, '.fixtures');
const FIXTURES_FILE = path.join(FIXTURES_DIR, 'context.json');

const QSE_OWN_EMAIL = 'adil.belhaj@site-ticket.local';
const QSE_OTHER_MEMBER_EMAIL = 'loubna.elouazzani@site-ticket.local';
const CHEF_CHANTIER_EMAIL = 'hicham.bakkali@site-ticket.local';
const OBSERVATEUR_EMAIL = 'meryem.elfassi@site-ticket.local';

module.exports = async function globalSetup() {
  const { PrismaClient } = require(path.join(BACKEND_DIR, 'node_modules', '@prisma', 'client'));
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });

  try {
    const [qseOwn, qseOtherMember, chefChantier, observateur] = await Promise.all(
      [QSE_OWN_EMAIL, QSE_OTHER_MEMBER_EMAIL, CHEF_CHANTIER_EMAIL, OBSERVATEUR_EMAIL].map((email) =>
        prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } }),
      ),
    );

    const ownMembership = await prisma.projectMember.findFirstOrThrow({
      where: { user_id: qseOwn.id },
      select: { project_id: true },
    });

    const foreignMembership = await prisma.projectMember.findFirstOrThrow({
      where: { user_id: qseOtherMember.id, project_id: { not: ownMembership.project_id } },
      select: { project_id: true },
    });

    const chefMembership = await prisma.projectMember.findFirstOrThrow({
      where: { user_id: chefChantier.id },
      select: { project_id: true },
    });

    await prisma.projectMember.upsert({
      where: {
        project_id_user_id: { project_id: chefMembership.project_id, user_id: observateur.id },
      },
      update: {},
      create: {
        project_id: chefMembership.project_id,
        user_id: observateur.id,
        role_on_project: 'Observateur',
      },
    });

    fs.mkdirSync(FIXTURES_DIR, { recursive: true });
    fs.writeFileSync(
      FIXTURES_FILE,
      JSON.stringify(
        {
          qseOwnProjectId: ownMembership.project_id,
          qseForeignProjectId: foreignMembership.project_id,
          chefChantierProjectId: chefMembership.project_id,
        },
        null,
        2,
      ),
    );

    console.log('[e2e] Fixtures resolved:', FIXTURES_FILE);
  } finally {
    await prisma.$disconnect();
  }
};
