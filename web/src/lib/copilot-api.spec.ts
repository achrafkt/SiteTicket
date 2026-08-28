import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './api';
import {
  CopilotApiError,
  deleteCopilotConversation,
  getCopilotConversation,
  listCopilotConversations,
  streamCopilotMessage,
} from './copilot-api';

vi.mock('./api', () => ({
  apiFetch: vi.fn(),
  API_URL: 'http://localhost:3001',
}));

const mockedApiFetch = vi.mocked(apiFetch);

beforeEach(() => {
  mockedApiFetch.mockReset();
  mockedApiFetch.mockResolvedValue(undefined);
});

describe('copilot-api conversation wrappers', () => {
  it('listCopilotConversations fetches /copilot/conversations', () => {
    listCopilotConversations();
    expect(mockedApiFetch).toHaveBeenCalledWith('/copilot/conversations');
  });

  it('getCopilotConversation fetches /copilot/conversations/:id', () => {
    getCopilotConversation('conv-1');
    expect(mockedApiFetch).toHaveBeenCalledWith('/copilot/conversations/conv-1');
  });

  it('deleteCopilotConversation DELETEs /copilot/conversations/:id', () => {
    deleteCopilotConversation('conv-1');
    expect(mockedApiFetch).toHaveBeenCalledWith('/copilot/conversations/conv-1', {
      method: 'DELETE',
    });
  });
});

describe('streamCopilotMessage', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  function sseReader(chunks: string[]) {
    let index = 0;
    const encoder = new TextEncoder();
    return {
      read: vi.fn(async () => {
        if (index < chunks.length) {
          return { done: false, value: encoder.encode(chunks[index++]) };
        }
        return { done: true, value: undefined };
      }),
    };
  }

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    localStorage.clear();
    // jsdom doesn't implement real navigation; stub location so the
    // handleUnauthorized() redirect assignment doesn't throw.
    delete (window as unknown as { location?: unknown }).location;
    (window as unknown as { location: { href: string } }).location = { href: '' };
  });

  it('forwards delta text and the resolved conversation id from the SSE stream', async () => {
    const body = [
      'event: conversation\ndata: {"id":"conv-1"}\n\n',
      'event: delta\ndata: {"text":"Bon"}\n\n',
      'event: delta\ndata: {"text":"jour"}\n\n',
      'event: done\ndata: {}\n\n',
    ].join('');
    fetchMock.mockResolvedValue({
      status: 200,
      ok: true,
      body: { getReader: () => sseReader([body]) },
    });

    const onDelta = vi.fn();
    const onConversationId = vi.fn();
    await streamCopilotMessage('Salut', undefined, { onDelta, onConversationId });

    expect(onConversationId).toHaveBeenCalledWith('conv-1');
    expect(onDelta).toHaveBeenNthCalledWith(1, 'Bon');
    expect(onDelta).toHaveBeenNthCalledWith(2, 'jour');
  });

  it('reassembles an SSE event split across multiple stream reads', async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      ok: true,
      body: {
        getReader: () =>
          sseReader(['event: delta\ndata: {"te', 'xt":"Bonjour"}\n\n']),
      },
    });

    const onDelta = vi.fn();
    await streamCopilotMessage('Salut', 'conv-1', { onDelta, onConversationId: vi.fn() });

    expect(onDelta).toHaveBeenCalledWith('Bonjour');
  });

  it('sends the bearer token from localStorage and the conversation id in the body', async () => {
    localStorage.setItem('site-ticket-token', 'jwt-token');
    fetchMock.mockResolvedValue({
      status: 200,
      ok: true,
      body: { getReader: () => sseReader(['event: done\ndata: {}\n\n']) },
    });

    await streamCopilotMessage('Salut', 'conv-1', {
      onDelta: vi.fn(),
      onConversationId: vi.fn(),
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3001/copilot/messages');
    expect(init.headers.Authorization).toBe('Bearer jwt-token');
    expect(JSON.parse(init.body)).toEqual({ message: 'Salut', conversationId: 'conv-1' });
  });

  it('throws and redirects to /login on a 401 response', async () => {
    localStorage.setItem('site-ticket-token', 'jwt-token');
    fetchMock.mockResolvedValue({ status: 401, ok: false });

    await expect(
      streamCopilotMessage('Salut', undefined, { onDelta: vi.fn(), onConversationId: vi.fn() }),
    ).rejects.toThrow(CopilotApiError);

    expect(localStorage.getItem('site-ticket-token')).toBeNull();
    expect(window.location.href).toBe('/login');
  });

  it('throws a 404 CopilotApiError for an unknown conversation', async () => {
    fetchMock.mockResolvedValue({ status: 404, ok: false });

    await expect(
      streamCopilotMessage('Salut', 'missing-conv', {
        onDelta: vi.fn(),
        onConversationId: vi.fn(),
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('throws a 429 CopilotApiError using the server message when the quota is exhausted', async () => {
    fetchMock.mockResolvedValue({
      status: 429,
      ok: false,
      json: () => Promise.resolve({ message: 'Trop de messages aujourd\'hui.' }),
    });

    await expect(
      streamCopilotMessage('Salut', undefined, { onDelta: vi.fn(), onConversationId: vi.fn() }),
    ).rejects.toMatchObject({ status: 429, message: "Trop de messages aujourd'hui." });
  });

  it('falls back to a generic message on 429 when the response has no JSON body', async () => {
    fetchMock.mockResolvedValue({
      status: 429,
      ok: false,
      json: () => Promise.reject(new Error('not json')),
    });

    await expect(
      streamCopilotMessage('Salut', undefined, { onDelta: vi.fn(), onConversationId: vi.fn() }),
    ).rejects.toMatchObject({ status: 429, message: 'Limite quotidienne de messages atteinte.' });
  });

  it('throws a generic CopilotApiError for any other non-ok response', async () => {
    fetchMock.mockResolvedValue({ status: 500, ok: false, body: null });

    await expect(
      streamCopilotMessage('Salut', undefined, { onDelta: vi.fn(), onConversationId: vi.fn() }),
    ).rejects.toMatchObject({ status: 500 });
  });

  it('throws a CopilotApiError when the stream itself emits an error event', async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      ok: true,
      body: {
        getReader: () =>
          sseReader(['event: error\ndata: {"message":"Le copilote a rencontré une erreur."}\n\n']),
      },
    });

    await expect(
      streamCopilotMessage('Salut', undefined, { onDelta: vi.fn(), onConversationId: vi.fn() }),
    ).rejects.toMatchObject({ message: 'Le copilote a rencontré une erreur.' });
  });
});
