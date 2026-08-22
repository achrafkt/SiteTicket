import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { makePerson, makeTicket } from '@/test-utils/fixtures';
import type { Notification } from '@/types/notification';
import type { Project, Ticket, TicketStatus, TicketType } from '@/types/ticket';

// This file exercises the ~30 async actions of the ticket store. The
// pure `filterTicketsByView` helper is already covered in
// ticket-store.filter-view.spec.ts and is left untouched here.
//
// Strategy: mock the network layer (`@/lib/tickets-api`,
// `@/lib/notifications-api`) AND the mapper layer (`@/lib/ticket-mapper`,
// `@/lib/notification-mapper`) with identity functions. That way the
// "API payloads" resolved by the mocked network calls can just be
// well-formed domain fixtures (Ticket/Person/...), and mapTicket(x) === x,
// so tests stay readable without hand-building snake_case API shapes.

vi.mock('@/lib/current-user', () => ({
  getStoredUser: () => null,
}));

vi.mock('@/lib/ticket-mapper', () => ({
  mapAttachment: (value: unknown) => value,
  mapComment: (value: unknown) => value,
  mapLinkedTicket: (value: unknown) => value,
  mapPerson: (value: unknown) => value,
  mapProject: (value: unknown) => value,
  mapStatus: (value: unknown) => value,
  mapSubtask: (value: unknown) => value,
  mapTag: (value: unknown) => value,
  mapTicket: (value: unknown) => value,
  mapType: (value: unknown) => value,
}));

vi.mock('@/lib/notification-mapper', () => ({
  mapNotification: (value: unknown) => value,
}));

vi.mock('@/lib/tickets-api', () => ({
  addTicketLink: vi.fn(),
  addTicketSubtask: vi.fn(),
  addTicketTag: vi.fn(),
  createComment: vi.fn(),
  createTicket: vi.fn(),
  deleteAttachment: vi.fn(),
  deleteComment: vi.fn(),
  deleteTicket: vi.fn(),
  getAssignableUsers: vi.fn(),
  getProjects: vi.fn(),
  getTicket: vi.fn(),
  getTicketStatuses: vi.fn(),
  getTicketTypes: vi.fn(),
  getTickets: vi.fn(),
  removeTicketCustomField: vi.fn(),
  removeTicketLink: vi.fn(),
  removeTicketSubtask: vi.fn(),
  removeTicketTag: vi.fn(),
  setTicketCustomField: vi.fn(),
  updateComment: vi.fn(),
  updateTicket: vi.fn(),
  updateTicketSubtask: vi.fn(),
  uploadAttachment: vi.fn(),
}));

vi.mock('@/lib/notifications-api', () => ({
  getNotifications: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  markNotificationRead: vi.fn(),
}));

import {
  addTicketLink,
  addTicketSubtask,
  addTicketTag,
  createComment,
  createTicket as createTicketRequest,
  deleteAttachment,
  deleteComment as deleteCommentRequest,
  deleteTicket as deleteTicketRequest,
  getAssignableUsers,
  getProjects,
  getTicket,
  getTicketStatuses,
  getTicketTypes,
  getTickets,
  removeTicketCustomField,
  removeTicketLink,
  removeTicketSubtask,
  removeTicketTag,
  setTicketCustomField,
  updateComment as updateCommentRequest,
  updateTicket,
  updateTicketSubtask,
  uploadAttachment,
} from '@/lib/tickets-api';
import {
  getNotifications,
  markAllNotificationsRead as markAllNotificationsReadRequest,
  markNotificationRead as markNotificationReadRequest,
} from '@/lib/notifications-api';
import { useTicketStore } from './ticket-store';

const mockedGetTickets = vi.mocked(getTickets);
const mockedGetTicketStatuses = vi.mocked(getTicketStatuses);
const mockedGetTicketTypes = vi.mocked(getTicketTypes);
const mockedGetProjects = vi.mocked(getProjects);
const mockedGetAssignableUsers = vi.mocked(getAssignableUsers);
const mockedGetNotifications = vi.mocked(getNotifications);
const mockedGetTicket = vi.mocked(getTicket);
const mockedUpdateTicket = vi.mocked(updateTicket);
const mockedCreateTicketRequest = vi.mocked(createTicketRequest);
const mockedDeleteTicketRequest = vi.mocked(deleteTicketRequest);
const mockedCreateComment = vi.mocked(createComment);
const mockedUpdateCommentRequest = vi.mocked(updateCommentRequest);
const mockedDeleteCommentRequest = vi.mocked(deleteCommentRequest);
const mockedUploadAttachment = vi.mocked(uploadAttachment);
const mockedDeleteAttachment = vi.mocked(deleteAttachment);
const mockedAddTicketTag = vi.mocked(addTicketTag);
const mockedRemoveTicketTag = vi.mocked(removeTicketTag);
const mockedAddTicketSubtask = vi.mocked(addTicketSubtask);
const mockedUpdateTicketSubtask = vi.mocked(updateTicketSubtask);
const mockedRemoveTicketSubtask = vi.mocked(removeTicketSubtask);
const mockedAddTicketLink = vi.mocked(addTicketLink);
const mockedRemoveTicketLink = vi.mocked(removeTicketLink);
const mockedSetTicketCustomField = vi.mocked(setTicketCustomField);
const mockedRemoveTicketCustomField = vi.mocked(removeTicketCustomField);
const mockedMarkNotificationReadRequest = vi.mocked(markNotificationReadRequest);
const mockedMarkAllNotificationsReadRequest = vi.mocked(markAllNotificationsReadRequest);

const INITIAL_STATE = useTicketStore.getState();

function flushAsync() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const status1: TicketStatus = { id: 'status-new', code: 'NEW', name: 'Nouveau', sortOrder: 0, isTerminal: false };
const status2: TicketStatus = {
  id: 'status-in-progress',
  code: 'IN_PROGRESS',
  name: 'En cours',
  sortOrder: 1,
  isTerminal: false,
};
const status3: TicketStatus = {
  id: 'status-resolved',
  code: 'RESOLVED',
  name: 'Résolu',
  sortOrder: 2,
  isTerminal: true,
};
const type1: TicketType = { id: 'type-rfi', code: 'RFI', name: 'RFI', requiresApprovalChain: false };
const project1: Project = { id: 'project-1', name: 'Chantier Test', code: 'CT1' };
const notif1: Notification = {
  id: 'notif-1',
  type: 'MENTION',
  title: 'Titre',
  message: 'Message',
  createdAt: '2026-01-01T00:00:00.000Z',
  read: false,
  target: null,
};

beforeEach(() => {
  useTicketStore.setState(INITIAL_STATE, true);
  vi.clearAllMocks();
});

describe('loadInitialData', () => {
  it('charge tickets/statuses/types/projects/users/notifications avec succès (liste vide)', async () => {
    mockedGetTickets.mockResolvedValue([]);
    mockedGetTicketStatuses.mockResolvedValue([status1]);
    mockedGetTicketTypes.mockResolvedValue([type1]);
    mockedGetProjects.mockResolvedValue([project1]);
    mockedGetAssignableUsers.mockResolvedValue([makePerson({ id: 'user-1' })]);
    mockedGetNotifications.mockResolvedValue([notif1]);

    const promise = useTicketStore.getState().loadInitialData();
    expect(useTicketStore.getState().isLoading).toBe(true);
    await promise;

    const state = useTicketStore.getState();
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
    expect(state.tickets).toEqual([]);
    expect(state.statuses).toEqual([status1]);
    expect(state.types).toEqual([type1]);
    expect(state.projects).toEqual([project1]);
    expect(state.users).toEqual([makePerson({ id: 'user-1' })]);
    expect(state.notifications).toEqual([notif1]);
    expect(state.activeTicketId).toBeNull();
  });

  it('positionne activeTicketId sur le premier ticket chargé', async () => {
    const ticket = makeTicket({ id: 'ticket-load-1' });
    mockedGetTickets.mockResolvedValue([ticket] as never);
    mockedGetTicketStatuses.mockResolvedValue([]);
    mockedGetTicketTypes.mockResolvedValue([]);
    mockedGetProjects.mockResolvedValue([]);
    mockedGetAssignableUsers.mockResolvedValue([]);
    mockedGetNotifications.mockResolvedValue([]);
    // Pre-mark as loaded so the internal setActiveTicketId call does not
    // fire a real (fire-and-forget) detail fetch during this test.
    useTicketStore.setState({ detailLoadedIds: new Set([ticket.id]) });

    await useTicketStore.getState().loadInitialData();

    expect(useTicketStore.getState().activeTicketId).toBe(ticket.id);
    expect(useTicketStore.getState().tickets).toEqual([ticket]);
  });

  it('positionne error avec le message ApiError en cas d’échec', async () => {
    mockedGetTickets.mockRejectedValue(new ApiError('Erreur serveur tickets', 500));
    mockedGetTicketStatuses.mockResolvedValue([]);
    mockedGetTicketTypes.mockResolvedValue([]);
    mockedGetProjects.mockResolvedValue([]);
    mockedGetAssignableUsers.mockResolvedValue([]);
    mockedGetNotifications.mockResolvedValue([]);

    await useTicketStore.getState().loadInitialData();

    const state = useTicketStore.getState();
    expect(state.isLoading).toBe(false);
    expect(state.error).toBe('Erreur serveur tickets');
  });

  it('positionne un message générique quand l’erreur n’est pas une ApiError', async () => {
    mockedGetTickets.mockRejectedValue(new Error('network down'));
    mockedGetTicketStatuses.mockResolvedValue([]);
    mockedGetTicketTypes.mockResolvedValue([]);
    mockedGetProjects.mockResolvedValue([]);
    mockedGetAssignableUsers.mockResolvedValue([]);
    mockedGetNotifications.mockResolvedValue([]);

    await useTicketStore.getState().loadInitialData();

    expect(useTicketStore.getState().error).toBe('Impossible de charger les tickets.');
  });
});

describe('setActiveTicketId / chargement du détail', () => {
  it('charge le détail du ticket et conserve watchersCount local', async () => {
    const listTicket = makeTicket({ id: 'ticket-detail-1', watchersCount: 7, title: 'Ancien titre' });
    const detailedTicket = makeTicket({ id: 'ticket-detail-1', watchersCount: 0, title: 'Titre détaillé' });
    useTicketStore.setState({ tickets: [listTicket] });
    mockedGetTicket.mockResolvedValue(detailedTicket as never);

    useTicketStore.getState().setActiveTicketId('ticket-detail-1');
    expect(useTicketStore.getState().activeTicketId).toBe('ticket-detail-1');
    expect(useTicketStore.getState().detailLoadingId).toBe('ticket-detail-1');

    await flushAsync();

    const state = useTicketStore.getState();
    expect(state.detailLoadingId).toBeNull();
    expect(state.detailLoadedIds.has('ticket-detail-1')).toBe(true);
    expect(state.tickets[0].title).toBe('Titre détaillé');
    expect(state.tickets[0].watchersCount).toBe(7);
  });

  it('positionne detailError en cas d’échec et efface detailLoadingId', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 'ticket-detail-err' })] });
    mockedGetTicket.mockRejectedValue(new ApiError('Ticket introuvable', 404));

    useTicketStore.getState().setActiveTicketId('ticket-detail-err');
    await flushAsync();

    const state = useTicketStore.getState();
    expect(state.detailLoadingId).toBeNull();
    expect(state.detailError).toBe('Ticket introuvable');
  });

  it('ne recharge pas un ticket déjà présent dans detailLoadedIds', async () => {
    useTicketStore.setState({
      tickets: [makeTicket({ id: 'ticket-cached' })],
      detailLoadedIds: new Set(['ticket-cached']),
    });

    useTicketStore.getState().setActiveTicketId('ticket-cached');
    await flushAsync();

    expect(mockedGetTicket).not.toHaveBeenCalled();
  });
});

describe('markNotificationRead', () => {
  it('marque la notification comme lue (optimiste) et confirme via API', async () => {
    useTicketStore.setState({ notifications: [{ ...notif1, read: false }] });
    mockedMarkNotificationReadRequest.mockResolvedValue({ success: true });

    await useTicketStore.getState().markNotificationRead('notif-1');

    const state = useTicketStore.getState();
    expect(state.notifications[0].read).toBe(true);
    expect(state.notificationsError).toBeNull();
  });

  it('revient en arrière et positionne notificationsError en cas d’échec', async () => {
    useTicketStore.setState({ notifications: [{ ...notif1, read: false }] });
    mockedMarkNotificationReadRequest.mockRejectedValue(new ApiError('Notif erreur', 400));

    await useTicketStore.getState().markNotificationRead('notif-1');

    const state = useTicketStore.getState();
    expect(state.notifications[0].read).toBe(false);
    expect(state.notificationsError).toBe('Notif erreur');
  });
});

describe('markAllNotificationsRead', () => {
  it('marque toutes les notifications comme lues', async () => {
    useTicketStore.setState({
      notifications: [{ ...notif1, id: 'n1', read: false }, { ...notif1, id: 'n2', read: false }],
    });
    mockedMarkAllNotificationsReadRequest.mockResolvedValue({ success: true });

    await useTicketStore.getState().markAllNotificationsRead();

    const state = useTicketStore.getState();
    expect(state.notifications.every((n) => n.read)).toBe(true);
  });

  it('revient en arrière et positionne notificationsError en cas d’échec', async () => {
    useTicketStore.setState({ notifications: [{ ...notif1, read: false }] });
    mockedMarkAllNotificationsReadRequest.mockRejectedValue(new Error('boom'));

    await useTicketStore.getState().markAllNotificationsRead();

    const state = useTicketStore.getState();
    expect(state.notifications[0].read).toBe(false);
    expect(state.notificationsError).toBe('Impossible de marquer les notifications comme lues.');
  });
});

describe('refreshNotifications', () => {
  it('remplace la liste de notifications', async () => {
    useTicketStore.setState({ notifications: [] });
    mockedGetNotifications.mockResolvedValue([notif1]);

    await useTicketStore.getState().refreshNotifications();

    const state = useTicketStore.getState();
    expect(state.notifications).toEqual([notif1]);
    expect(state.notificationsError).toBeNull();
  });

  it('conserve la liste actuelle et positionne notificationsError en cas d’échec', async () => {
    useTicketStore.setState({ notifications: [notif1] });
    mockedGetNotifications.mockRejectedValue(new ApiError('Refresh erreur', 500));

    await useTicketStore.getState().refreshNotifications();

    const state = useTicketStore.getState();
    expect(state.notifications).toEqual([notif1]);
    expect(state.notificationsError).toBe('Refresh erreur');
  });
});

describe('updateTicketStatus', () => {
  it('ne fait rien si le statut est introuvable', async () => {
    const ticket = makeTicket({ id: 't1', statusId: 'status-new' });
    useTicketStore.setState({ tickets: [ticket], statuses: [status1] });

    await useTicketStore.getState().updateTicketStatus('t1', 'unknown-status');

    expect(mockedUpdateTicket).not.toHaveBeenCalled();
    expect(useTicketStore.getState().tickets[0].statusId).toBe('status-new');
  });

  it('met à jour le statut du ticket (cas nominal)', async () => {
    const ticket = makeTicket({ id: 't1', statusId: 'status-new', status: 'NEW' });
    useTicketStore.setState({ tickets: [ticket], statuses: [status1, status2] });
    mockedUpdateTicket.mockResolvedValue(ticket as never);

    await useTicketStore.getState().updateTicketStatus('t1', 'status-in-progress');

    const updated = useTicketStore.getState().tickets[0];
    expect(updated.statusId).toBe('status-in-progress');
    expect(updated.status).toBe('IN_PROGRESS');
    expect(updated.statusName).toBe('En cours');
    expect(useTicketStore.getState().ticketActionError).toBeNull();
    expect(mockedUpdateTicket).toHaveBeenCalledWith('t1', { statusId: 'status-in-progress' });
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    const ticket = makeTicket({ id: 't1', statusId: 'status-new', status: 'NEW' });
    useTicketStore.setState({ tickets: [ticket], statuses: [status1, status2] });
    mockedUpdateTicket.mockRejectedValue(new ApiError('Statut erreur', 400));

    await useTicketStore.getState().updateTicketStatus('t1', 'status-in-progress');

    const state = useTicketStore.getState();
    expect(state.tickets[0].statusId).toBe('status-new');
    expect(state.ticketActionError).toBe('Statut erreur');
  });
});

describe('updateTicketPriority', () => {
  it('met à jour la priorité (cas nominal)', async () => {
    const ticket = makeTicket({ id: 't1', priority: 'low' });
    useTicketStore.setState({ tickets: [ticket] });
    mockedUpdateTicket.mockResolvedValue(ticket as never);

    await useTicketStore.getState().updateTicketPriority('t1', 'critical');

    expect(useTicketStore.getState().tickets[0].priority).toBe('critical');
    expect(mockedUpdateTicket).toHaveBeenCalledWith('t1', { priority: 'critical' });
  });

  it('revient en arrière en cas d’échec', async () => {
    const ticket = makeTicket({ id: 't1', priority: 'low' });
    useTicketStore.setState({ tickets: [ticket] });
    mockedUpdateTicket.mockRejectedValue(new Error('boom'));

    await useTicketStore.getState().updateTicketPriority('t1', 'critical');

    const state = useTicketStore.getState();
    expect(state.tickets[0].priority).toBe('low');
    expect(state.ticketActionError).toBe('Impossible de mettre à jour la priorité.');
  });
});

describe('updateTicketImpact', () => {
  it('met à jour les champs d’impact (cas nominal)', async () => {
    const ticket = makeTicket({ id: 't1', costImpactAmount: null, isBlocking: false });
    useTicketStore.setState({ tickets: [ticket] });
    mockedUpdateTicket.mockResolvedValue(ticket as never);

    await useTicketStore
      .getState()
      .updateTicketImpact('t1', { costImpactAmount: 1500, isBlocking: true, externalParty: 'MOE' });

    const updated = useTicketStore.getState().tickets[0];
    expect(updated.costImpactAmount).toBe(1500);
    expect(updated.isBlocking).toBe(true);
    expect(updated.externalParty).toBe('MOE');
    expect(mockedUpdateTicket).toHaveBeenCalledWith('t1', {
      costImpactAmount: 1500,
      isBlocking: true,
      externalParty: 'MOE',
    });
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    const ticket = makeTicket({ id: 't1', costImpactAmount: null });
    useTicketStore.setState({ tickets: [ticket] });
    mockedUpdateTicket.mockRejectedValue(new ApiError('Impact erreur', 400));

    await useTicketStore.getState().updateTicketImpact('t1', { costImpactAmount: 200 });

    const state = useTicketStore.getState();
    expect(state.tickets[0].costImpactAmount).toBeNull();
    expect(state.ticketActionError).toBe('Impact erreur');
  });
});

describe('assignTicketToUser', () => {
  it('ne fait rien si le user est introuvable', async () => {
    const ticket = makeTicket({ id: 't1', assignees: [] });
    useTicketStore.setState({ tickets: [ticket], users: [] });

    await useTicketStore.getState().assignTicketToUser('t1', 'unknown-user');

    expect(mockedUpdateTicket).not.toHaveBeenCalled();
    expect(useTicketStore.getState().tickets[0].assignees).toEqual([]);
  });

  it('assigne le ticket au user (cas nominal)', async () => {
    const assignee = makePerson({ id: 'user-1' });
    const ticket = makeTicket({ id: 't1', assignees: [] });
    useTicketStore.setState({ tickets: [ticket], users: [assignee] });
    mockedUpdateTicket.mockResolvedValue(ticket as never);

    await useTicketStore.getState().assignTicketToUser('t1', 'user-1');

    expect(useTicketStore.getState().tickets[0].assignees).toEqual([assignee]);
    expect(mockedUpdateTicket).toHaveBeenCalledWith('t1', { assignedTo: 'user-1' });
  });

  it('désassigne le ticket quand userId est null', async () => {
    const assignee = makePerson({ id: 'user-1' });
    const ticket = makeTicket({ id: 't1', assignees: [assignee] });
    useTicketStore.setState({ tickets: [ticket], users: [assignee] });
    mockedUpdateTicket.mockResolvedValue(ticket as never);

    await useTicketStore.getState().assignTicketToUser('t1', null);

    expect(useTicketStore.getState().tickets[0].assignees).toEqual([]);
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    const assignee = makePerson({ id: 'user-1' });
    const ticket = makeTicket({ id: 't1', assignees: [] });
    useTicketStore.setState({ tickets: [ticket], users: [assignee] });
    mockedUpdateTicket.mockRejectedValue(new Error('boom'));

    await useTicketStore.getState().assignTicketToUser('t1', 'user-1');

    const state = useTicketStore.getState();
    expect(state.tickets[0].assignees).toEqual([]);
    expect(state.ticketActionError).toBe("Impossible d'assigner le ticket.");
  });
});

describe('addComment', () => {
  it('ajoute le commentaire au ticket (cas nominal)', async () => {
    const ticket = makeTicket({ id: 't1', messages: [] });
    useTicketStore.setState({ tickets: [ticket] });
    const comment = {
      id: 'c1',
      authorId: 'u1',
      authorName: 'A',
      authorInitials: 'A',
      authorAvatarUrl: null,
      isInternal: false,
      body: 'Bonjour',
      createdAt: '2026-01-01T00:00:00.000Z',
      editedAt: null,
      deletedAt: null,
      attachments: [],
    };
    mockedCreateComment.mockResolvedValue(comment as never);

    const promise = useTicketStore.getState().addComment('t1', 'Bonjour', false);
    expect(useTicketStore.getState().isSubmittingComment).toBe(true);
    const result = await promise;

    expect(result).toEqual(comment);
    expect(useTicketStore.getState().tickets[0].messages).toEqual([comment]);
    expect(useTicketStore.getState().isSubmittingComment).toBe(false);
  });

  it('positionne commentError et retourne null en cas d’échec', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', messages: [] })] });
    mockedCreateComment.mockRejectedValue(new ApiError('Commentaire erreur', 400));

    const result = await useTicketStore.getState().addComment('t1', 'Bonjour', false);

    expect(result).toBeNull();
    const state = useTicketStore.getState();
    expect(state.isSubmittingComment).toBe(false);
    expect(state.commentError).toBe('Commentaire erreur');
  });
});

describe('updateComment', () => {
  it('modifie le commentaire (cas nominal)', async () => {
    const original = {
      id: 'c1',
      authorId: 'u1',
      authorName: 'A',
      authorInitials: 'A',
      authorAvatarUrl: null,
      isInternal: false,
      body: 'Ancien',
      createdAt: '2026-01-01T00:00:00.000Z',
      editedAt: null,
      deletedAt: null,
      attachments: [],
    };
    const updated = { ...original, body: 'Nouveau', editedAt: '2026-01-02T00:00:00.000Z' };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', messages: [original] })] });
    mockedUpdateCommentRequest.mockResolvedValue(updated as never);

    const result = await useTicketStore.getState().updateComment('t1', 'c1', 'Nouveau');

    expect(result).toEqual(updated);
    expect(useTicketStore.getState().tickets[0].messages[0].body).toBe('Nouveau');
    expect(useTicketStore.getState().isSubmittingComment).toBe(false);
  });

  it('positionne commentError et retourne null en cas d’échec', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', messages: [] })] });
    mockedUpdateCommentRequest.mockRejectedValue(new Error('boom'));

    const result = await useTicketStore.getState().updateComment('t1', 'c1', 'Nouveau');

    expect(result).toBeNull();
    expect(useTicketStore.getState().commentError).toBe('Impossible de modifier le commentaire.');
  });
});

describe('deleteComment', () => {
  it('marque le commentaire comme supprimé et retourne true (cas nominal)', async () => {
    const comment = {
      id: 'c1',
      authorId: 'u1',
      authorName: 'A',
      authorInitials: 'A',
      authorAvatarUrl: null,
      isInternal: false,
      body: 'Bonjour',
      createdAt: '2026-01-01T00:00:00.000Z',
      editedAt: null,
      deletedAt: null,
      attachments: [],
    };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', messages: [comment] })] });
    mockedDeleteCommentRequest.mockResolvedValue(undefined as never);

    const result = await useTicketStore.getState().deleteComment('t1', 'c1');

    expect(result).toBe(true);
    expect(useTicketStore.getState().tickets[0].messages[0].deletedAt).not.toBeNull();
  });

  it('revient en arrière, positionne commentError et retourne false en cas d’échec', async () => {
    const comment = {
      id: 'c1',
      authorId: 'u1',
      authorName: 'A',
      authorInitials: 'A',
      authorAvatarUrl: null,
      isInternal: false,
      body: 'Bonjour',
      createdAt: '2026-01-01T00:00:00.000Z',
      editedAt: null,
      deletedAt: null,
      attachments: [],
    };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', messages: [comment] })] });
    mockedDeleteCommentRequest.mockRejectedValue(new ApiError('Suppression erreur', 400));

    const result = await useTicketStore.getState().deleteComment('t1', 'c1');

    expect(result).toBe(false);
    const state = useTicketStore.getState();
    expect(state.tickets[0].messages[0].deletedAt).toBeNull();
    expect(state.commentError).toBe('Suppression erreur');
  });
});

describe('createTicket', () => {
  it('retourne null si aucun createDraftTypeId', async () => {
    useTicketStore.setState({ createDraftTypeId: null });

    const result = await useTicketStore.getState().createTicket({ projectId: 'project-1', title: 'Test' });

    expect(result).toBeNull();
    expect(mockedCreateTicketRequest).not.toHaveBeenCalled();
  });

  it('crée le ticket et ferme le panneau (cas nominal, sans statut cible)', async () => {
    const newTicket = makeTicket({ id: 'new-ticket-1', statusId: 'status-new' });
    useTicketStore.setState({
      createDraftTypeId: 'type-rfi',
      createDraftStatusId: null,
      tickets: [],
      detailLoadedIds: new Set(['new-ticket-1']),
    });
    mockedCreateTicketRequest.mockResolvedValue(newTicket as never);

    const result = await useTicketStore
      .getState()
      .createTicket({ projectId: 'project-1', title: 'Nouveau ticket' });

    expect(result).toEqual(newTicket);
    const state = useTicketStore.getState();
    expect(state.tickets).toEqual([newTicket]);
    expect(state.isCreatingTicket).toBe(false);
    expect(state.isCreatePanelOpen).toBe(false);
    expect(state.createDraftTypeId).toBeNull();
    expect(state.activeTicketId).toBe('new-ticket-1');
    expect(mockedUpdateTicket).not.toHaveBeenCalled();
  });

  it('patch le statut cible après création si différent du statut par défaut', async () => {
    const newTicket = makeTicket({ id: 'new-ticket-2', statusId: 'status-new', status: 'NEW' });
    useTicketStore.setState({
      createDraftTypeId: 'type-rfi',
      createDraftStatusId: 'status-in-progress',
      statuses: [status1, status2],
      tickets: [],
      detailLoadedIds: new Set(['new-ticket-2']),
    });
    mockedCreateTicketRequest.mockResolvedValue(newTicket as never);
    mockedUpdateTicket.mockResolvedValue(newTicket as never);

    await useTicketStore.getState().createTicket({ projectId: 'project-1', title: 'Nouveau ticket' });

    expect(mockedUpdateTicket).toHaveBeenCalledWith('new-ticket-2', { statusId: 'status-in-progress' });
    expect(useTicketStore.getState().tickets[0].statusId).toBe('status-in-progress');
  });

  it('positionne createTicketError et retourne null en cas d’échec', async () => {
    useTicketStore.setState({ createDraftTypeId: 'type-rfi', createDraftStatusId: 'status-x' });
    mockedCreateTicketRequest.mockRejectedValue(new ApiError('Création erreur', 400));

    const result = await useTicketStore
      .getState()
      .createTicket({ projectId: 'project-1', title: 'Nouveau ticket' });

    expect(result).toBeNull();
    const state = useTicketStore.getState();
    expect(state.isCreatingTicket).toBe(false);
    expect(state.createDraftStatusId).toBeNull();
    expect(state.createTicketError).toBe('Création erreur');
  });
});

describe('deleteTicket', () => {
  it('supprime le ticket de la liste (cas nominal, non actif)', async () => {
    const t1 = makeTicket({ id: 't1' });
    const t2 = makeTicket({ id: 't2' });
    useTicketStore.setState({ tickets: [t1, t2], activeTicketId: 't2' });
    mockedDeleteTicketRequest.mockResolvedValue(undefined as never);

    const result = await useTicketStore.getState().deleteTicket('t1');

    expect(result).toBe(true);
    const state = useTicketStore.getState();
    expect(state.tickets).toEqual([t2]);
    expect(state.activeTicketId).toBe('t2');
  });

  it('bascule activeTicketId sur le ticket restant quand le ticket actif est supprimé', async () => {
    const t1 = makeTicket({ id: 't1' });
    const t2 = makeTicket({ id: 't2' });
    useTicketStore.setState({ tickets: [t1, t2], activeTicketId: 't1' });
    mockedDeleteTicketRequest.mockResolvedValue(undefined as never);

    await useTicketStore.getState().deleteTicket('t1');

    expect(useTicketStore.getState().activeTicketId).toBe('t2');
  });

  it('revient en arrière, positionne error et retourne false en cas d’échec', async () => {
    const t1 = makeTicket({ id: 't1' });
    useTicketStore.setState({ tickets: [t1], activeTicketId: 't1' });
    mockedDeleteTicketRequest.mockRejectedValue(new ApiError('Suppression ticket erreur', 400));

    const result = await useTicketStore.getState().deleteTicket('t1');

    expect(result).toBe(false);
    const state = useTicketStore.getState();
    expect(state.tickets).toEqual([t1]);
    expect(state.activeTicketId).toBe('t1');
    expect(state.error).toBe('Suppression ticket erreur');
  });
});

describe('uploadTicketAttachment', () => {
  const attachment = {
    id: 'a1',
    fileUrl: 'http://x/a1',
    fileName: 'file.pdf',
    fileType: 'application/pdf',
    fileSize: 100,
    uploadedAt: '2026-01-01T00:00:00.000Z',
    uploadedBy: makePerson({ id: 'u1' }),
  };
  const file = new File(['content'], 'file.pdf', { type: 'application/pdf' });

  it('ajoute la pièce jointe au ticket (sans commentId)', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', attachments: [], messages: [] })] });
    mockedUploadAttachment.mockResolvedValue(attachment as never);

    const result = await useTicketStore.getState().uploadTicketAttachment('t1', file);

    expect(result).toEqual(attachment);
    const state = useTicketStore.getState();
    expect(state.tickets[0].attachments).toEqual([attachment]);
    expect(state.isUploadingAttachment).toBe(false);
  });

  it('ajoute la pièce jointe au message concerné (avec commentId)', async () => {
    const message = {
      id: 'c1',
      authorId: 'u1',
      authorName: 'A',
      authorInitials: 'A',
      authorAvatarUrl: null,
      isInternal: false,
      body: 'Bonjour',
      createdAt: '2026-01-01T00:00:00.000Z',
      editedAt: null,
      deletedAt: null,
      attachments: [],
    };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', attachments: [], messages: [message] })] });
    mockedUploadAttachment.mockResolvedValue(attachment as never);

    await useTicketStore.getState().uploadTicketAttachment('t1', file, 'c1');

    expect(useTicketStore.getState().tickets[0].messages[0].attachments).toEqual([attachment]);
  });

  it('positionne attachmentError et retourne null en cas d’échec', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', attachments: [] })] });
    mockedUploadAttachment.mockRejectedValue(new ApiError('Upload erreur', 400));

    const result = await useTicketStore.getState().uploadTicketAttachment('t1', file);

    expect(result).toBeNull();
    const state = useTicketStore.getState();
    expect(state.isUploadingAttachment).toBe(false);
    expect(state.attachmentError).toBe('Upload erreur');
  });
});

describe('deleteTicketAttachment', () => {
  const attachment = {
    id: 'a1',
    fileUrl: 'http://x/a1',
    fileName: 'file.pdf',
    fileType: 'application/pdf',
    fileSize: 100,
    uploadedAt: '2026-01-01T00:00:00.000Z',
    uploadedBy: makePerson({ id: 'u1' }),
  };

  it('supprime la pièce jointe du ticket et des messages (cas nominal)', async () => {
    const message = {
      id: 'c1',
      authorId: 'u1',
      authorName: 'A',
      authorInitials: 'A',
      authorAvatarUrl: null,
      isInternal: false,
      body: 'Bonjour',
      createdAt: '2026-01-01T00:00:00.000Z',
      editedAt: null,
      deletedAt: null,
      attachments: [attachment],
    };
    useTicketStore.setState({
      tickets: [makeTicket({ id: 't1', attachments: [attachment], messages: [message] })],
    });
    mockedDeleteAttachment.mockResolvedValue(undefined as never);

    await useTicketStore.getState().deleteTicketAttachment('t1', 'a1');

    const state = useTicketStore.getState();
    expect(state.tickets[0].attachments).toEqual([]);
    expect(state.tickets[0].messages[0].attachments).toEqual([]);
  });

  it('revient en arrière et positionne attachmentError en cas d’échec', async () => {
    useTicketStore.setState({
      tickets: [makeTicket({ id: 't1', attachments: [attachment] })],
    });
    mockedDeleteAttachment.mockRejectedValue(new ApiError('Suppression PJ erreur', 400));

    await useTicketStore.getState().deleteTicketAttachment('t1', 'a1');

    const state = useTicketStore.getState();
    expect(state.tickets[0].attachments).toEqual([attachment]);
    expect(state.attachmentError).toBe('Suppression PJ erreur');
  });
});

describe('addTicketTag', () => {
  it('ajoute le tag au ticket (cas nominal)', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', tags: [] })] });
    const tag = { id: 'tag-1', label: 'urgent' };
    mockedAddTicketTag.mockResolvedValue(tag as never);

    await useTicketStore.getState().addTicketTag('t1', 'urgent');

    expect(useTicketStore.getState().tickets[0].tags).toEqual([tag]);
  });

  it('positionne ticketActionError en cas d’échec', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', tags: [] })] });
    mockedAddTicketTag.mockRejectedValue(new ApiError('Tag erreur', 400));

    await useTicketStore.getState().addTicketTag('t1', 'urgent');

    expect(useTicketStore.getState().ticketActionError).toBe('Tag erreur');
  });
});

describe('removeTicketTag', () => {
  it('supprime le tag du ticket (cas nominal)', async () => {
    const tag = { id: 'tag-1', label: 'urgent' };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', tags: [tag] })] });
    mockedRemoveTicketTag.mockResolvedValue(undefined as never);

    await useTicketStore.getState().removeTicketTag('t1', 'tag-1');

    expect(useTicketStore.getState().tickets[0].tags).toEqual([]);
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    const tag = { id: 'tag-1', label: 'urgent' };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', tags: [tag] })] });
    mockedRemoveTicketTag.mockRejectedValue(new Error('boom'));

    await useTicketStore.getState().removeTicketTag('t1', 'tag-1');

    const state = useTicketStore.getState();
    expect(state.tickets[0].tags).toEqual([tag]);
    expect(state.ticketActionError).toBe('Impossible de supprimer le tag.');
  });
});

describe('addTicketSubtask', () => {
  it('ajoute la sous-tâche au ticket (cas nominal)', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', subTasks: [] })] });
    const subtask = { id: 'sub-1', label: 'Étape 1', done: false };
    mockedAddTicketSubtask.mockResolvedValue(subtask as never);

    await useTicketStore.getState().addTicketSubtask('t1', 'Étape 1');

    expect(useTicketStore.getState().tickets[0].subTasks).toEqual([subtask]);
  });

  it('positionne ticketActionError en cas d’échec', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', subTasks: [] })] });
    mockedAddTicketSubtask.mockRejectedValue(new ApiError('Subtask erreur', 400));

    await useTicketStore.getState().addTicketSubtask('t1', 'Étape 1');

    expect(useTicketStore.getState().ticketActionError).toBe('Subtask erreur');
  });
});

describe('toggleTicketSubtask', () => {
  it('bascule le statut done (cas nominal)', async () => {
    const subtask = { id: 'sub-1', label: 'Étape 1', done: false };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', subTasks: [subtask] })] });
    mockedUpdateTicketSubtask.mockResolvedValue(undefined as never);

    await useTicketStore.getState().toggleTicketSubtask('t1', 'sub-1', true);

    expect(useTicketStore.getState().tickets[0].subTasks[0].done).toBe(true);
    expect(mockedUpdateTicketSubtask).toHaveBeenCalledWith('t1', 'sub-1', { done: true });
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    const subtask = { id: 'sub-1', label: 'Étape 1', done: false };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', subTasks: [subtask] })] });
    mockedUpdateTicketSubtask.mockRejectedValue(new ApiError('Toggle erreur', 400));

    await useTicketStore.getState().toggleTicketSubtask('t1', 'sub-1', true);

    const state = useTicketStore.getState();
    expect(state.tickets[0].subTasks[0].done).toBe(false);
    expect(state.ticketActionError).toBe('Toggle erreur');
  });
});

describe('removeTicketSubtask', () => {
  it('supprime la sous-tâche (cas nominal)', async () => {
    const subtask = { id: 'sub-1', label: 'Étape 1', done: false };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', subTasks: [subtask] })] });
    mockedRemoveTicketSubtask.mockResolvedValue(undefined as never);

    await useTicketStore.getState().removeTicketSubtask('t1', 'sub-1');

    expect(useTicketStore.getState().tickets[0].subTasks).toEqual([]);
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    const subtask = { id: 'sub-1', label: 'Étape 1', done: false };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', subTasks: [subtask] })] });
    mockedRemoveTicketSubtask.mockRejectedValue(new Error('boom'));

    await useTicketStore.getState().removeTicketSubtask('t1', 'sub-1');

    const state = useTicketStore.getState();
    expect(state.tickets[0].subTasks).toEqual([subtask]);
    expect(state.ticketActionError).toBe('Impossible de supprimer la sous-tâche.');
  });
});

describe('addTicketLink', () => {
  it('ajoute le lien au ticket (cas nominal)', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', links: [] })] });
    const link = { id: 't2', reference: 'T-2', title: 'Autre ticket', statusCode: 'NEW', statusName: 'Nouveau' };
    mockedAddTicketLink.mockResolvedValue(link as never);

    await useTicketStore.getState().addTicketLink('t1', 't2');

    expect(useTicketStore.getState().tickets[0].links).toEqual([link]);
  });

  it('positionne ticketActionError en cas d’échec', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', links: [] })] });
    mockedAddTicketLink.mockRejectedValue(new ApiError('Lien erreur', 400));

    await useTicketStore.getState().addTicketLink('t1', 't2');

    expect(useTicketStore.getState().ticketActionError).toBe('Lien erreur');
  });
});

describe('removeTicketLink', () => {
  it('supprime le lien (cas nominal)', async () => {
    const link = { id: 't2', reference: 'T-2', title: 'Autre ticket', statusCode: 'NEW', statusName: 'Nouveau' };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', links: [link as never] })] });
    mockedRemoveTicketLink.mockResolvedValue(undefined as never);

    await useTicketStore.getState().removeTicketLink('t1', 't2');

    expect(useTicketStore.getState().tickets[0].links).toEqual([]);
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    const link = { id: 't2', reference: 'T-2', title: 'Autre ticket', statusCode: 'NEW', statusName: 'Nouveau' };
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', links: [link as never] })] });
    mockedRemoveTicketLink.mockRejectedValue(new Error('boom'));

    await useTicketStore.getState().removeTicketLink('t1', 't2');

    const state = useTicketStore.getState();
    expect(state.tickets[0].links).toEqual([link]);
    expect(state.ticketActionError).toBe('Impossible de supprimer ce lien.');
  });
});

describe('setTicketCustomField', () => {
  it('ajoute le champ personnalisé (cas nominal)', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', customFields: {} })] });
    mockedSetTicketCustomField.mockResolvedValue(undefined as never);

    await useTicketStore.getState().setTicketCustomField('t1', 'lot', 'Lot A');

    expect(useTicketStore.getState().tickets[0].customFields).toEqual({ lot: 'Lot A' });
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', customFields: {} })] });
    mockedSetTicketCustomField.mockRejectedValue(new ApiError('Champ erreur', 400));

    await useTicketStore.getState().setTicketCustomField('t1', 'lot', 'Lot A');

    const state = useTicketStore.getState();
    expect(state.tickets[0].customFields).toEqual({});
    expect(state.ticketActionError).toBe('Champ erreur');
  });
});

describe('removeTicketCustomField', () => {
  it('supprime le champ personnalisé (cas nominal)', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', customFields: { lot: 'Lot A', trade: 'Elec' } })] });
    mockedRemoveTicketCustomField.mockResolvedValue(undefined as never);

    await useTicketStore.getState().removeTicketCustomField('t1', 'lot');

    expect(useTicketStore.getState().tickets[0].customFields).toEqual({ trade: 'Elec' });
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', customFields: { lot: 'Lot A' } })] });
    mockedRemoveTicketCustomField.mockRejectedValue(new Error('boom'));

    await useTicketStore.getState().removeTicketCustomField('t1', 'lot');

    const state = useTicketStore.getState();
    expect(state.tickets[0].customFields).toEqual({ lot: 'Lot A' });
    expect(state.ticketActionError).toBe('Impossible de supprimer ce champ.');
  });
});

describe('setTicketPlanPin', () => {
  const pin = { planId: 'plan-1', planX: 10, planY: 20, planPage: 1 };

  it('positionne le ticket sur le plan (cas nominal)', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', planId: null })] });
    mockedUpdateTicket.mockResolvedValue(undefined as never);

    await useTicketStore.getState().setTicketPlanPin('t1', pin);

    const ticket = useTicketStore.getState().tickets[0];
    expect(ticket.planId).toBe('plan-1');
    expect(ticket.planX).toBe(10);
    expect(ticket.planY).toBe(20);
    expect(ticket.planPage).toBe(1);
    expect(mockedUpdateTicket).toHaveBeenCalledWith('t1', pin);
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    useTicketStore.setState({ tickets: [makeTicket({ id: 't1', planId: null })] });
    mockedUpdateTicket.mockRejectedValue(new ApiError('Plan erreur', 400));

    await useTicketStore.getState().setTicketPlanPin('t1', pin);

    const state = useTicketStore.getState();
    expect(state.tickets[0].planId).toBeNull();
    expect(state.ticketActionError).toBe('Plan erreur');
  });
});

describe('removeTicketPlanPin', () => {
  it('retire le ticket du plan (cas nominal)', async () => {
    useTicketStore.setState({
      tickets: [makeTicket({ id: 't1', planId: 'plan-1', planX: 5, planY: 5, planPage: 1, planName: 'Plan A' })],
    });
    mockedUpdateTicket.mockResolvedValue(undefined as never);

    await useTicketStore.getState().removeTicketPlanPin('t1');

    const ticket = useTicketStore.getState().tickets[0];
    expect(ticket.planId).toBeNull();
    expect(ticket.planX).toBeNull();
    expect(ticket.planY).toBeNull();
    expect(ticket.planPage).toBeNull();
    expect(ticket.planName).toBeNull();
  });

  it('revient en arrière et positionne ticketActionError en cas d’échec', async () => {
    useTicketStore.setState({
      tickets: [makeTicket({ id: 't1', planId: 'plan-1', planX: 5, planY: 5, planPage: 1, planName: 'Plan A' })],
    });
    mockedUpdateTicket.mockRejectedValue(new Error('boom'));

    await useTicketStore.getState().removeTicketPlanPin('t1');

    const state = useTicketStore.getState();
    expect(state.tickets[0].planId).toBe('plan-1');
    expect(state.ticketActionError).toBe('Impossible de retirer ce ticket du plan.');
  });
});

describe('clearPlanFromTickets', () => {
  it('retire uniquement les tickets liés au plan donné', () => {
    const onPlan = makeTicket({ id: 't1', planId: 'plan-1', planX: 1, planY: 1, planPage: 1, planName: 'Plan A' });
    const otherPlan = makeTicket({ id: 't2', planId: 'plan-2', planX: 2, planY: 2, planPage: 1, planName: 'Plan B' });
    useTicketStore.setState({ tickets: [onPlan, otherPlan] });

    useTicketStore.getState().clearPlanFromTickets('plan-1');

    const state = useTicketStore.getState();
    expect(state.tickets[0].planId).toBeNull();
    expect(state.tickets[0].planName).toBeNull();
    expect(state.tickets[1].planId).toBe('plan-2');
  });
});

describe('actions synchrones diverses', () => {
  it('resetSession réinitialise l’état de session avec le user fourni', () => {
    const user = makePerson({ id: 'user-1' });
    useTicketStore.setState({ tickets: [makeTicket()], error: 'oops' });

    useTicketStore.getState().resetSession(user);

    const state = useTicketStore.getState();
    expect(state.currentUser).toEqual(user);
    expect(state.tickets).toEqual([]);
    expect(state.error).toBeNull();
  });

  it('setCurrentUser met à jour currentUser', () => {
    const user = makePerson({ id: 'user-2' });
    useTicketStore.getState().setCurrentUser(user);
    expect(useTicketStore.getState().currentUser).toEqual(user);
  });

  it('setActiveView met à jour activeView', () => {
    useTicketStore.getState().setActiveView('high_priority');
    expect(useTicketStore.getState().activeView).toBe('high_priority');
  });

  it('setSearchTerm met à jour searchTerm', () => {
    useTicketStore.getState().setSearchTerm('rfi');
    expect(useTicketStore.getState().searchTerm).toBe('rfi');
  });

  it('toggleKnowledgePanel bascule ou force la valeur', () => {
    useTicketStore.getState().toggleKnowledgePanel();
    expect(useTicketStore.getState().isKnowledgePanelOpen).toBe(true);
    useTicketStore.getState().toggleKnowledgePanel(false);
    expect(useTicketStore.getState().isKnowledgePanelOpen).toBe(false);
  });

  it('toggleDetailsPanel bascule ou force la valeur', () => {
    useTicketStore.setState({ isDetailsPanelOpen: true });
    useTicketStore.getState().toggleDetailsPanel();
    expect(useTicketStore.getState().isDetailsPanelOpen).toBe(false);
    useTicketStore.getState().toggleDetailsPanel(true);
    expect(useTicketStore.getState().isDetailsPanelOpen).toBe(true);
  });

  it('setViewsSidebarWidth borne la largeur entre min et max', () => {
    useTicketStore.getState().setViewsSidebarWidth(1000);
    expect(useTicketStore.getState().viewsSidebarWidth).toBe(360);
    useTicketStore.getState().setViewsSidebarWidth(0);
    expect(useTicketStore.getState().viewsSidebarWidth).toBe(64);
  });

  it('setCompactView met à jour compactView et persiste en localStorage', () => {
    useTicketStore.getState().setCompactView(true);
    expect(useTicketStore.getState().compactView).toBe(true);
    expect(window.localStorage.getItem('site-ticket-compact-view')).toBe('1');
  });

  it('openCreateTicketPanel et closeCreateTicketPanel gèrent le brouillon de création', () => {
    useTicketStore.getState().openCreateTicketPanel('type-rfi', 'status-new', {
      projectId: 'project-1',
      planId: 'plan-1',
      planX: 1,
      planY: 1,
      planPage: 1,
    });
    let state = useTicketStore.getState();
    expect(state.isCreatePanelOpen).toBe(true);
    expect(state.createDraftTypeId).toBe('type-rfi');
    expect(state.createDraftStatusId).toBe('status-new');
    expect(state.createDraftPlanPin?.planId).toBe('plan-1');

    useTicketStore.getState().closeCreateTicketPanel();
    state = useTicketStore.getState();
    expect(state.isCreatePanelOpen).toBe(false);
    expect(state.createDraftTypeId).toBeNull();
    expect(state.createDraftPlanPin).toBeNull();
  });
});
