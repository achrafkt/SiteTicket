import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  CopilotApiError,
  getCopilotConversation,
  streamCopilotMessage,
} from '@/lib/copilot-api';
import type { Person } from '@/types/ticket';
import { CopilotChat } from './CopilotChat';

vi.mock('@/lib/copilot-api', () => ({
  CopilotApiError: class CopilotApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
  getCopilotConversation: vi.fn(),
  streamCopilotMessage: vi.fn(),
}));

const mockedGetConversation = vi.mocked(getCopilotConversation);
const mockedStream = vi.mocked(streamCopilotMessage);

const currentUser: Person = {
  id: 'user-1',
  name: 'Karim Tazi',
  initials: 'KT',
  email: 'karim.tazi@site-ticket.local',
  avatarUrl: null,
  roleCode: 'moa',
};

function renderChat(overrides: Partial<React.ComponentProps<typeof CopilotChat>> = {}) {
  const onConversationId = vi.fn();
  const onExchangeComplete = vi.fn();
  render(
    <CopilotChat
      currentUser={currentUser}
      conversationId={null}
      onConversationId={onConversationId}
      onExchangeComplete={onExchangeComplete}
      {...overrides}
    />,
  );
  return { onConversationId, onExchangeComplete };
}

beforeEach(() => {
  mockedGetConversation.mockReset();
  mockedStream.mockReset();
  // jsdom does not implement Element.scrollTo — the chat auto-scrolls to
  // the newest message whenever messages/isThinking change.
  Element.prototype.scrollTo = vi.fn();
});

describe('CopilotChat — empty state', () => {
  it('shows the greeting and suggestion buttons when there is no conversation yet', () => {
    renderChat();

    expect(
      screen.getByText("Comment puis-je vous aider aujourd'hui ?"),
    ).toBeInTheDocument();
    expect(screen.getByText('Résume les tickets bloquants')).toBeInTheDocument();
  });
});

describe('CopilotChat — loading an existing conversation', () => {
  it('fetches and renders the conversation history', async () => {
    mockedGetConversation.mockResolvedValue({
      id: 'conv-1',
      title: 'Retard budgétaire',
      created_at: '2026-01-01T09:00:00.000Z',
      updated_at: '2026-01-01T09:00:00.000Z',
      messages: [
        { id: 'm1', role: 'user', content: 'Quels chantiers sont en retard ?', created_at: '2026-01-01T09:00:00.000Z' },
        { id: 'm2', role: 'assistant', content: 'Deux chantiers sont en retard.', created_at: '2026-01-01T09:00:05.000Z' },
      ],
    });

    renderChat({ conversationId: 'conv-1' });

    expect(await screen.findByText('Quels chantiers sont en retard ?')).toBeInTheDocument();
    expect(screen.getByText('Deux chantiers sont en retard.')).toBeInTheDocument();
  });

  it('falls back to an empty conversation when loading fails', async () => {
    mockedGetConversation.mockRejectedValue(new Error('network down'));

    renderChat({ conversationId: 'conv-1' });

    await waitFor(() =>
      expect(
        screen.getByText("Comment puis-je vous aider aujourd'hui ?"),
      ).toBeInTheDocument(),
    );
  });
});

describe('CopilotChat — sending a message', () => {
  it('sends the typed message on Enter, shows it immediately, and streams the reply', async () => {
    const user = userEvent.setup();
    let resolveStream: () => void = () => {};
    mockedStream.mockImplementation(
      (_message, _conversationId, { onConversationId, onDelta }) =>
        new Promise((resolve) => {
          resolveStream = () => {
            onConversationId('conv-new');
            onDelta('Voici la réponse.');
            resolve();
          };
        }),
    );
    const { onConversationId } = renderChat();

    const textarea = screen.getByPlaceholderText('Écrivez votre question...');
    await user.type(textarea, 'Bonjour');
    await user.keyboard('{Enter}');

    expect(screen.getByText('Bonjour')).toBeInTheDocument();
    expect(mockedStream).toHaveBeenCalledWith(
      'Bonjour',
      undefined,
      expect.objectContaining({ onDelta: expect.any(Function), onConversationId: expect.any(Function) }),
    );

    resolveStream();
    await waitFor(() => expect(screen.getByText('Voici la réponse.')).toBeInTheDocument());
    expect(onConversationId).toHaveBeenCalledWith('conv-new');
  });

  it('does not send on Shift+Enter (newline instead)', async () => {
    const user = userEvent.setup();
    mockedStream.mockResolvedValue(undefined);
    renderChat();

    const textarea = screen.getByPlaceholderText('Écrivez votre question...');
    await user.type(textarea, 'Bonjour');
    await user.keyboard('{Shift>}{Enter}{/Shift}');

    expect(mockedStream).not.toHaveBeenCalled();
  });

  it('sends a suggestion when clicked', async () => {
    const user = userEvent.setup();
    mockedStream.mockResolvedValue(undefined);
    renderChat();

    await user.click(screen.getByText('Résume les tickets bloquants'));

    expect(mockedStream).toHaveBeenCalledWith(
      'Résume les tickets bloquants',
      undefined,
      expect.anything(),
    );
  });

  it('disables the send button while empty and enables it once text is typed', async () => {
    const user = userEvent.setup();
    renderChat();

    const sendButton = screen.getByTitle('Envoyer');
    expect(sendButton).toBeDisabled();

    await user.type(screen.getByPlaceholderText('Écrivez votre question...'), 'Bonjour');
    expect(sendButton).toBeEnabled();
  });

  it('ignores a blank/whitespace-only message', async () => {
    const user = userEvent.setup();
    renderChat();

    await user.type(screen.getByPlaceholderText('Écrivez votre question...'), '   ');
    await user.keyboard('{Enter}');

    expect(mockedStream).not.toHaveBeenCalled();
  });

  it('calls onExchangeComplete once the stream finishes successfully', async () => {
    const user = userEvent.setup();
    mockedStream.mockResolvedValue(undefined);
    const { onExchangeComplete } = renderChat();

    await user.type(screen.getByPlaceholderText('Écrivez votre question...'), 'Bonjour');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(onExchangeComplete).toHaveBeenCalledTimes(1));
  });
});

describe('CopilotChat — error handling', () => {
  it('shows the CopilotApiError message when the stream fails before any delta arrives', async () => {
    const user = userEvent.setup();
    mockedStream.mockRejectedValue(new CopilotApiError('Limite quotidienne atteinte.', 429));
    renderChat();

    await user.type(screen.getByPlaceholderText('Écrivez votre question...'), 'Bonjour');
    await user.keyboard('{Enter}');

    expect(await screen.findByText('Limite quotidienne atteinte.')).toBeInTheDocument();
  });

  it('shows a generic error message for a non-CopilotApiError failure', async () => {
    const user = userEvent.setup();
    mockedStream.mockRejectedValue(new Error('boom'));
    renderChat();

    await user.type(screen.getByPlaceholderText('Écrivez votre question...'), 'Bonjour');
    await user.keyboard('{Enter}');

    expect(
      await screen.findByText('Le copilote a rencontré une erreur. Merci de réessayer.'),
    ).toBeInTheDocument();
  });

  it('replaces the partially streamed assistant message when an error arrives mid-stream', async () => {
    const user = userEvent.setup();
    mockedStream.mockImplementation(async (_message, _conversationId, { onDelta }) => {
      onDelta('Début de rép');
      throw new CopilotApiError('Le copilote a rencontré une erreur. Merci de réessayer.', 500);
    });
    renderChat();

    await user.type(screen.getByPlaceholderText('Écrivez votre question...'), 'Bonjour');
    await user.keyboard('{Enter}');

    await waitFor(() =>
      expect(
        screen.getByText('Le copilote a rencontré une erreur. Merci de réessayer.'),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText('Début de rép')).not.toBeInTheDocument();
  });
});
