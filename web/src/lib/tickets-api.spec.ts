import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './api';
import {
  addTicketLink,
  addTicketSubtask,
  addTicketTag,
  createComment,
  createTicket,
  deleteAttachment,
  deleteComment,
  deleteTicket,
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
  searchProjects,
  searchTickets,
  setTicketCustomField,
  updateComment,
  updateTicket,
  updateTicketSubtask,
  uploadAttachment,
} from './tickets-api';

vi.mock('./api', () => ({
  apiFetch: vi.fn(),
}));

const mockedApiFetch = vi.mocked(apiFetch);

beforeEach(() => {
  mockedApiFetch.mockReset();
  mockedApiFetch.mockResolvedValue(undefined);
});

describe('tickets-api global search helpers', () => {
  it('searchTickets fetches /tickets/search with the URL-encoded query', () => {
    searchTickets('fuite toit');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/search?q=fuite%20toit');
  });

  it('searchProjects fetches /projects/search with the URL-encoded query', () => {
    searchProjects('tour nord');
    expect(mockedApiFetch).toHaveBeenCalledWith('/projects/search?q=tour%20nord');
  });
});

describe('tickets-api — listage et CRUD ticket', () => {
  it('getTickets fetches /tickets', () => {
    getTickets();
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets');
  });

  it('createTicket POSTs the payload to /tickets', () => {
    createTicket({ projectId: 'project-1', ticketTypeId: 'type-1', title: 'Fuite' });
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets', {
      method: 'POST',
      body: JSON.stringify({ projectId: 'project-1', ticketTypeId: 'type-1', title: 'Fuite' }),
    });
  });

  it('getProjects fetches /projects', () => {
    getProjects();
    expect(mockedApiFetch).toHaveBeenCalledWith('/projects');
  });

  it('getTicket fetches /tickets/:id', () => {
    getTicket('ticket-1');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1');
  });

  it('updateTicket PATCHes the payload to /tickets/:id', () => {
    updateTicket('ticket-1', { title: 'Nouveau titre' });
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1', {
      method: 'PATCH',
      body: JSON.stringify({ title: 'Nouveau titre' }),
    });
  });

  it('deleteTicket DELETEs /tickets/:id', () => {
    deleteTicket('ticket-1');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1', { method: 'DELETE' });
  });

  it('getTicketStatuses fetches /ticket-statuses', () => {
    getTicketStatuses();
    expect(mockedApiFetch).toHaveBeenCalledWith('/ticket-statuses');
  });

  it('getTicketTypes fetches /ticket-types', () => {
    getTicketTypes();
    expect(mockedApiFetch).toHaveBeenCalledWith('/ticket-types');
  });

  it('getAssignableUsers fetches /users/assignable', () => {
    getAssignableUsers();
    expect(mockedApiFetch).toHaveBeenCalledWith('/users/assignable');
  });
});

describe('tickets-api — pièces jointes', () => {
  it('uploadAttachment POSTs a FormData without commentId when not provided', () => {
    const file = new File(['x'], 'photo.png', { type: 'image/png' });
    uploadAttachment('ticket-1', file);

    const [url, init] = mockedApiFetch.mock.calls[0];
    expect(url).toBe('/tickets/ticket-1/attachments');
    expect(init?.method).toBe('POST');
    const body = init?.body as FormData;
    expect(body.get('file')).toBe(file);
    expect(body.get('commentId')).toBeNull();
  });

  it('uploadAttachment includes commentId in the FormData when provided', () => {
    const file = new File(['x'], 'photo.png', { type: 'image/png' });
    uploadAttachment('ticket-1', file, 'comment-1');

    const [, init] = mockedApiFetch.mock.calls[0];
    const body = init?.body as FormData;
    expect(body.get('commentId')).toBe('comment-1');
  });

  it('deleteAttachment DELETEs /tickets/:id/attachments/:attachmentId', () => {
    deleteAttachment('ticket-1', 'attachment-1');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/attachments/attachment-1', {
      method: 'DELETE',
    });
  });
});

describe('tickets-api — commentaires', () => {
  it('createComment POSTs commentText and isInternal', () => {
    createComment('ticket-1', 'Un commentaire', true);
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/comments', {
      method: 'POST',
      body: JSON.stringify({ commentText: 'Un commentaire', isInternal: true }),
    });
  });

  it('updateComment PATCHes the comment text', () => {
    updateComment('ticket-1', 'comment-1', 'Texte modifié');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/comments/comment-1', {
      method: 'PATCH',
      body: JSON.stringify({ commentText: 'Texte modifié' }),
    });
  });

  it('deleteComment DELETEs the comment', () => {
    deleteComment('ticket-1', 'comment-1');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/comments/comment-1', {
      method: 'DELETE',
    });
  });
});

describe('tickets-api — tags, sous-tâches et liens', () => {
  it('addTicketTag POSTs the label', () => {
    addTicketTag('ticket-1', 'Urgent');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/tags', {
      method: 'POST',
      body: JSON.stringify({ label: 'Urgent' }),
    });
  });

  it('removeTicketTag DELETEs the tag', () => {
    removeTicketTag('ticket-1', 'tag-1');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/tags/tag-1', { method: 'DELETE' });
  });

  it('addTicketSubtask POSTs the label', () => {
    addTicketSubtask('ticket-1', 'Vérifier le compteur');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/subtasks', {
      method: 'POST',
      body: JSON.stringify({ label: 'Vérifier le compteur' }),
    });
  });

  it('updateTicketSubtask PATCHes the partial payload', () => {
    updateTicketSubtask('ticket-1', 'subtask-1', { done: true });
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/subtasks/subtask-1', {
      method: 'PATCH',
      body: JSON.stringify({ done: true }),
    });
  });

  it('removeTicketSubtask DELETEs the subtask', () => {
    removeTicketSubtask('ticket-1', 'subtask-1');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/subtasks/subtask-1', { method: 'DELETE' });
  });

  it('addTicketLink POSTs the linkedTicketId', () => {
    addTicketLink('ticket-1', 'ticket-2');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/links', {
      method: 'POST',
      body: JSON.stringify({ linkedTicketId: 'ticket-2' }),
    });
  });

  it('removeTicketLink DELETEs the link', () => {
    removeTicketLink('ticket-1', 'ticket-2');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/links/ticket-2', { method: 'DELETE' });
  });
});

describe('tickets-api — champs personnalisés', () => {
  it('setTicketCustomField PUTs the key/value pair', () => {
    setTicketCustomField('ticket-1', 'lot', 'Lot 3');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/custom-fields', {
      method: 'PUT',
      body: JSON.stringify({ key: 'lot', value: 'Lot 3' }),
    });
  });

  it('removeTicketCustomField DELETEs the URL-encoded key', () => {
    removeTicketCustomField('ticket-1', 'lot n°3');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/ticket-1/custom-fields/lot%20n%C2%B03', {
      method: 'DELETE',
    });
  });
});
