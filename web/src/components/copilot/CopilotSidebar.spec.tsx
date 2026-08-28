import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  deleteCopilotConversation,
  listCopilotConversations,
  type CopilotConversationSummary,
} from '@/lib/copilot-api';
import { CopilotSidebar } from './CopilotSidebar';

vi.mock('@/lib/copilot-api', () => ({
  listCopilotConversations: vi.fn(),
  deleteCopilotConversation: vi.fn(),
}));

const mockedList = vi.mocked(listCopilotConversations);
const mockedDelete = vi.mocked(deleteCopilotConversation);

function makeConversation(overrides: Partial<CopilotConversationSummary> = {}): CopilotConversationSummary {
  return {
    id: 'conv-1',
    title: 'Retard budgétaire',
    created_at: '2026-01-01T09:00:00.000Z',
    updated_at: '2026-01-01T09:00:00.000Z',
    ...overrides,
  };
}

function renderSidebar(props: Partial<React.ComponentProps<typeof CopilotSidebar>> = {}) {
  const onSelect = vi.fn();
  const onNewConversation = vi.fn();
  render(
    <CopilotSidebar
      activeConversationId={null}
      onSelect={onSelect}
      onNewConversation={onNewConversation}
      refreshKey={0}
      {...props}
    />,
  );
  return { onSelect, onNewConversation };
}

beforeEach(() => {
  mockedList.mockReset();
  mockedDelete.mockReset();
});

describe('CopilotSidebar — loading and empty states', () => {
  it('shows a loading placeholder while the conversation list is being fetched', () => {
    mockedList.mockReturnValue(new Promise(() => {}));
    renderSidebar();

    expect(screen.getByText('Chargement…')).toBeInTheDocument();
  });

  it('shows an empty state once loaded with no conversations', async () => {
    mockedList.mockResolvedValue([]);
    renderSidebar();

    expect(await screen.findByText("Aucune conversation pour l'instant.")).toBeInTheDocument();
  });

  it('falls back to an empty list when the fetch fails', async () => {
    mockedList.mockRejectedValue(new Error('network down'));
    renderSidebar();

    expect(await screen.findByText("Aucune conversation pour l'instant.")).toBeInTheDocument();
  });
});

describe('CopilotSidebar — conversation list', () => {
  it('renders each conversation title, falling back to a default for an untitled one', async () => {
    mockedList.mockResolvedValue([
      makeConversation({ id: 'conv-1', title: 'Retard budgétaire' }),
      makeConversation({ id: 'conv-2', title: null }),
    ]);
    renderSidebar();

    expect(await screen.findByText('Retard budgétaire')).toBeInTheDocument();
    expect(screen.getByText('Nouvelle conversation', { selector: 'span' })).toBeInTheDocument();
  });

  it('calls onSelect when clicking a conversation', async () => {
    const user = userEvent.setup();
    mockedList.mockResolvedValue([makeConversation()]);
    const { onSelect } = renderSidebar();

    const item = await screen.findByText('Retard budgétaire');
    await user.click(item);

    expect(onSelect).toHaveBeenCalledWith('conv-1');
  });

  it('calls onNewConversation when clicking the "Nouvelle conversation" button', async () => {
    const user = userEvent.setup();
    mockedList.mockResolvedValue([]);
    const { onNewConversation } = renderSidebar();

    await user.click(screen.getByRole('button', { name: /Nouvelle conversation/ }));

    expect(onNewConversation).toHaveBeenCalledTimes(1);
  });

  it('refetches the list when refreshKey changes', async () => {
    mockedList.mockResolvedValue([]);
    const { rerender } = render(
      <CopilotSidebar
        activeConversationId={null}
        onSelect={vi.fn()}
        onNewConversation={vi.fn()}
        refreshKey={0}
      />,
    );
    await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(1));

    rerender(
      <CopilotSidebar
        activeConversationId={null}
        onSelect={vi.fn()}
        onNewConversation={vi.fn()}
        refreshKey={1}
      />,
    );

    await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
  });
});

describe('CopilotSidebar — deleting a conversation', () => {
  it('does nothing when the confirmation dialog is declined', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    mockedList.mockResolvedValue([makeConversation()]);
    renderSidebar();

    await screen.findByText('Retard budgétaire');
    await user.click(screen.getByTitle('Supprimer'));

    expect(mockedDelete).not.toHaveBeenCalled();
  });

  it('removes the conversation from the list once deleted', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockedList.mockResolvedValue([makeConversation()]);
    mockedDelete.mockResolvedValue({ success: true });
    renderSidebar();

    await screen.findByText('Retard budgétaire');
    await user.click(screen.getByTitle('Supprimer'));

    expect(mockedDelete).toHaveBeenCalledWith('conv-1');
    await waitFor(() =>
      expect(screen.queryByText('Retard budgétaire')).not.toBeInTheDocument(),
    );
  });

  it('restores the conversation in the list when the delete request fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockedList.mockResolvedValue([makeConversation()]);
    mockedDelete.mockRejectedValue(new Error('network down'));
    renderSidebar();

    await screen.findByText('Retard budgétaire');
    await user.click(screen.getByTitle('Supprimer'));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalled());
    expect(await screen.findByText('Retard budgétaire')).toBeInTheDocument();
  });

  it('starts a new conversation when the active one is the one just deleted', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockedList.mockResolvedValue([makeConversation({ id: 'conv-1' })]);
    mockedDelete.mockResolvedValue({ success: true });
    const { onNewConversation } = renderSidebar({ activeConversationId: 'conv-1' });

    await screen.findByText('Retard budgétaire');
    await user.click(screen.getByTitle('Supprimer'));

    await waitFor(() => expect(onNewConversation).toHaveBeenCalledTimes(1));
  });
});
