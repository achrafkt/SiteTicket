import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Ticket } from '@/types/ticket';
import { makePerson, makeTicket } from '@/test-utils/fixtures';
import { useTicketStore, VIEWS_SIDEBAR_DEFAULT_WIDTH } from '@/store/ticket-store';
import { TicketList } from './TicketList';

// TicketList reads only from the Zustand store (tickets, activeView, search,
// current user, sidebar width, compact mode), so the store is stubbed
// directly via setState, the same approach used in TicketDetailsPanel.spec.tsx.

const currentUser = makePerson({ id: 'user-1', name: 'Alice' });

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    tickets: [] as Ticket[],
    activeView: 'all_tickets' as const,
    activeTicketId: null,
    setActiveTicketId: vi.fn(),
    searchTerm: '',
    setSearchTerm: (value: string) => useTicketStore.setState({ searchTerm: value }),
    currentUser,
    viewsSidebarWidth: VIEWS_SIDEBAR_DEFAULT_WIDTH,
    compactView: false,
    ...overrides,
  };
  useTicketStore.setState(state);
  return state;
}

beforeEach(() => {
  setupStore();
});

describe('TicketList — rendering', () => {
  it('shows the empty state when there are no tickets in the current view', () => {
    setupStore({ tickets: [] });
    render(<TicketList />);

    expect(screen.getByText('Aucun ticket dans cette vue.')).toBeInTheDocument();
  });

  it('renders a card for each ticket in the current view', () => {
    const tickets = [
      makeTicket({ id: 't-1', title: 'Fuite au 3e étage' }),
      makeTicket({ id: 't-2', title: 'Problème électrique' }),
    ];
    setupStore({ tickets });
    render(<TicketList />);

    expect(screen.getByText('Fuite au 3e étage')).toBeInTheDocument();
    expect(screen.getByText('Problème électrique')).toBeInTheDocument();
  });

  it('shows the title for the active view', () => {
    setupStore({ activeView: 'past_due' });
    render(<TicketList />);

    expect(screen.getByText('En retard')).toBeInTheDocument();
  });
});

describe('TicketList — selection', () => {
  it('calls setActiveTicketId when a ticket card is clicked', async () => {
    const user = userEvent.setup();
    let selectedId: string | null = null;
    const ticket = makeTicket({ id: 't-1', title: 'Fuite au 3e étage' });
    setupStore({
      tickets: [ticket],
      setActiveTicketId: (id: string | null) => {
        selectedId = id;
      },
    });
    render(<TicketList />);

    await user.click(screen.getByText('Fuite au 3e étage'));

    expect(selectedId).toBe('t-1');
  });
});

describe('TicketList — search', () => {
  it('calls setSearchTerm as the user types in the search input', async () => {
    const user = userEvent.setup();
    setupStore();
    render(<TicketList />);

    await user.type(screen.getByPlaceholderText('Rechercher un ticket...'), 'fuite');

    // setSearchTerm updates the store on every keystroke, which is what the
    // component actually filters on (see the next test).
    expect(useTicketStore.getState().searchTerm).toBe('fuite');
  });

  it('filters tickets by title based on searchTerm from the store', () => {
    const tickets = [
      makeTicket({ id: 't-1', title: 'Fuite au 3e étage' }),
      makeTicket({ id: 't-2', title: 'Problème électrique' }),
    ];
    setupStore({ tickets, searchTerm: 'fuite' });
    render(<TicketList />);

    expect(screen.getByText('Fuite au 3e étage')).toBeInTheDocument();
    expect(screen.queryByText('Problème électrique')).not.toBeInTheDocument();
  });

  it('filters tickets by reference and by lot', () => {
    const tickets = [
      makeTicket({ id: 't-1', title: 'A', reference: 'REF-777', lot: null }),
      makeTicket({ id: 't-2', title: 'B', reference: 'T-2', lot: 'Lot 12' }),
    ];
    setupStore({ tickets, searchTerm: '777' });
    const { unmount } = render(<TicketList />);
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.queryByText('B')).not.toBeInTheDocument();
    unmount();

    setupStore({ tickets, searchTerm: 'lot 12' });
    render(<TicketList />);
    expect(screen.getByText('B')).toBeInTheDocument();
    expect(screen.queryByText('A')).not.toBeInTheDocument();
  });

  it('shows the empty state when the search matches nothing', () => {
    setupStore({ tickets: [makeTicket({ title: 'Fuite' })], searchTerm: 'inexistant' });
    render(<TicketList />);

    expect(screen.getByText('Aucun ticket dans cette vue.')).toBeInTheDocument();
  });
});

describe('TicketList — compact view', () => {
  it('applies the compact layout classes when compactView is true', () => {
    const ticket = makeTicket({ title: 'Fuite au 3e étage' });
    setupStore({ tickets: [ticket], compactView: true });
    render(<TicketList />);

    const card = screen.getByText('Fuite au 3e étage').closest('[role="button"]');
    expect(card).toHaveClass('px-3');
    expect(card).toHaveClass('py-2');
  });

  it('applies the normal layout classes when compactView is false', () => {
    const ticket = makeTicket({ title: 'Fuite au 3e étage' });
    setupStore({ tickets: [ticket], compactView: false });
    render(<TicketList />);

    const card = screen.getByText('Fuite au 3e étage').closest('[role="button"]');
    expect(card).toHaveClass('px-4');
    expect(card).toHaveClass('py-3.5');
  });
});

describe('TicketList — sort and blocking filter', () => {
  it('toggles the "blocking only" filter and narrows the list', async () => {
    const user = userEvent.setup();
    const tickets = [
      makeTicket({ id: 't-1', title: 'Ticket bloquant urgent', isBlocking: true }),
      makeTicket({ id: 't-2', title: 'Ticket normal', isBlocking: false }),
    ];
    setupStore({ tickets });
    render(<TicketList />);

    expect(screen.getByText('Ticket bloquant urgent')).toBeInTheDocument();
    expect(screen.getByText('Ticket normal')).toBeInTheDocument();

    await user.click(screen.getByTitle('Bloquants uniquement'));

    expect(screen.getByText('Ticket bloquant urgent')).toBeInTheDocument();
    expect(screen.queryByText('Ticket normal')).not.toBeInTheDocument();
  });

  it('opens the sort menu and switches to priority sorting', async () => {
    const user = userEvent.setup();
    const tickets = [
      makeTicket({ id: 't-1', title: 'Basse', priority: 'low' }),
      makeTicket({ id: 't-2', title: 'Haute', priority: 'high' }),
    ];
    setupStore({ tickets });
    render(<TicketList />);

    await user.click(screen.getByTitle('Trier la liste'));
    await user.click(screen.getByText('Priorité'));

    const titles = screen.getAllByText(/Basse|Haute/).map((el) => el.textContent);
    expect(titles.indexOf('Haute')).toBeLessThan(titles.indexOf('Basse'));
  });

  it('sorts a critical-priority ticket before lower priorities', async () => {
    const user = userEvent.setup();
    const tickets = [
      makeTicket({ id: 't-1', title: 'Basse', priority: 'low' }),
      makeTicket({ id: 't-2', title: 'Haute', priority: 'high' }),
      makeTicket({ id: 't-3', title: 'Critique', priority: 'critical' }),
    ];
    setupStore({ tickets });
    render(<TicketList />);

    await user.click(screen.getByTitle('Trier la liste'));
    await user.click(screen.getByText('Priorité'));

    const titles = screen.getAllByText(/Basse|Haute|Critique/).map((el) => el.textContent);
    expect(titles.indexOf('Critique')).toBeLessThan(titles.indexOf('Haute'));
    expect(titles.indexOf('Haute')).toBeLessThan(titles.indexOf('Basse'));
  });
});

describe('TicketList — checkbox selection banner', () => {
  it('shows a selection count banner and clears it', async () => {
    const user = userEvent.setup();
    const ticket = makeTicket({ title: 'Fuite au 3e étage' });
    setupStore({ tickets: [ticket] });
    render(<TicketList />);

    await user.click(screen.getByRole('checkbox'));
    expect(screen.getByText('1 sélectionné(s)')).toBeInTheDocument();

    await user.click(screen.getByText('Effacer'));
    expect(screen.queryByText(/sélectionné/)).not.toBeInTheDocument();
  });
});
