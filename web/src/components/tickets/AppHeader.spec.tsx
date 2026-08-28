import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useTicketStore } from '@/store/ticket-store';
import { AppHeader } from './AppHeader';

// AppHeader calls next/navigation's useRouter directly, which must be mocked
// per web/AGENTS.md (this app pins a Next.js version with routing changes vs.
// training-data assumptions, so useRouter is stubbed rather than relying on
// any implicit App Router test harness) — same approach as NotificationsMenu.spec.tsx.
const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

const searchTicketsMock = vi.fn();
const searchProjectsMock = vi.fn();
vi.mock('@/lib/tickets-api', () => ({
  searchTickets: (...args: unknown[]) => searchTicketsMock(...args),
  searchProjects: (...args: unknown[]) => searchProjectsMock(...args),
}));

const searchKnowledgeArticlesMock = vi.fn();
vi.mock('@/lib/knowledge-api', () => ({
  searchKnowledgeArticles: (...args: unknown[]) => searchKnowledgeArticlesMock(...args),
}));

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    currentUser: { id: 'user-1', name: 'Ayaa', initials: 'AY', roleCode: 'chef_chantier', roleName: 'Chef de chantier', avatarUrl: null },
    types: [],
    openCreateTicketPanel: vi.fn(),
    setActiveTicketId: vi.fn(),
    resetSession: vi.fn(),
    ...overrides,
  };
  useTicketStore.setState(state);
  return state;
}

async function typeQuery(query: string) {
  const input = screen.getByPlaceholderText('Rechercher dans SiteTicket...');
  fireEvent.change(input, { target: { value: query } });
  await act(async () => {
    vi.advanceTimersByTime(300);
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  pushMock.mockReset();
  searchTicketsMock.mockReset().mockResolvedValue([]);
  searchProjectsMock.mockReset().mockResolvedValue([]);
  searchKnowledgeArticlesMock.mockReset().mockResolvedValue([]);
  setupStore();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AppHeader — global search', () => {
  it('does not query the API for a single character', async () => {
    render(<AppHeader />);
    const input = screen.getByPlaceholderText('Rechercher dans SiteTicket...');

    fireEvent.change(input, { target: { value: 'a' } });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    expect(searchTicketsMock).not.toHaveBeenCalled();
    expect(searchProjectsMock).not.toHaveBeenCalled();
    expect(searchKnowledgeArticlesMock).not.toHaveBeenCalled();
  });

  it('debounces and queries all three modules in parallel once 2+ characters are typed', async () => {
    render(<AppHeader />);
    const input = screen.getByPlaceholderText('Rechercher dans SiteTicket...');

    fireEvent.change(input, { target: { value: 'to' } });
    await act(async () => {
      vi.advanceTimersByTime(299);
    });
    expect(searchTicketsMock).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });

    expect(searchTicketsMock).toHaveBeenCalledWith('to');
    expect(searchProjectsMock).toHaveBeenCalledWith('to');
    expect(searchKnowledgeArticlesMock).toHaveBeenCalledWith('to');
  });

  it('shows grouped results by category', async () => {
    searchTicketsMock.mockResolvedValue([
      { id: 'ticket-1', ticket_number: 'TKT-1', title: 'Fuite toiture', project: { id: 'p1', name: 'Chantier A' }, status: { code: 'open', name: 'Ouvert' } },
    ]);
    searchProjectsMock.mockResolvedValue([{ id: 'project-1', name: 'Tour Nord', code: 'TN-01' }]);
    searchKnowledgeArticlesMock.mockResolvedValue([
      { id: 'article-1', title: 'Procédure toiture', category: { id: 'c1', code: 'safety', name: 'Sécurité' } },
    ]);

    render(<AppHeader />);
    await typeQuery('toiture');

    expect(screen.getByText('Tickets')).toBeInTheDocument();
    expect(screen.getByText('TKT-1 · Fuite toiture')).toBeInTheDocument();
    expect(screen.getByText('Chantiers')).toBeInTheDocument();
    expect(screen.getByText('Tour Nord')).toBeInTheDocument();
    expect(screen.getByText('Articles')).toBeInTheDocument();
    expect(screen.getByText('Procédure toiture')).toBeInTheDocument();
  });

  it('shows an empty state when no module returns a match', async () => {
    render(<AppHeader />);
    await typeQuery('xyzzy');

    expect(screen.getByText('Aucun résultat pour « xyzzy ».')).toBeInTheDocument();
  });

  it('reopens the dropdown when the search input regains focus', async () => {
    searchProjectsMock.mockResolvedValue([{ id: 'project-1', name: 'Tour Nord', code: 'TN-01' }]);
    render(<AppHeader />);
    const input = screen.getByPlaceholderText('Rechercher dans SiteTicket...');
    await typeQuery('to');
    expect(screen.getByText('Tour Nord')).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Tour Nord')).not.toBeInTheDocument();

    fireEvent.focus(input);
    expect(screen.getByText('Tour Nord')).toBeInTheDocument();
  });

  it('clears results instead of crashing when a search module rejects', async () => {
    searchTicketsMock.mockResolvedValue([
      { id: 'ticket-1', ticket_number: 'TKT-1', title: 'Fuite toiture', project: { id: 'p1', name: 'Chantier A' }, status: { code: 'open', name: 'Ouvert' } },
    ]);
    searchProjectsMock.mockRejectedValue(new Error('network error'));

    render(<AppHeader />);
    await typeQuery('to');

    expect(screen.getByText('Aucun résultat pour « to ».')).toBeInTheDocument();
  });

  it('opens a ticket result in the helpdesk and closes the dropdown', async () => {
    searchTicketsMock.mockResolvedValue([
      { id: 'ticket-1', ticket_number: 'TKT-1', title: 'Fuite toiture', project: { id: 'p1', name: 'Chantier A' }, status: { code: 'open', name: 'Ouvert' } },
    ]);
    const { setActiveTicketId } = setupStore();

    render(<AppHeader />);
    await typeQuery('toiture');

    fireEvent.click(screen.getByText('TKT-1 · Fuite toiture'));

    expect(pushMock).toHaveBeenCalledWith('/helpdesk');
    expect(setActiveTicketId).toHaveBeenCalledWith('ticket-1');
    expect(screen.queryByText('TKT-1 · Fuite toiture')).not.toBeInTheDocument();
  });

  it('opens a project result on its project page', async () => {
    searchProjectsMock.mockResolvedValue([{ id: 'project-1', name: 'Tour Nord', code: 'TN-01' }]);

    render(<AppHeader />);
    await typeQuery('tour');

    fireEvent.click(screen.getByText('Tour Nord'));

    expect(pushMock).toHaveBeenCalledWith('/projects/project-1');
  });

  it('opens a knowledge article with it preselected via query param', async () => {
    searchKnowledgeArticlesMock.mockResolvedValue([
      { id: 'article-1', title: 'Procédure toiture', category: { id: 'c1', code: 'safety', name: 'Sécurité' } },
    ]);

    render(<AppHeader />);
    await typeQuery('toiture');

    fireEvent.click(screen.getByText('Procédure toiture'));

    expect(pushMock).toHaveBeenCalledWith('/knowledge?articleId=article-1');
  });

  it('closes the dropdown when clicking outside', async () => {
    searchProjectsMock.mockResolvedValue([{ id: 'project-1', name: 'Tour Nord', code: 'TN-01' }]);
    render(
      <div>
        <AppHeader />
        <button type="button">Ailleurs</button>
      </div>,
    );
    await typeQuery('tour');
    expect(screen.getByText('Tour Nord')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByText('Ailleurs'));

    expect(screen.queryByText('Tour Nord')).not.toBeInTheDocument();
  });
});
