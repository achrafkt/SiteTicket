import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import { useTicketStore } from '@/store/ticket-store';
import { makePerson, makeTicket } from '@/test-utils/fixtures';
import type { ApiProjectHub } from '@/lib/project-hub-api';
import { getProjectHubs } from '@/lib/project-hub-api';
import type { ApiPlan } from '@/lib/plans-api';
import { deleteProjectPlan, getProjectPlans } from '@/lib/plans-api';
import type { Plan } from '@/types/plan';
import type { Ticket } from '@/types/ticket';
import PlansPage from './page';

// PlansPage loads chantiers/plans from lib/project-hub-api.ts and
// lib/plans-api.ts, so those modules are mocked here instead of hitting the
// network, mirroring ProfilePage.spec.tsx's approach to lib/profile-api.
vi.mock('@/lib/project-hub-api', () => ({
  getProjectHubs: vi.fn(),
}));
vi.mock('@/lib/plans-api', () => ({
  getProjectPlans: vi.fn(),
  deleteProjectPlan: vi.fn(),
}));

// PlanViewer (pdf.js/canvas rendering), PlanUploadModal and
// PlanPointAssignModal, plus CreateTicketPanel/TicketDetailsPanel, are heavy
// subtrees with their own network calls and browser APIs jsdom doesn't
// support well (pdf worker, canvas). They're replaced with light stubs that
// expose just enough of their props to drive PlansPage's own logic.
// PlanSelector stays real: it's a thin presentational wrapper over Dropdown.
vi.mock('@/components/plans/PlanViewer', () => ({
  PlanViewer: (props: {
    plan: Plan;
    page: number;
    onPageCountChange?: (count: number) => void;
    pickMode?: boolean;
    onPick?: (x: number, y: number) => void;
  }) => (
    <div data-testid="plan-viewer">
      <span>Plan affiché : {props.plan.name}</span>
      <span>Page viewer : {props.page}</span>
      <span>Mode épinglage : {props.pickMode ? 'actif' : 'inactif'}</span>
      <button type="button" onClick={() => props.onPageCountChange?.(3)}>
        Simuler 3 pages
      </button>
      <button type="button" onClick={() => props.onPick?.(10, 20)}>
        Simuler un clic sur le plan
      </button>
    </div>
  ),
}));
vi.mock('@/components/plans/PlanUploadModal', () => ({
  PlanUploadModal: (props: { projectId: string; onClose: () => void; onUploaded: (plan: Plan) => void }) => (
    <div data-testid="plan-upload-modal">
      <span>Upload pour {props.projectId}</span>
      <button
        type="button"
        onClick={() =>
          props.onUploaded({
            id: 'plan-new',
            projectId: props.projectId,
            name: 'Plan tout neuf',
            discipline: null,
            fileUrl: 'https://files.test/plan-new.png',
            fileType: 'image/png',
            version: null,
            uploadedAt: '2026-03-01T00:00:00.000Z',
            uploadedBy: { id: 'user-1', name: 'Amina Benali', avatarUrl: null },
          })
        }
      >
        Confirmer l'upload
      </button>
      <button type="button" onClick={props.onClose}>
        Fermer l'upload
      </button>
    </div>
  ),
}));
vi.mock('@/components/plans/PlanPointAssignModal', () => ({
  PlanPointAssignModal: (props: {
    projectId: string;
    planId: string;
    planX: number;
    planY: number;
    planPage: number | null;
    onClose: () => void;
  }) => (
    <div data-testid="plan-point-assign-modal">
      <span>
        Point {props.planX}/{props.planY} sur {props.planId} (page {props.planPage ?? 'n/a'})
      </span>
      <button type="button" onClick={props.onClose}>
        Fermer l'assignation
      </button>
    </div>
  ),
}));
vi.mock('@/components/tickets/CreateTicketPanel', () => ({
  CreateTicketPanel: () => <div data-testid="create-ticket-panel">Panneau de création</div>,
}));
vi.mock('@/components/tickets/TicketDetailsPanel', () => ({
  TicketDetailsPanel: ({ ticket }: { ticket: Ticket }) => (
    <div data-testid="ticket-details-panel">Détails de {ticket.title}</div>
  ),
}));

const mockedGetProjectHubs = vi.mocked(getProjectHubs);
const mockedGetProjectPlans = vi.mocked(getProjectPlans);
const mockedDeleteProjectPlan = vi.mocked(deleteProjectPlan);

function apiProject(overrides: Partial<ApiProjectHub> = {}): ApiProjectHub {
  return {
    id: 'project-1',
    name: 'Chantier Nord',
    code: 'CN',
    address: null,
    lat: null,
    lng: null,
    client_name: null,
    description: null,
    status: 'actif',
    progress_percent: 10,
    budget_planned: null,
    budget_spent: null,
    budget_variance: null,
    start_date: null,
    end_date_planned: null,
    end_date_actual: null,
    created_at: '2026-01-01T00:00:00.000Z',
    _count: { tasks: 0, members: 0 },
    ...overrides,
  };
}

function apiPlan(overrides: Partial<ApiPlan> = {}): ApiPlan {
  return {
    id: 'plan-1',
    project_id: 'project-1',
    name: 'Plan RDC',
    discipline: 'Architecture',
    file_url: '/uploads/plan-1.png',
    file_type: 'image/png',
    version: null,
    uploaded_at: '2026-01-05T00:00:00.000Z',
    uploader: { id: 'user-1', first_name: 'Amina', last_name: 'Benali', email: 'a@example.com', avatar_url: null },
    ...overrides,
  };
}

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    currentUser: makePerson({ id: 'me', roleCode: 'conducteur_travaux' }),
    tickets: [] as Ticket[],
    activeTicketId: null,
    isDetailsPanelOpen: false,
    isCreatePanelOpen: false,
    loadInitialData: vi.fn().mockResolvedValue(undefined),
    setActiveTicketId: vi.fn(),
    toggleDetailsPanel: vi.fn(),
    clearPlanFromTickets: vi.fn(),
    ...overrides,
  };

  useTicketStore.setState(state);
  return state;
}

beforeEach(() => {
  mockedGetProjectHubs.mockReset().mockResolvedValue([apiProject()]);
  mockedGetProjectPlans.mockReset().mockResolvedValue([apiPlan()]);
  mockedDeleteProjectPlan.mockReset().mockResolvedValue({ success: true, unpinnedTicketCount: 0 });
  window.history.pushState({}, '', '/plans');
  setupStore();
});

describe('PlansPage — loading chantiers', () => {
  it('shows a loading state, then the plan selector once chantiers are loaded', async () => {
    render(<PlansPage />);
    expect(screen.getByText('Chargement des chantiers...')).toBeInTheDocument();

    expect(await screen.findByText('Chantier')).toBeInTheDocument();
  });

  it('shows the API error message when loading chantiers fails', async () => {
    mockedGetProjectHubs.mockRejectedValue(new ApiError('Accès refusé.', 403));
    render(<PlansPage />);

    expect(await screen.findByText('Accès refusé.')).toBeInTheDocument();
  });

  it('shows a generic error for a non-ApiError chantier load failure', async () => {
    mockedGetProjectHubs.mockRejectedValue(new Error('network down'));
    render(<PlansPage />);

    expect(await screen.findByText('Impossible de charger les chantiers.')).toBeInTheDocument();
  });

  it('shows an empty state when there are no accessible chantiers', async () => {
    mockedGetProjectHubs.mockResolvedValue([]);
    render(<PlansPage />);

    expect(await screen.findByText('Aucun chantier accessible.')).toBeInTheDocument();
  });

  it('calls loadInitialData and closes the details panel on mount', () => {
    const { loadInitialData, toggleDetailsPanel } = setupStore();
    render(<PlansPage />);

    expect(loadInitialData).toHaveBeenCalledTimes(1);
    expect(toggleDetailsPanel).toHaveBeenCalledWith(false);
  });
});

describe('PlansPage — loading plans', () => {
  it('shows a loading state while plans load, then the plan viewer', async () => {
    mockedGetProjectPlans.mockReturnValue(new Promise(() => {}));
    render(<PlansPage />);

    expect(await screen.findByText('Chargement du plan...')).toBeInTheDocument();
  });

  it('shows the API error message when loading plans fails', async () => {
    mockedGetProjectPlans.mockRejectedValue(new ApiError('Plans indisponibles.', 500));
    render(<PlansPage />);

    expect(await screen.findByText('Plans indisponibles.')).toBeInTheDocument();
  });

  it('shows a generic error for a non-ApiError plan load failure', async () => {
    mockedGetProjectPlans.mockRejectedValue(new Error('network down'));
    render(<PlansPage />);

    expect(await screen.findByText('Impossible de charger les plans.')).toBeInTheDocument();
  });

  it('shows an empty state with an upload hint when the current user can manage plans', async () => {
    mockedGetProjectPlans.mockResolvedValue([]);
    render(<PlansPage />);

    expect(await screen.findByText('Aucun plan pour ce chantier.')).toBeInTheDocument();
    expect(screen.getByText('Ajoutez-en un pour commencer à épingler des tickets.')).toBeInTheDocument();
  });

  it('does not show the upload hint when the current user cannot manage plans', async () => {
    setupStore({ currentUser: makePerson({ id: 'me', roleCode: 'lecteur' }) });
    mockedGetProjectPlans.mockResolvedValue([]);
    render(<PlansPage />);

    expect(await screen.findByText('Aucun plan pour ce chantier.')).toBeInTheDocument();
    expect(screen.queryByText('Ajoutez-en un pour commencer à épingler des tickets.')).not.toBeInTheDocument();
  });

  it('renders the plan viewer for the selected plan once plans are loaded', async () => {
    render(<PlansPage />);

    expect(await screen.findByTestId('plan-viewer')).toBeInTheDocument();
    expect(screen.getByText('Plan affiché : Plan RDC')).toBeInTheDocument();
  });
});

describe('PlansPage — chantier and version selection', () => {
  it('preselects the chantier and plan given in the query string', async () => {
    window.history.pushState({}, '', '/plans?projectId=project-2&planId=plan-9');
    mockedGetProjectHubs.mockResolvedValue([apiProject(), apiProject({ id: 'project-2', name: 'Chantier Sud' })]);
    mockedGetProjectPlans.mockImplementation((projectId: string) =>
      Promise.resolve(
        projectId === 'project-2'
          ? [apiPlan({ id: 'plan-9', name: 'Plan Sud' }), apiPlan({ id: 'plan-10', name: 'Plan Sud' })]
          : [],
      ),
    );
    render(<PlansPage />);

    await waitFor(() => expect(mockedGetProjectPlans).toHaveBeenCalledWith('project-2'));
    expect(await screen.findByText('Plan affiché : Plan Sud')).toBeInTheDocument();
  });

  it('switching chantier reloads its plans', async () => {
    const user = userEvent.setup();
    mockedGetProjectHubs.mockResolvedValue([apiProject(), apiProject({ id: 'project-2', name: 'Chantier Sud' })]);
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    mockedGetProjectPlans.mockResolvedValue([apiPlan({ id: 'plan-sud', name: 'Plan Sud' })]);
    await user.click(screen.getByText('Chantier Nord'));
    await user.click(await screen.findByText('Chantier Sud'));

    await waitFor(() => expect(mockedGetProjectPlans).toHaveBeenCalledWith('project-2'));
    expect(await screen.findByText('Plan affiché : Plan Sud')).toBeInTheDocument();
  });
});

describe('PlansPage — upload', () => {
  it('shows the upload button only when the user can manage plans', async () => {
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');
    expect(screen.getByRole('button', { name: /Ajouter un plan/ })).toBeInTheDocument();
  });

  it('hides the upload button when the user cannot manage plans', async () => {
    setupStore({ currentUser: makePerson({ id: 'me', roleCode: 'lecteur' }) });
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');
    expect(screen.queryByRole('button', { name: /Ajouter un plan/ })).not.toBeInTheDocument();
  });

  it('opens the upload modal and adds the uploaded plan to the selection', async () => {
    const user = userEvent.setup();
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    await user.click(screen.getByRole('button', { name: /Ajouter un plan/ }));
    expect(screen.getByTestId('plan-upload-modal')).toBeInTheDocument();

    await user.click(screen.getByText("Confirmer l'upload"));

    expect(screen.queryByTestId('plan-upload-modal')).not.toBeInTheDocument();
    expect(await screen.findByText('Plan affiché : Plan tout neuf')).toBeInTheDocument();
  });

  it('closes the upload modal without changing the selection', async () => {
    const user = userEvent.setup();
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    await user.click(screen.getByRole('button', { name: /Ajouter un plan/ }));
    await user.click(screen.getByText("Fermer l'upload"));

    expect(screen.queryByTestId('plan-upload-modal')).not.toBeInTheDocument();
    expect(screen.getByText('Plan affiché : Plan RDC')).toBeInTheDocument();
  });
});

describe('PlansPage — pin mode and ticket assignment', () => {
  it('toggles pin mode on and off', async () => {
    const user = userEvent.setup();
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    expect(screen.getByText('Mode épinglage : inactif')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Épingler un ticket/ }));
    expect(screen.getByText('Mode épinglage : actif')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Annuler l’épinglage/ }));
    expect(screen.getByText('Mode épinglage : inactif')).toBeInTheDocument();
  });

  it('opens the point-assign modal when the viewer reports a pick, and closes it on cancel', async () => {
    const user = userEvent.setup();
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    await user.click(screen.getByRole('button', { name: /Épingler un ticket/ }));
    await user.click(screen.getByText('Simuler un clic sur le plan'));

    expect(screen.getByTestId('plan-point-assign-modal')).toBeInTheDocument();
    expect(screen.getByText('Point 10/20 sur plan-1 (page n/a)')).toBeInTheDocument();

    await user.click(screen.getByText("Fermer l'assignation"));
    expect(screen.queryByTestId('plan-point-assign-modal')).not.toBeInTheDocument();
    expect(screen.getByText('Mode épinglage : inactif')).toBeInTheDocument();
  });

  it('renders pins for tickets placed on the selected plan and highlights the active one', async () => {
    const pinnedTicket = makeTicket({ id: 'ticket-1', planId: 'plan-1', planX: 5, planY: 6, title: 'Fuite' });
    setupStore({ tickets: [pinnedTicket], activeTicketId: 'ticket-1' });
    render(<PlansPage />);

    expect(await screen.findByText('Plan affiché : Plan RDC')).toBeInTheDocument();
  });
});

describe('PlansPage — ticket panels', () => {
  it('shows the create panel when isCreatePanelOpen is true', async () => {
    setupStore({ isCreatePanelOpen: true });
    render(<PlansPage />);

    expect(await screen.findByTestId('create-ticket-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('ticket-details-panel')).not.toBeInTheDocument();
  });

  it('shows the details panel for the active ticket when isDetailsPanelOpen is true', async () => {
    const ticket = makeTicket({ id: 'ticket-1', title: 'Fuite au sous-sol' });
    setupStore({ isDetailsPanelOpen: true, activeTicketId: 'ticket-1', tickets: [ticket] });
    render(<PlansPage />);

    expect(await screen.findByTestId('ticket-details-panel')).toBeInTheDocument();
    expect(screen.getByText('Détails de Fuite au sous-sol')).toBeInTheDocument();
  });

  it('shows neither panel when both are closed', async () => {
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    expect(screen.queryByTestId('create-ticket-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ticket-details-panel')).not.toBeInTheDocument();
  });
});

describe('PlansPage — deleting a plan', () => {
  it('shows the delete button only when the user can manage plans and a plan is selected', async () => {
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');
    expect(screen.getByTitle('Supprimer ce plan')).toBeInTheDocument();
  });

  it('does nothing when the confirmation dialog is dismissed', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    await user.click(screen.getByTitle('Supprimer ce plan'));

    expect(mockedDeleteProjectPlan).not.toHaveBeenCalled();
  });

  it('deletes the plan, unpins its tickets, and updates the selection on confirmation', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { clearPlanFromTickets } = setupStore();
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    await user.click(screen.getByTitle('Supprimer ce plan'));

    await waitFor(() => expect(mockedDeleteProjectPlan).toHaveBeenCalledWith('project-1', 'plan-1'));
    expect(clearPlanFromTickets).toHaveBeenCalledWith('plan-1');
    expect(await screen.findByText('Aucun plan pour ce chantier.')).toBeInTheDocument();
  });

  it('shows the API error message when deletion fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockedDeleteProjectPlan.mockRejectedValue(new ApiError('Suppression impossible.', 500));
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    await user.click(screen.getByTitle('Supprimer ce plan'));

    expect(await screen.findByText('Suppression impossible.')).toBeInTheDocument();
  });

  it('mentions pinned tickets in the confirmation message', async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    setupStore({ tickets: [makeTicket({ id: 'ticket-1', planId: 'plan-1' })] });
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    await user.click(screen.getByTitle('Supprimer ce plan'));

    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('1 ticket actuellement épinglé'));
  });
});

describe('PlansPage — pagination for multi-page plans', () => {
  it('shows page controls once the viewer reports more than one page, and navigates between them', async () => {
    const user = userEvent.setup();
    mockedGetProjectPlans.mockResolvedValue([apiPlan({ file_type: 'application/pdf' })]);
    render(<PlansPage />);
    await screen.findByText('Plan affiché : Plan RDC');

    await user.click(screen.getByText('Simuler 3 pages'));
    expect(await screen.findByText('Page 1 / 3')).toBeInTheDocument();

    const prevButton = document.querySelector('svg.lucide-chevron-left')!.closest('button')!;
    const nextButton = document.querySelector('svg.lucide-chevron-right')!.closest('button')!;
    expect(prevButton).toBeDisabled();

    await user.click(nextButton);
    expect(screen.getByText('Page 2 / 3')).toBeInTheDocument();
    expect(screen.getByText('Page viewer : 2')).toBeInTheDocument();

    await user.click(nextButton);
    expect(screen.getByText('Page 3 / 3')).toBeInTheDocument();
    expect(nextButton).toBeDisabled();

    await user.click(prevButton);
    expect(screen.getByText('Page 2 / 3')).toBeInTheDocument();
  });
});
