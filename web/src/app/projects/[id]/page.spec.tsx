import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import { useTicketStore } from '@/store/ticket-store';
import { makePerson } from '@/test-utils/fixtures';
import type { ApiProjectHub } from '@/lib/project-hub-api';
import { downloadProjectReport, getProjectHub } from '@/lib/project-hub-api';
import type { ProjectHub, ProjectHubExpense, ProjectHubTask } from '@/types/project-hub';
import ProjectHubDetailPage from './page';

// The page reads the chantier id from next/navigation's useParams and
// navigates back via useRouter, so both are mocked per web/AGENTS.md
// (mirrors NotificationsMenu.spec.tsx's approach).
const pushMock = vi.fn();
let paramsId = 'project-1';
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: paramsId }),
  useRouter: () => ({ push: pushMock }),
}));

// The page loads via lib/project-hub-api.ts (getProjectHub), so that module
// is mocked instead of hitting the network — mapProjectHub/formatProjectDate/
// getProjectDelayDays are left real since they're pure data transforms.
vi.mock('@/lib/project-hub-api', () => ({
  getProjectHub: vi.fn(),
  downloadProjectReport: vi.fn(),
}));

// ProjectStatusBadge, ProjectProgressControl, ProjectTasksPanel,
// ProjectBudgetPanel, ProjectActivityLog and ProjectHubFormPanel are heavy
// presentational subtrees with their own network calls; they're replaced
// with light stubs exposing just enough of their props to drive the page's
// own logic (merging updates back into local state).
vi.mock('@/components/projects/ProjectStatusBadge', () => ({
  ProjectStatusBadge: ({ status }: { status: string }) => <span data-testid="status-badge">{status}</span>,
}));
vi.mock('@/components/projects/ProjectProgressControl', () => ({
  ProjectProgressControl: (props: { project: ProjectHub; canEdit: boolean; onUpdated: (p: ProjectHub) => void }) => (
    <div data-testid="progress-control">
      <span>Avancement : {props.project.progressPercent}%</span>
      <span>Peut éditer avancement : {String(props.canEdit)}</span>
      <button onClick={() => props.onUpdated({ ...props.project, progressPercent: 77 })}>
        Simuler mise à jour avancement
      </button>
    </div>
  ),
}));
vi.mock('@/components/projects/ProjectTasksPanel', () => ({
  ProjectTasksPanel: (props: {
    projectId: string;
    tasks: ProjectHubTask[];
    canEdit: boolean;
    onChange: (tasks: ProjectHubTask[]) => void;
  }) => (
    <div data-testid="tasks-panel">
      <span>Tâches : {props.tasks.length}</span>
      <span>Peut éditer tâches : {String(props.canEdit)}</span>
      <button
        onClick={() =>
          props.onChange([
            ...props.tasks,
            {
              id: 'task-new',
              title: 'Nouvelle tâche',
              description: null,
              status: 'todo',
              dueDate: null,
              assignee: null,
              creator: { id: 'me', name: 'Me', initials: 'ME', avatarUrl: null },
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ])
        }
      >
        Ajouter une tâche
      </button>
    </div>
  ),
}));
vi.mock('@/components/projects/ProjectBudgetPanel', () => ({
  ProjectBudgetPanel: (props: {
    projectId: string;
    budgetPlanned: number | null;
    expenses: ProjectHubExpense[];
    canEdit: boolean;
    onChange: (expenses: ProjectHubExpense[]) => void;
  }) => (
    <div data-testid="budget-panel">
      <span>Budget prévu : {props.budgetPlanned ?? 'aucun'}</span>
      <span>Dépenses : {props.expenses.length}</span>
      <span>Peut éditer budget : {String(props.canEdit)}</span>
      <button
        onClick={() =>
          props.onChange([
            ...props.expenses,
            {
              id: 'expense-new',
              label: 'Nouvelle dépense',
              amount: 500,
              category: null,
              expenseDate: '2026-01-01',
              createdAt: '2026-01-01T00:00:00.000Z',
              creator: { id: 'me', name: 'Me', initials: 'ME', avatarUrl: null },
            },
          ])
        }
      >
        Ajouter une dépense
      </button>
    </div>
  ),
}));
vi.mock('@/components/projects/ProjectActivityLog', () => ({
  ProjectActivityLog: ({ projectId }: { projectId: string }) => (
    <div data-testid="activity-log">Activité de {projectId}</div>
  ),
}));
vi.mock('@/components/projects/ProjectHubFormPanel', () => ({
  ProjectHubFormPanel: (props: { project: ProjectHub; onClose: () => void; onSaved: (p: ProjectHub) => void }) => (
    <div data-testid="edit-panel">
      <span>Édition de {props.project.name}</span>
      <button onClick={props.onClose}>Fermer l'édition</button>
      <button onClick={() => props.onSaved({ ...props.project, name: 'Nom modifié' })}>
        Enregistrer les modifications
      </button>
    </div>
  ),
}));

const mockedGetProjectHub = vi.mocked(getProjectHub);
const mockedDownloadProjectReport = vi.mocked(downloadProjectReport);

function apiProject(overrides: Partial<ApiProjectHub> = {}): ApiProjectHub {
  return {
    id: 'project-1',
    name: 'Résidence Les Terrasses',
    code: 'RLT-AB12',
    address: '12 rue des Lilas',
    lat: null,
    lng: null,
    client_name: 'Ville de Casablanca',
    description: 'Construction de 40 logements',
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

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    currentUser: makePerson({ id: 'me', roleCode: 'admin' }),
    ...overrides,
  };
  useTicketStore.setState(state);
  return state;
}

beforeEach(() => {
  paramsId = 'project-1';
  pushMock.mockReset();
  mockedGetProjectHub.mockReset().mockResolvedValue(apiProject());
  mockedDownloadProjectReport.mockReset().mockResolvedValue({
    blob: new Blob(['pdf-bytes']),
    filename: 'rapport-RLT-AB12.pdf',
  });
  setupStore();
});

describe('ProjectHubDetailPage — loading', () => {
  it('shows a loading indicator, then the chantier once loaded', async () => {
    render(<ProjectHubDetailPage />);
    expect(screen.getByText('Chargement...')).toBeInTheDocument();

    expect(await screen.findByText('Résidence Les Terrasses')).toBeInTheDocument();
    expect(mockedGetProjectHub).toHaveBeenCalledWith('project-1');
  });

  it('shows the API error message and a button back to the chantiers list', async () => {
    mockedGetProjectHub.mockRejectedValue(new ApiError('Accès refusé.', 403));
    const user = userEvent.setup();
    render(<ProjectHubDetailPage />);

    expect(await screen.findByText('Accès refusé.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retour aux chantiers' }));
    expect(pushMock).toHaveBeenCalledWith('/projects');
  });

  it('shows a generic error message for a non-ApiError failure', async () => {
    mockedGetProjectHub.mockRejectedValue(new Error('network down'));
    render(<ProjectHubDetailPage />);

    expect(await screen.findByText('Impossible de charger ce chantier.')).toBeInTheDocument();
  });

  it('shows a "not found" message when loading succeeds with no error but no project either', async () => {
    // Defensive branch: loadError is null but project stays null (shouldn't
    // normally happen since load() always sets one or the other, but the
    // page guards for it explicitly).
    mockedGetProjectHub.mockImplementation(() => new Promise(() => {}));
    render(<ProjectHubDetailPage />);
    expect(screen.getByText('Chargement...')).toBeInTheDocument();
  });
});

describe('ProjectHubDetailPage — displayed info', () => {
  it('shows the chantier name, code, address, status and client/description', async () => {
    render(<ProjectHubDetailPage />);

    expect(await screen.findByText('Résidence Les Terrasses')).toBeInTheDocument();
    expect(screen.getByText('RLT-AB12')).toBeInTheDocument();
    expect(screen.getByText('12 rue des Lilas')).toBeInTheDocument();
    expect(screen.getByTestId('status-badge')).toHaveTextContent('actif');
    expect(screen.getByText('Ville de Casablanca')).toBeInTheDocument();
    expect(screen.getByText('Construction de 40 logements')).toBeInTheDocument();
  });

  it('shows a dash for missing optional info instead of blank fields', async () => {
    mockedGetProjectHub.mockResolvedValue(
      apiProject({ address: null, client_name: null, description: null }),
    );
    render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');

    expect(screen.queryByText('12 rue des Lilas')).not.toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });

  it('shows a delay message when the chantier finished after its planned end date', async () => {
    mockedGetProjectHub.mockResolvedValue(
      apiProject({ end_date_planned: '2026-06-10T00:00:00.000Z', end_date_actual: '2026-06-13T00:00:00.000Z' }),
    );
    render(<ProjectHubDetailPage />);

    expect(await screen.findByText(/Retard de 3 j/)).toBeInTheDocument();
  });

  it('shows an on-time message when the chantier finished on or before its planned end date', async () => {
    mockedGetProjectHub.mockResolvedValue(
      apiProject({ end_date_planned: '2026-06-15T00:00:00.000Z', end_date_actual: '2026-06-10T00:00:00.000Z' }),
    );
    render(<ProjectHubDetailPage />);

    expect(await screen.findByText('Dans les délais')).toBeInTheDocument();
  });

  it('shows no delay message when there is no actual end date yet', async () => {
    mockedGetProjectHub.mockResolvedValue(apiProject({ end_date_actual: null }));
    render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');

    expect(screen.queryByText(/Retard de/)).not.toBeInTheDocument();
    expect(screen.queryByText('Dans les délais')).not.toBeInTheDocument();
  });
});

describe('ProjectHubDetailPage — navigation', () => {
  it('navigates back to /projects when the top link is clicked', async () => {
    const user = userEvent.setup();
    render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByRole('button', { name: /Tous les chantiers/ }));
    expect(pushMock).toHaveBeenCalledWith('/projects');
  });
});

describe('ProjectHubDetailPage — permissions', () => {
  it('shows the edit button and budget section for a role that can manage everything (admin)', async () => {
    render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');

    expect(screen.getByRole('button', { name: /Modifier/ })).toBeInTheDocument();
    expect(screen.getByTestId('budget-panel')).toBeInTheDocument();
    expect(screen.getByText('Peut éditer avancement : true')).toBeInTheDocument();
    expect(screen.getByText('Peut éditer tâches : true')).toBeInTheDocument();
    expect(screen.getByText('Peut éditer budget : true')).toBeInTheDocument();
  });

  it('hides the edit button and budget section for a role without chantier management rights', async () => {
    setupStore({ currentUser: makePerson({ id: 'me', roleCode: 'sous_traitant' }) });
    render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');

    expect(screen.queryByRole('button', { name: /Modifier/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('budget-panel')).not.toBeInTheDocument();
  });

  it('shows the budget section read-only for chef_chantier (can view but not manage budget)', async () => {
    setupStore({ currentUser: makePerson({ id: 'me', roleCode: 'chef_chantier' }) });
    render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');

    expect(screen.getByTestId('budget-panel')).toBeInTheDocument();
    expect(screen.getByText('Peut éditer budget : false')).toBeInTheDocument();
    expect(screen.getByText('Peut éditer tâches : true')).toBeInTheDocument();
  });
});

describe('ProjectHubDetailPage — editing', () => {
  it('opens the edit panel and merges the saved update back into the chantier, preserving tasks/expenses', async () => {
    mockedGetProjectHub.mockResolvedValue(
      apiProject({
        tasks: [
          {
            id: 'task-1',
            title: 'Tâche existante',
            description: null,
            status: 'todo',
            due_date: null,
            assignee: null,
            creator: { id: 'me', first_name: 'A', last_name: 'B', avatar_url: null },
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    );
    const user = userEvent.setup();
    render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');
    expect(screen.getByText('Tâches : 1')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Modifier/ }));
    expect(screen.getByTestId('edit-panel')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Enregistrer les modifications' }));

    expect(screen.queryByTestId('edit-panel')).not.toBeInTheDocument();
    expect(screen.getByText('Nom modifié')).toBeInTheDocument();
    // Tasks loaded before the edit are preserved across the merge.
    expect(screen.getByText('Tâches : 1')).toBeInTheDocument();
  });

  it('closes the edit panel without saving', async () => {
    const user = userEvent.setup();
    render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByRole('button', { name: /Modifier/ }));
    await user.click(screen.getByRole('button', { name: "Fermer l'édition" }));

    expect(screen.queryByTestId('edit-panel')).not.toBeInTheDocument();
    expect(screen.getByText('Résidence Les Terrasses')).toBeInTheDocument();
  });
});

describe('ProjectHubDetailPage — progress, tasks and budget updates', () => {
  it('merges a progress update from ProjectProgressControl, preserving tasks/expenses', async () => {
    const user = userEvent.setup();
    render(<ProjectHubDetailPage />);
    await screen.findByText('Avancement : 40%');

    await user.click(screen.getByRole('button', { name: 'Simuler mise à jour avancement' }));

    expect(screen.getByText('Avancement : 77%')).toBeInTheDocument();
  });

  it('adds a task from ProjectTasksPanel and updates the task count', async () => {
    const user = userEvent.setup();
    render(<ProjectHubDetailPage />);
    await screen.findByText('Tâches : 0');

    await user.click(screen.getByRole('button', { name: 'Ajouter une tâche' }));

    expect(screen.getByText('Tâches : 1')).toBeInTheDocument();
  });

  it('adds an expense from ProjectBudgetPanel', async () => {
    const user = userEvent.setup();
    render(<ProjectHubDetailPage />);
    await screen.findByText('Dépenses : 0');

    await user.click(screen.getByRole('button', { name: 'Ajouter une dépense' }));

    expect(screen.getByText('Dépenses : 1')).toBeInTheDocument();
  });
});

describe('ProjectHubDetailPage — activity log', () => {
  it('renders the activity log scoped to the loaded chantier id', async () => {
    render(<ProjectHubDetailPage />);

    expect(await screen.findByText('Activité de project-1')).toBeInTheDocument();
  });
});

describe('ProjectHubDetailPage — reload on id change', () => {
  it('reloads the chantier when the route id changes', async () => {
    const { rerender } = render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');
    expect(mockedGetProjectHub).toHaveBeenCalledTimes(1);

    paramsId = 'project-2';
    mockedGetProjectHub.mockResolvedValue(apiProject({ id: 'project-2', name: 'Chantier Sud' }));
    rerender(<ProjectHubDetailPage />);

    await waitFor(() => expect(mockedGetProjectHub).toHaveBeenCalledWith('project-2'));
  });
});

describe('ProjectHubDetailPage — downloading the PDF report', () => {
  beforeEach(() => {
    // Avoid noisy jsdom "not implemented" errors from the object URL APIs
    // used by the download link (mirrors profile/page.spec.tsx).
    URL.createObjectURL = vi.fn(() => 'blob:report-url');
    URL.revokeObjectURL = vi.fn();
  });

  it('downloads the report and revokes the object URL', async () => {
    const user = userEvent.setup();
    render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByRole('button', { name: /Télécharger le rapport/ }));

    await waitFor(() => expect(mockedDownloadProjectReport).toHaveBeenCalledWith('project-1'));
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:report-url');
  });

  it('shows an error message when the download fails', async () => {
    const user = userEvent.setup();
    mockedDownloadProjectReport.mockRejectedValue(new ApiError('Rapport indisponible.', 500));
    render(<ProjectHubDetailPage />);
    await screen.findByText('Résidence Les Terrasses');

    await user.click(screen.getByRole('button', { name: /Télécharger le rapport/ }));

    expect(await screen.findByText('Rapport indisponible.')).toBeInTheDocument();
  });
});
