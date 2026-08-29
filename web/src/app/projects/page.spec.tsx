import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTicketStore } from '@/store/ticket-store';
import { makePerson } from '@/test-utils/fixtures';
import { ApiError } from '@/lib/api';
import { getProjectHubs, type ApiProjectHub } from '@/lib/project-hub-api';
import ProjectsPage from './page';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/lib/project-hub-api', () => ({
  getProjectHubs: vi.fn(),
}));

vi.mock('@/components/projects/ProjectHubFormPanel', () => ({
  ProjectHubFormPanel: ({ onClose }: { onClose: () => void }) => (
    <div>
      <p>Formulaire de création</p>
      <button type="button" onClick={onClose}>
        Fermer le formulaire
      </button>
    </div>
  ),
}));

const mockedGetProjectHubs = vi.mocked(getProjectHubs);

function apiProject(overrides: Partial<ApiProjectHub> = {}): ApiProjectHub {
  return {
    id: 'project-1',
    name: 'Résidence Les Terrasses',
    code: 'RLT-AB12',
    address: '12 rue des Lilas',
    lat: null,
    lng: null,
    client_name: 'Ville de Casablanca',
    description: null,
    status: 'actif',
    progress_percent: 40,
    budget_planned: 2450000,
    budget_spent: 900000,
    budget_variance: null,
    start_date: '2026-01-15T00:00:00.000Z',
    end_date_planned: '2026-06-30T00:00:00.000Z',
    end_date_actual: null,
    created_at: '2026-01-01T00:00:00.000Z',
    _count: { tasks: 0, members: 0 },
    tasks: [],
    expenses: [],
    ...overrides,
  };
}

function setupStore(roleCode = 'admin') {
  useTicketStore.setState({ currentUser: makePerson({ id: 'me', roleCode }) });
}

beforeEach(() => {
  pushMock.mockReset();
  mockedGetProjectHubs.mockReset();
  setupStore();
});

describe('ProjectsPage — chargement', () => {
  it('affiche un indicateur de chargement', () => {
    mockedGetProjectHubs.mockReturnValue(new Promise(() => {}));
    render(<ProjectsPage />);

    expect(screen.getByText('Chargement...')).toBeInTheDocument();
  });

  it("affiche le message de l'ApiError et permet de réessayer", async () => {
    const user = userEvent.setup();
    mockedGetProjectHubs.mockRejectedValueOnce(new ApiError('Accès refusé.', 403));
    render(<ProjectsPage />);

    expect(await screen.findByText('Accès refusé.')).toBeInTheDocument();

    mockedGetProjectHubs.mockResolvedValueOnce([apiProject()]);
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));

    expect(await screen.findByText('Résidence Les Terrasses')).toBeInTheDocument();
  });

  it("affiche un message d'erreur générique pour une erreur non-ApiError", async () => {
    mockedGetProjectHubs.mockRejectedValue(new Error('network down'));
    render(<ProjectsPage />);

    expect(await screen.findByText('Impossible de charger les chantiers.')).toBeInTheDocument();
  });

  it("affiche un état vide sans chantier", async () => {
    mockedGetProjectHubs.mockResolvedValue([]);
    render(<ProjectsPage />);

    expect(await screen.findByText('Aucun chantier pour le moment.')).toBeInTheDocument();
  });
});

describe('ProjectsPage — liste', () => {
  it('affiche les chantiers chargés', async () => {
    mockedGetProjectHubs.mockResolvedValue([apiProject(), apiProject({ id: 'project-2', name: 'Tour Nord' })]);
    render(<ProjectsPage />);

    expect(await screen.findByText('Résidence Les Terrasses')).toBeInTheDocument();
    expect(screen.getByText('Tour Nord')).toBeInTheDocument();
  });
});

describe('ProjectsPage — création (RBAC)', () => {
  it('affiche le bouton "Nouveau chantier" pour un admin', async () => {
    setupStore('admin');
    mockedGetProjectHubs.mockResolvedValue([]);
    render(<ProjectsPage />);

    await screen.findByText('Aucun chantier pour le moment.');
    expect(screen.getByRole('button', { name: /Nouveau chantier/ })).toBeInTheDocument();
  });

  it('masque le bouton "Nouveau chantier" pour un rôle sans droit de gestion', async () => {
    setupStore('chef_chantier');
    mockedGetProjectHubs.mockResolvedValue([]);
    render(<ProjectsPage />);

    await screen.findByText('Aucun chantier pour le moment.');
    expect(screen.queryByRole('button', { name: /Nouveau chantier/ })).not.toBeInTheDocument();
  });

  it('ouvre et ferme le panneau de création', async () => {
    const user = userEvent.setup();
    mockedGetProjectHubs.mockResolvedValue([]);
    render(<ProjectsPage />);

    await screen.findByText('Aucun chantier pour le moment.');
    await user.click(screen.getByRole('button', { name: /Nouveau chantier/ }));

    expect(screen.getByText('Formulaire de création')).toBeInTheDocument();

    await user.click(screen.getByText('Fermer le formulaire'));
    expect(screen.queryByText('Formulaire de création')).not.toBeInTheDocument();
  });
});
