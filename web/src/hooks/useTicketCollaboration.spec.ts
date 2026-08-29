import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { io } from 'socket.io-client';
import { useTicketCollaboration } from './useTicketCollaboration';

vi.mock('socket.io-client', () => ({ io: vi.fn() }));

const mockedIo = vi.mocked(io);

type Handler = (payload?: unknown) => void;

function makeFakeSocket() {
  const handlers: Record<string, Handler[]> = {};
  return {
    on: vi.fn((event: string, cb: Handler) => {
      (handlers[event] ??= []).push(cb);
    }),
    emit: vi.fn(),
    disconnect: vi.fn(),
    trigger(event: string, payload?: unknown) {
      (handlers[event] ?? []).forEach((cb) => cb(payload));
    },
  };
}

const currentUser = { id: 'me', name: 'Alice Martin' };

beforeEach(() => {
  mockedIo.mockReset();
});

describe('useTicketCollaboration — connexion', () => {
  it('ouvre une connexion socket.io vers le namespace /tickets', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);

    renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    expect(mockedIo).toHaveBeenCalledWith(
      expect.stringMatching(/\/tickets$/),
      expect.objectContaining({ transports: ['websocket'], reconnectionAttempts: 3, autoConnect: true }),
    );
  });

  it('passe à connected=true sur l\'événement connect', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    expect(result.current.connected).toBe(false);
    act(() => socket.trigger('connect'));
    expect(result.current.connected).toBe(true);
  });

  it('repasse à connected=false sur disconnect', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    act(() => socket.trigger('connect'));
    act(() => socket.trigger('disconnect'));
    expect(result.current.connected).toBe(false);
  });

  it('repasse à connected=false sur connect_error', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    act(() => socket.trigger('connect'));
    act(() => socket.trigger('connect_error'));
    expect(result.current.connected).toBe(false);
  });

  it('déconnecte le socket au démontage', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { unmount } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    unmount();
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
  });
});

describe('useTicketCollaboration — édition concurrente', () => {
  it('affiche un éditeur distant sur draft:editing pour ce ticket', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    act(() =>
      socket.trigger('draft:editing', { ticketId: 'ticket-1', userId: 'user-2', userName: 'Bob Durand' }),
    );

    expect(result.current.activeEditor).toEqual({ userId: 'user-2', userName: 'Bob Durand' });
  });

  it('ignore draft:editing pour un autre ticket', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    act(() =>
      socket.trigger('draft:editing', { ticketId: 'ticket-2', userId: 'user-2', userName: 'Bob Durand' }),
    );

    expect(result.current.activeEditor).toBeNull();
  });

  it("ignore son propre événement draft:editing (écho)", () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    act(() => socket.trigger('draft:editing', { ticketId: 'ticket-1', userId: 'me', userName: 'Alice Martin' }));

    expect(result.current.activeEditor).toBeNull();
  });

  it('efface l\'éditeur distant sur draft:release pour ce ticket', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    act(() =>
      socket.trigger('draft:editing', { ticketId: 'ticket-1', userId: 'user-2', userName: 'Bob Durand' }),
    );
    act(() => socket.trigger('draft:release', { ticketId: 'ticket-1' }));

    expect(result.current.activeEditor).toBeNull();
  });

  it('ignore draft:release pour un autre ticket', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    act(() =>
      socket.trigger('draft:editing', { ticketId: 'ticket-1', userId: 'user-2', userName: 'Bob Durand' }),
    );
    act(() => socket.trigger('draft:release', { ticketId: 'ticket-2' }));

    expect(result.current.activeEditor).toEqual({ userId: 'user-2', userName: 'Bob Durand' });
  });
});

describe('useTicketCollaboration — actions', () => {
  it('announceEditing émet draft:editing avec le ticket et l\'utilisateur courants', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    act(() => result.current.announceEditing());

    expect(socket.emit).toHaveBeenCalledWith('draft:editing', {
      ticketId: 'ticket-1',
      userId: 'me',
      userName: 'Alice Martin',
    });
  });

  it('takeControl émet draft:release et efface localement l\'éditeur actif', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    act(() =>
      socket.trigger('draft:editing', { ticketId: 'ticket-1', userId: 'user-2', userName: 'Bob Durand' }),
    );
    act(() => result.current.takeControl());

    expect(socket.emit).toHaveBeenCalledWith('draft:release', { ticketId: 'ticket-1' });
    expect(result.current.activeEditor).toBeNull();
  });

  it('simulateRemoteEditor définit directement un éditeur actif', () => {
    const socket = makeFakeSocket();
    mockedIo.mockReturnValue(socket as never);
    const { result } = renderHook(() => useTicketCollaboration('ticket-1', currentUser));

    act(() => result.current.simulateRemoteEditor({ userId: 'user-3', userName: 'Carla Petit' }));

    expect(result.current.activeEditor).toEqual({ userId: 'user-3', userName: 'Carla Petit' });
  });
});
