import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTicketStore } from '@/store/ticket-store';
import { makePerson, makeTicket } from '@/test-utils/fixtures';
import type { Person, Project, Ticket, TicketStatus, TicketType } from '@/types/ticket';
import BoardsPage from './page';

// BoardsPage wires dnd-kit's DndContext/DragOverlay directly (not via a
// child component), so '@dnd-kit/core' is mocked here to capture the
// onDragStart/onDragEnd callbacks passed to DndContext and let tests invoke
// them directly, instead of simulating a real pointer-based drag gesture,
// which jsdom cannot do.
let capturedHandlers: {
  onDragStart?: (event: unknown) => void;
  onDragEnd?: (event: unknown) => void;
} = {};

vi.mock('@dnd-kit/core', () => ({
  DndContext: (props: { children: React.ReactNode; onDragStart?: (e: unknown) => void; onDragEnd?: (e: unknown) => void }) => {
    capturedHandlers = { onDragStart: props.onDragStart, onDragEnd: props.onDragEnd };
    return <div data-testid="dnd-context">{props.children}</div>;
  },
  DragOverlay: (props: { children: React.ReactNode }) => <div data-testid="drag-overlay">{props.children}</div>,
  closestCorners: vi.fn(),
  useSensor: vi.fn(),
  useSensors: vi.fn(() => []),
  PointerSensor: {},
  KeyboardSensor: {},
}));

vi.mock('@/components/tickets/CreateTicketPanel', () => ({
  CreateTicketPanel: () => <div data-testid="create-ticket-panel">Panneau de création</div>,
}));
vi.mock('@/components/tickets/TicketDetailsPanel', () => ({
  TicketDetailsPanel: ({ ticket }: { ticket: Ticket }) => (
    <div data-testid="ticket-details-panel">Détails de {ticket.title}</div>
  ),
}));
vi.mock('@/components/boards/BoardFilterBar', () => ({
  BoardFilterBar: (props: {
    filters: { projectId: string | null; assigneeId: string | null; priority: string | null; blockingOnly: boolean };
    onChange: (filters: unknown) => void;
    projects: Project[];
    users: Person[];
  }) => (
    <div data-testid="board-filter-bar">
      <span>Projets dispo : {props.projects.length}</span>
      <span>Utilisateurs dispo : {props.users.length}</span>
      <button onClick={() => props.onChange({ ...props.filters, projectId: 'project-2' })}>
        Filtrer chantier 2
      </button>
      <button onClick={() => props.onChange({ ...props.filters, assigneeId: 'user-2' })}>
        Filtrer assigné 2
      </button>
      <button onClick={() => props.onChange({ ...props.filters, priority: 'high' })}>Filtrer priorité haute</button>
      <button onClick={() => props.onChange({ ...props.filters, blockingOnly: true })}>Filtrer bloquants</button>
    </div>
  ),
}));
vi.mock('@/components/boards/BoardColumn', () => ({
  BoardColumn: (props: {
    status: TicketStatus;
    tickets: Ticket[];
    types: TicketType[];
    onOpenTicket: (id: string) => void;
    onCreateTicket: (typeId: string, statusId: string) => void;
  }) => (
    <div data-testid={`board-column-${props.status.id}`}>
      <span>
        {props.status.name} ({props.tickets.length}) [types:{props.types.length}]
      </span>
      {props.tickets.map((ticket) => (
        <button key={ticket.id} onClick={() => props.onOpenTicket(ticket.id)}>
          {ticket.title}
        </button>
      ))}
      <button onClick={() => props.onCreateTicket('type-rfi', props.status.id)}>
        Créer dans {props.status.name}
      </button>
    </div>
  ),
}));
vi.mock('@/components/boards/KanbanCardOverlay', () => ({
  KanbanCardOverlay: ({ ticket }: { ticket: Ticket }) => (
    <div data-testid="kanban-card-overlay">Survol de {ticket.title}</div>
  ),
}));

const statuses: TicketStatus[] = [
  { id: 'status-progress', code: 'IN_PROGRESS', name: 'En cours', sortOrder: 1, isTerminal: false },
  { id: 'status-new', code: 'NEW', name: 'Nouveau', sortOrder: 0, isTerminal: false },
];

const types: TicketType[] = [{ id: 'type-rfi', code: 'RFI', name: 'RFI', requiresApprovalChain: false }];

const projectA: Project = { id: 'project-1', name: 'Chantier Nord', code: 'CN' };
const projectB: Project = { id: 'project-2', name: 'Chantier Sud', code: 'CS' };

const userA = makePerson({ id: 'user-1', name: 'Amina' });
const userB = makePerson({ id: 'user-2', name: 'Bob' });

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    tickets: [] as Ticket[],
    statuses,
    types,
    projects: [projectA, projectB],
    users: [userA, userB],
    activeTicketId: null,
    isDetailsPanelOpen: false,
    isCreatePanelOpen: false,
    isLoading: false,
    error: null,
    loadInitialData: vi.fn().mockResolvedValue(undefined),
    setActiveTicketId: vi.fn(),
    toggleDetailsPanel: vi.fn(),
    updateTicketStatus: vi.fn(),
    openCreateTicketPanel: vi.fn(),
    ...overrides,
  };

  useTicketStore.setState(state);
  return state;
}

beforeEach(() => {
  capturedHandlers = {};
  setupStore();
});

describe('BoardsPage — data loading', () => {
  it('calls loadInitialData and closes the details panel on mount', () => {
    const { loadInitialData, toggleDetailsPanel } = setupStore();
    render(<BoardsPage />);

    expect(loadInitialData).toHaveBeenCalledTimes(1);
    expect(toggleDetailsPanel).toHaveBeenCalledWith(false);
  });

  it('shows a loading indicator while isLoading is true', () => {
    setupStore({ isLoading: true });
    render(<BoardsPage />);

    expect(screen.getByText('Chargement des tickets...')).toBeInTheDocument();
    expect(screen.queryByTestId('dnd-context')).not.toBeInTheDocument();
  });

  it('shows the error message and a retry button that calls loadInitialData again', async () => {
    const user = userEvent.setup();
    const { loadInitialData } = setupStore({ error: 'Impossible de charger les tickets.' });
    render(<BoardsPage />);

    expect(screen.getByText('Impossible de charger les tickets.')).toBeInTheDocument();
    // Once on mount, once more from the retry click below.
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(loadInitialData).toHaveBeenCalledTimes(2);
  });
});

describe('BoardsPage — columns', () => {
  it('renders one column per status, sorted by sortOrder', () => {
    render(<BoardsPage />);

    const columns = screen.getAllByTestId(/board-column-/);
    expect(columns).toHaveLength(2);
    expect(columns[0]).toHaveAttribute('data-testid', 'board-column-status-new');
    expect(columns[1]).toHaveAttribute('data-testid', 'board-column-status-progress');
  });

  it('splits visible tickets across their respective status columns', () => {
    setupStore({
      tickets: [
        makeTicket({ id: 't1', statusId: 'status-new', title: 'Ticket Nouveau' }),
        makeTicket({ id: 't2', statusId: 'status-progress', title: 'Ticket En cours' }),
        makeTicket({ id: 't3', statusId: 'status-new', title: 'Ticket Nouveau 2' }),
      ],
    });
    render(<BoardsPage />);

    expect(screen.getByText('Nouveau (2) [types:1]')).toBeInTheDocument();
    expect(screen.getByText('En cours (1) [types:1]')).toBeInTheDocument();
  });
});

describe('BoardsPage — filtering', () => {
  function ticketsForFilters() {
    return [
      makeTicket({
        id: 't1',
        statusId: 'status-new',
        title: 'Ticket A',
        project: projectA,
        assignees: [userA],
        priority: 'low',
        isBlocking: false,
      }),
      makeTicket({
        id: 't2',
        statusId: 'status-new',
        title: 'Ticket B',
        project: projectB,
        assignees: [userB],
        priority: 'high',
        isBlocking: true,
      }),
    ];
  }

  it('filters visible tickets by chantier', async () => {
    const user = userEvent.setup();
    setupStore({ tickets: ticketsForFilters() });
    render(<BoardsPage />);

    expect(screen.getByText('Nouveau (2) [types:1]')).toBeInTheDocument();
    await user.click(screen.getByText('Filtrer chantier 2'));
    expect(screen.getByText('Nouveau (1) [types:1]')).toBeInTheDocument();
    expect(screen.getByText('Ticket B')).toBeInTheDocument();
    expect(screen.queryByText('Ticket A')).not.toBeInTheDocument();
  });

  it('filters visible tickets by assignee', async () => {
    const user = userEvent.setup();
    setupStore({ tickets: ticketsForFilters() });
    render(<BoardsPage />);

    await user.click(screen.getByText('Filtrer assigné 2'));
    expect(screen.getByText('Ticket B')).toBeInTheDocument();
    expect(screen.queryByText('Ticket A')).not.toBeInTheDocument();
  });

  it('filters visible tickets by priority', async () => {
    const user = userEvent.setup();
    setupStore({ tickets: ticketsForFilters() });
    render(<BoardsPage />);

    await user.click(screen.getByText('Filtrer priorité haute'));
    expect(screen.getByText('Ticket B')).toBeInTheDocument();
    expect(screen.queryByText('Ticket A')).not.toBeInTheDocument();
  });

  it('filters visible tickets by blockingOnly', async () => {
    const user = userEvent.setup();
    setupStore({ tickets: ticketsForFilters() });
    render(<BoardsPage />);

    await user.click(screen.getByText('Filtrer bloquants'));
    expect(screen.getByText('Ticket B')).toBeInTheDocument();
    expect(screen.queryByText('Ticket A')).not.toBeInTheDocument();
  });
});

describe('BoardsPage — opening a ticket', () => {
  it('opens the details panel when a card is clicked', async () => {
    const user = userEvent.setup();
    const { setActiveTicketId, toggleDetailsPanel } = setupStore({
      tickets: [makeTicket({ id: 't1', statusId: 'status-new', title: 'Fuite au sous-sol' })],
    });
    render(<BoardsPage />);

    await user.click(screen.getByText('Fuite au sous-sol'));

    expect(setActiveTicketId).toHaveBeenCalledWith('t1');
    expect(toggleDetailsPanel).toHaveBeenCalledWith(true);
  });

  it('calls openCreateTicketPanel with the type and status when creating from a column', async () => {
    const user = userEvent.setup();
    const { openCreateTicketPanel } = setupStore();
    render(<BoardsPage />);

    await user.click(screen.getByText('Créer dans Nouveau'));

    expect(openCreateTicketPanel).toHaveBeenCalledWith('type-rfi', 'status-new');
  });
});

describe('BoardsPage — side panels', () => {
  it('shows the create panel when isCreatePanelOpen is true, hiding the details panel', () => {
    setupStore({
      isCreatePanelOpen: true,
      isDetailsPanelOpen: true,
      activeTicketId: 't1',
      tickets: [makeTicket({ id: 't1', statusId: 'status-new' })],
    });
    render(<BoardsPage />);

    expect(screen.getByTestId('create-ticket-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('ticket-details-panel')).not.toBeInTheDocument();
  });

  it('shows the details panel for the active ticket when isDetailsPanelOpen is true', () => {
    setupStore({
      isDetailsPanelOpen: true,
      activeTicketId: 't1',
      tickets: [makeTicket({ id: 't1', statusId: 'status-new', title: 'Fuite au sous-sol' })],
    });
    render(<BoardsPage />);

    expect(screen.getByTestId('ticket-details-panel')).toBeInTheDocument();
    expect(screen.getByText('Détails de Fuite au sous-sol')).toBeInTheDocument();
  });

  it('shows neither panel when both are closed', () => {
    render(<BoardsPage />);

    expect(screen.queryByTestId('create-ticket-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ticket-details-panel')).not.toBeInTheDocument();
  });
});

describe('BoardsPage — drag and drop', () => {
  it('shows the dragged ticket in the DragOverlay once a drag starts', () => {
    setupStore({ tickets: [makeTicket({ id: 't1', statusId: 'status-new', title: 'Ticket glissé' })] });
    render(<BoardsPage />);

    expect(screen.queryByTestId('kanban-card-overlay')).not.toBeInTheDocument();

    act(() => {
      capturedHandlers.onDragStart?.({ active: { id: 't1' } });
    });

    expect(screen.getByTestId('kanban-card-overlay')).toBeInTheDocument();
    expect(screen.getByText('Survol de Ticket glissé')).toBeInTheDocument();
  });

  it('calls updateTicketStatus when a ticket is dropped on a different status column', () => {
    const { updateTicketStatus } = setupStore({
      tickets: [makeTicket({ id: 't1', statusId: 'status-new' })],
    });
    render(<BoardsPage />);

    act(() => {
      capturedHandlers.onDragEnd?.({ active: { id: 't1' }, over: { id: 'status-progress' } });
    });

    expect(updateTicketStatus).toHaveBeenCalledWith('t1', 'status-progress');
  });

  it('does not call updateTicketStatus when dropped back on the same status column', () => {
    const { updateTicketStatus } = setupStore({
      tickets: [makeTicket({ id: 't1', statusId: 'status-new' })],
    });
    render(<BoardsPage />);

    act(() => {
      capturedHandlers.onDragEnd?.({ active: { id: 't1' }, over: { id: 'status-new' } });
    });

    expect(updateTicketStatus).not.toHaveBeenCalled();
  });

  it('does not call updateTicketStatus when dropped outside any droppable area', () => {
    const { updateTicketStatus } = setupStore({
      tickets: [makeTicket({ id: 't1', statusId: 'status-new' })],
    });
    render(<BoardsPage />);

    act(() => {
      capturedHandlers.onDragEnd?.({ active: { id: 't1' }, over: null });
    });

    expect(updateTicketStatus).not.toHaveBeenCalled();
  });

  it('clears the drag overlay once the drag ends', () => {
    setupStore({ tickets: [makeTicket({ id: 't1', statusId: 'status-new', title: 'Ticket glissé' })] });
    render(<BoardsPage />);

    act(() => {
      capturedHandlers.onDragStart?.({ active: { id: 't1' } });
    });
    expect(screen.getByTestId('kanban-card-overlay')).toBeInTheDocument();

    act(() => {
      capturedHandlers.onDragEnd?.({ active: { id: 't1' }, over: { id: 'status-new' } });
    });
    expect(screen.queryByTestId('kanban-card-overlay')).not.toBeInTheDocument();
  });
});
