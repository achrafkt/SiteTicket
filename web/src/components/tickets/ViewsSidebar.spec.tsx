import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTicketStore, VIEWS_SIDEBAR_COLLAPSE_THRESHOLD } from '@/store/ticket-store';
import type { Ticket } from '@/types/ticket';
import { ViewsSidebar } from './ViewsSidebar';

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 'ticket-1',
    assignees: [],
    dueDate: null,
    statusIsTerminal: false,
    priority: 'medium',
    type: 'RFI',
    status: 'NEW',
    lot: null,
    ...overrides,
  } as unknown as Ticket;
}

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    tickets: [] as Ticket[],
    activeView: 'all_tickets',
    setActiveView: vi.fn(),
    currentUser: { id: 'user-1' },
    viewsSidebarWidth: 280,
    setViewsSidebarWidth: vi.fn(),
    ...overrides,
  };
  useTicketStore.setState(state as never);
  return state;
}

beforeEach(() => {
  setupStore();
});

describe('ViewsSidebar — expanded state', () => {
  it('renders every primary view with its ticket count', () => {
    setupStore({
      tickets: [
        makeTicket({ id: 't1', assignees: [{ id: 'user-1' } as never] }),
        makeTicket({ id: 't2', priority: 'high' }),
        makeTicket({ id: 't3', assignees: [] }),
      ] as never,
    });
    render(<ViewsSidebar />);

    expect(screen.getByText('Mes tickets')).toBeInTheDocument();
    expect(screen.getByText('En retard')).toBeInTheDocument();
    expect(screen.getByText('Priorité haute')).toBeInTheDocument();
    expect(screen.getByText('Non assignés')).toBeInTheDocument();
    expect(screen.getByText('Tous les tickets')).toBeInTheDocument();
  });

  it('calls setActiveView when a view is clicked', async () => {
    const user = userEvent.setup();
    const state = setupStore();
    render(<ViewsSidebar />);

    await user.click(screen.getByText('Priorité haute'));

    expect(state.setActiveView).toHaveBeenCalledWith('high_priority');
  });

  it('toggles the "Vues des tickets" section open state on click', async () => {
    const user = userEvent.setup();
    render(<ViewsSidebar />);

    const toggle = screen.getByText('Vues des tickets').closest('button')!;
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('renders links to Copilote IA and Tableaux', () => {
    render(<ViewsSidebar />);

    expect(screen.getByRole('link', { name: 'Copilote IA' })).toHaveAttribute('href', '/copilot');
    expect(screen.getByRole('link', { name: 'Tableaux' })).toHaveAttribute('href', '/boards');
  });
});

describe('ViewsSidebar — collapsed state', () => {
  it('renders icon-only buttons with title tooltips once under the collapse threshold', () => {
    setupStore({ viewsSidebarWidth: VIEWS_SIDEBAR_COLLAPSE_THRESHOLD });
    render(<ViewsSidebar />);

    expect(screen.queryByText('Mes tickets')).not.toBeInTheDocument();
    expect(screen.getByTitle('Mes tickets')).toBeInTheDocument();
    expect(screen.getByTitle('Copilote IA')).toBeInTheDocument();
    expect(screen.getByTitle('Tableaux')).toBeInTheDocument();
  });

  it('still calls setActiveView from the collapsed icon buttons', async () => {
    const user = userEvent.setup();
    const state = setupStore({ viewsSidebarWidth: VIEWS_SIDEBAR_COLLAPSE_THRESHOLD });
    render(<ViewsSidebar />);

    await user.click(screen.getByTitle('Non assignés'));

    expect(state.setActiveView).toHaveBeenCalledWith('unassigned');
  });
});

describe('ViewsSidebar — resize handle', () => {
  it('grows the sidebar width by the drag delta on mouse move, and stops on mouse up', () => {
    const state = setupStore({ viewsSidebarWidth: 280 });
    const { container } = render(<ViewsSidebar />);

    const handle = container.querySelector('[title="Glisser pour redimensionner"]')!;
    handle.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, clientX: 100 }),
    );
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 140 }));

    expect(state.setViewsSidebarWidth).toHaveBeenCalledWith(320);

    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 200 }));

    // No further resize call once the drag has ended.
    expect(state.setViewsSidebarWidth).toHaveBeenCalledTimes(1);
  });

  it('drags from the collapsed width as the starting point when already collapsed', () => {
    const state = setupStore({ viewsSidebarWidth: VIEWS_SIDEBAR_COLLAPSE_THRESHOLD });
    const { container } = render(<ViewsSidebar />);

    const handle = container.querySelector('[title="Glisser pour redimensionner"]')!;
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 50 }));
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 90 }));

    expect(state.setViewsSidebarWidth).toHaveBeenCalledWith(104);
  });
});
