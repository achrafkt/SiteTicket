// Real demo accounts seeded by backend/src/prisma/prisma-seed.service.ts
// (SEED_DEMO_DATA=true, set for the E2E backend in playwright.config.ts).
// All Marrakech demo accounts share one password; keep DEMO_PASSWORD in sync
// with playwright.config.ts's DEMO_USER_PASSWORD.
export const DEMO_PASSWORD = 'Demo1234!';

export const ACCOUNTS = {
  conducteurTravaux: {
    email: 'rachid.filali@site-ticket.local',
    password: DEMO_PASSWORD,
    fullName: 'Rachid Filali',
    roleName: 'Conducteur de travaux',
  },
  chefChantier: {
    email: 'hicham.bakkali@site-ticket.local',
    password: DEMO_PASSWORD,
    fullName: 'Hicham Bakkali',
    roleName: 'Chef de chantier',
  },
  qse: {
    email: 'adil.belhaj@site-ticket.local',
    password: DEMO_PASSWORD,
    fullName: 'Adil Belhaj',
    roleName: 'QSE',
  },
  observateur: {
    email: 'meryem.elfassi@site-ticket.local',
    password: DEMO_PASSWORD,
    fullName: 'Meryem El Fassi',
    roleName: 'Observateur',
  },
} as const;

export type AccountKey = keyof typeof ACCOUNTS;
