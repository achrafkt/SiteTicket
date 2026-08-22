import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import type { ApiAdminProject } from '@/lib/admin-api';
import { getAdminProjects, updateAdminProject } from '@/lib/admin-api';
import ProjectsSettingsPage from './page';

// ProjectsSettingsPage talks to lib/admin-api.ts directly (getAdminProjects,
// updateAdminProject), so that module is mocked here instead of hitting the
// network, mirroring UsersSettingsPage.spec.tsx's approach to the same
// module. The status label/icon constants (PROJECT_STATUS_*) are kept real
// via importOriginal since the page's status Dropdown renders straight from
// them and they're plain data, not network calls.
vi.mock('@/lib/admin-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin-api')>();
  return {
    ...actual,
    getAdminProjects: vi.fn(),
    updateAdminProject: vi.fn(),
  };
});

// CreateProjectPanel and ProjectMembersPanel are heavy presentational
// subtrees with their own network calls; they're replaced with light stubs
// exposing just enough of their props to drive the page's own logic.
vi.mock('@/components/settings/CreateProjectPanel', () => ({
  CreateProjectPanel: (props: { onClose: () => void; onCreated: (project: ApiAdminProject) => void }) => (
    <div data-testid="create-project-panel">
      <button onClick={props.onClose}>Fermer la création</button>
      <button
        onClick={() =>
          props.onCreated({
            id: 'project-new',
            name: 'Chantier tout neuf',
            code: 'CTN',
            address: null,
            client_name: null,
            status: 'preparation',
            start_date: null,
            end_date_planned: null,
            end_date_actual: null,
            created_at: '2026-01-01T00:00:00.000Z',
            _count: { members: 0 },
          })
        }
      >
        Confirmer la création
      </button>
    </div>
  ),
}));
vi.mock('@/components/settings/ProjectMembersPanel', () => ({
  ProjectMembersPanel: (props: {
    projectId: string;
    projectName: string;
    onClose: () => void;
    onMemberCountChange: (count: number) => void;
  }) => (
    <div data-testid="members-panel">
      <span>
        Membres de {props.projectName} ({props.projectId})
      </span>
      <button onClick={() => props.onMemberCountChange(5)}>Simuler ajout de membre</button>
      <button onClick={props.onClose}>Fermer les membres</button>
    </div>
  ),
}));

const mockedGetProjects = vi.mocked(getAdminProjects);
const mockedUpdateProject = vi.mocked(updateAdminProject);

function apiProject(overrides: Partial<ApiAdminProject> = {}): ApiAdminProject {
  return {
    id: 'project-1',
    name: 'Résidence Les Terrasses',
    code: 'RLT-AB12',
    address: '12 rue des Lilas',
    client_name: 'Ville de Casablanca',
    status: 'actif',
    start_date: null,
    end_date_planned: null,
    end_date_actual: null,
    created_at: '2026-01-01T00:00:00.000Z',
    _count: { members: 3 },
    ...overrides,
  };
}

beforeEach(() => {
  mockedGetProjects.mockReset().mockResolvedValue([apiProject()]);
  mockedUpdateProject.mockReset().mockResolvedValue(apiProject());
});

describe('ProjectsSettingsPage — loading', () => {
  it('shows a loading indicator, then the loaded chantiers', async () => {
    render(<ProjectsSettingsPage />);
    expect(screen.getByText('Chargement...')).toBeInTheDocument();

    expect(await screen.findByText('Résidence Les Terrasses')).toBeInTheDocument();
  });

  it('shows the API error message with a retry button', async () => {
    const user = userEvent.setup();
    mockedGetProjects.mockRejectedValueOnce(new ApiError('Accès refusé.', 403));
    render(<ProjectsSettingsPage />);

    expect(await screen.findByText('Accès refusé.')).toBeInTheDocument();

    mockedGetProjects.mockResolvedValue([apiProject()]);
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));

    expect(await screen.findByText('Résidence Les Terrasses')).toBeInTheDocument();
  });

  it('shows a generic error message for a non-ApiError load failure', async () => {
    mockedGetProjects.mockRejectedValue(new Error('network down'));
    render(<ProjectsSettingsPage />);

    expect(await screen.findByText('Impossible de charger les chantiers.')).toBeInTheDocument();
  });
});

describe('ProjectsSettingsPage — chantier list', () => {
  it('lists loaded chantiers with their address and member count', async () => {
    render(<ProjectsSettingsPage />);

    expect(await screen.findByText('Résidence Les Terrasses')).toBeInTheDocument();
    expect(screen.getByText('12 rue des Lilas')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('shows a dash instead of a blank address when none is set', async () => {
    mockedGetProjects.mockResolvedValue([apiProject({ address: null })]);
    render(<ProjectsSettingsPage />);

    await screen.findByText('Résidence Les Terrasses');
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows an empty state when there are no chantiers', async () => {
    mockedGetProjects.mockResolvedValue([]);
    render(<ProjectsSettingsPage />);

    expect(await screen.findByText('Aucun chantier.')).toBeInTheDocument();
  });
});

describe('ProjectsSettingsPage — changing a chantier status', () => {
  it('applies the change optimistically and calls updateAdminProject', async () => {
    const user = userEvent.setup();
    render(<ProjectsSettingsPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByText('Actif'));
    await user.click(screen.getByText('Suspendu'));

    expect(screen.getByText('Suspendu')).toBeInTheDocument();
    await waitFor(() => expect(mockedUpdateProject).toHaveBeenCalledWith('project-1', { status: 'suspendu' }));
  });

  it('reverts the status and shows an error when the update fails', async () => {
    const user = userEvent.setup();
    mockedUpdateProject.mockRejectedValue(new ApiError('Statut invalide.', 422));
    render(<ProjectsSettingsPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByText('Actif'));
    await user.click(screen.getByText('Suspendu'));

    expect(await screen.findByText('Statut invalide.')).toBeInTheDocument();
    expect(screen.getByText('Actif')).toBeInTheDocument();
    expect(screen.queryByText('Suspendu')).not.toBeInTheDocument();
  });

  it('shows a generic error message for a non-ApiError update failure', async () => {
    const user = userEvent.setup();
    mockedUpdateProject.mockRejectedValue(new Error('network down'));
    render(<ProjectsSettingsPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByText('Actif'));
    await user.click(screen.getByText('Suspendu'));

    expect(await screen.findByText('Impossible de modifier le statut.')).toBeInTheDocument();
  });
});

describe('ProjectsSettingsPage — members panel', () => {
  it('opens the members panel for the clicked chantier', async () => {
    const user = userEvent.setup();
    render(<ProjectsSettingsPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByRole('button', { name: '3' }));

    expect(screen.getByText('Membres de Résidence Les Terrasses (project-1)')).toBeInTheDocument();
  });

  it('updates the member count badge when the panel reports a change', async () => {
    const user = userEvent.setup();
    render(<ProjectsSettingsPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByRole('button', { name: '3' }));
    await user.click(screen.getByText('Simuler ajout de membre'));

    expect(await screen.findByRole('button', { name: '5' })).toBeInTheDocument();
  });

  it('closes the members panel', async () => {
    const user = userEvent.setup();
    render(<ProjectsSettingsPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByRole('button', { name: '3' }));
    await user.click(screen.getByText('Fermer les membres'));

    expect(screen.queryByTestId('members-panel')).not.toBeInTheDocument();
  });

  it('does not change another chantier\'s member count', async () => {
    mockedGetProjects.mockResolvedValue([
      apiProject(),
      apiProject({ id: 'project-2', name: 'Chantier Sud', _count: { members: 1 } }),
    ]);
    const user = userEvent.setup();
    render(<ProjectsSettingsPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByRole('button', { name: '3' }));
    await user.click(screen.getByText('Simuler ajout de membre'));

    expect(await screen.findByRole('button', { name: '5' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1' })).toBeInTheDocument();
  });
});

describe('ProjectsSettingsPage — creating a chantier', () => {
  it('opens the create panel and closes it without creating anything', async () => {
    const user = userEvent.setup();
    render(<ProjectsSettingsPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByRole('button', { name: /Nouveau chantier/ }));
    expect(screen.getByTestId('create-project-panel')).toBeInTheDocument();

    await user.click(screen.getByText('Fermer la création'));
    expect(screen.queryByTestId('create-project-panel')).not.toBeInTheDocument();
  });

  it('adds a newly created chantier to the top of the list and closes the panel', async () => {
    const user = userEvent.setup();
    render(<ProjectsSettingsPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByRole('button', { name: /Nouveau chantier/ }));
    await user.click(screen.getByText('Confirmer la création'));

    expect(screen.queryByTestId('create-project-panel')).not.toBeInTheDocument();
    const rows = screen.getAllByRole('row');
    // Row 0 is the header; the newly created chantier should be first.
    expect(rows[1]).toHaveTextContent('Chantier tout neuf');
    expect(screen.getByText('Résidence Les Terrasses')).toBeInTheDocument();
  });
});
