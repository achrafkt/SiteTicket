import { describe, expect, it } from 'vitest';
import {
  mapAttachment,
  mapComment,
  mapLinkedTicket,
  mapPerson,
  mapProject,
  mapStatus,
  mapStatusHistoryEntry,
  mapSubtask,
  mapTag,
  mapTicket,
  mapType,
} from './ticket-mapper';
import type {
  ApiAttachment,
  ApiComment,
  ApiLinkedTicketRef,
  ApiProject,
  ApiStatusHistoryEntry,
  ApiSubtask,
  ApiTag,
  ApiTicket,
  ApiTicketStatus,
  ApiTicketType,
  ApiUserRef,
} from './tickets-api';

function apiUser(overrides: Partial<ApiUserRef> = {}): ApiUserRef {
  return {
    id: 'user-1',
    first_name: 'Alice',
    last_name: 'Martin',
    email: 'alice@example.com',
    avatar_url: null,
    role: { code: 'moe', name: 'MOE' },
    ...overrides,
  };
}

describe('mapPerson', () => {
  it('mappe un utilisateur avec nom complet, initiales et rôle', () => {
    expect(mapPerson(apiUser())).toEqual({
      id: 'user-1',
      name: 'Alice Martin',
      initials: 'AM',
      email: 'alice@example.com',
      avatarUrl: null,
      roleCode: 'moe',
      roleName: 'MOE',
    });
  });

  it('retombe sur roleCode/roleName null sans rôle', () => {
    const person = mapPerson(apiUser({ role: null }));
    expect(person.roleCode).toBeNull();
    expect(person.roleName).toBeNull();
  });

  it("préfixe l'URL d'avatar relative avec l'origine de l'API", () => {
    const person = mapPerson(apiUser({ avatar_url: '/uploads/avatar.png' }));
    expect(person.avatarUrl).toContain('/uploads/avatar.png');
  });
});

describe('mapAttachment', () => {
  it('mappe une pièce jointe et son auteur', () => {
    const attachment: ApiAttachment = {
      id: 'att-1',
      comment_id: null,
      file_url: '/uploads/plan.pdf',
      file_name: 'plan.pdf',
      file_type: 'application/pdf',
      file_size: 2048,
      uploaded_at: '2026-01-01T00:00:00.000Z',
      uploader: apiUser(),
    };
    const mapped = mapAttachment(attachment);
    expect(mapped.fileName).toBe('plan.pdf');
    expect(mapped.fileUrl).toContain('/uploads/plan.pdf');
    expect(mapped.uploadedBy.name).toBe('Alice Martin');
  });
});

describe('mapComment', () => {
  function apiComment(overrides: Partial<ApiComment> = {}): ApiComment {
    return {
      id: 'comment-1',
      comment_text: 'Un commentaire',
      is_internal: false,
      created_at: '2026-01-01T00:00:00.000Z',
      edited_at: null,
      deleted_at: null,
      user: apiUser(),
      ...overrides,
    };
  }

  it('mappe un commentaire avec son auteur', () => {
    const mapped = mapComment(apiComment());
    expect(mapped.authorName).toBe('Alice Martin');
    expect(mapped.authorInitials).toBe('AM');
    expect(mapped.body).toBe('Un commentaire');
    expect(mapped.attachments).toEqual([]);
  });

  it('mappe les pièces jointes du commentaire quand présentes', () => {
    const mapped = mapComment(
      apiComment({
        attachments: [
          {
            id: 'att-1',
            comment_id: 'comment-1',
            file_url: '/uploads/x.png',
            file_name: 'x.png',
            file_type: 'image/png',
            file_size: 100,
            uploaded_at: '2026-01-01T00:00:00.000Z',
            uploader: apiUser(),
          },
        ],
      }),
    );
    expect(mapped.attachments).toHaveLength(1);
  });
});

describe('mapStatusHistoryEntry', () => {
  it('mappe une transition avec statut de départ', () => {
    const entry: ApiStatusHistoryEntry = {
      id: 'hist-1',
      comment: null,
      changed_at: '2026-01-01T00:00:00.000Z',
      from_status: { id: 'status-1', code: 'NEW', name: 'Nouveau' },
      to_status: { id: 'status-2', code: 'IN_PROGRESS', name: 'En cours' },
      changed_by_user: apiUser(),
    };
    const mapped = mapStatusHistoryEntry(entry);
    expect(mapped.fromStatusCode).toBe('NEW');
    expect(mapped.toStatusCode).toBe('IN_PROGRESS');
    expect(mapped.changedBy).toBe('Alice Martin');
  });

  it('retombe sur fromStatusCode/fromStatusName null sans statut de départ', () => {
    const entry: ApiStatusHistoryEntry = {
      id: 'hist-1',
      comment: null,
      changed_at: '2026-01-01T00:00:00.000Z',
      from_status: null,
      to_status: { id: 'status-2', code: 'NEW', name: 'Nouveau' },
      changed_by_user: apiUser(),
    };
    const mapped = mapStatusHistoryEntry(entry);
    expect(mapped.fromStatusCode).toBeNull();
    expect(mapped.fromStatusName).toBeNull();
  });
});

describe('petits mappers directs', () => {
  it('mapTag mappe id et label', () => {
    const tag: ApiTag = { id: 'tag-1', label: 'Urgent' };
    expect(mapTag(tag)).toEqual({ id: 'tag-1', label: 'Urgent' });
  });

  it('mapSubtask mappe id, label et done', () => {
    const subtask: ApiSubtask = { id: 'sub-1', label: 'Vérifier', done: true };
    expect(mapSubtask(subtask)).toEqual({ id: 'sub-1', label: 'Vérifier', done: true });
  });

  it('mapLinkedTicket mappe la référence et le statut', () => {
    const link: ApiLinkedTicketRef = {
      id: 'ticket-2',
      ticket_number: 'T-42',
      title: 'Fissure',
      status: { code: 'NEW', name: 'Nouveau' },
    };
    expect(mapLinkedTicket(link)).toEqual({
      id: 'ticket-2',
      reference: 'T-42',
      title: 'Fissure',
      statusCode: 'NEW',
      statusName: 'Nouveau',
    });
  });

  it('mapStatus mappe code, ordre et caractère terminal', () => {
    const status: ApiTicketStatus = { id: 'status-1', code: 'CLOSED', name: 'Fermé', sort_order: 5, is_terminal: true };
    expect(mapStatus(status)).toEqual({ id: 'status-1', code: 'CLOSED', name: 'Fermé', sortOrder: 5, isTerminal: true });
  });

  it('mapProject mappe id, nom et code', () => {
    const project: ApiProject = { id: 'project-1', name: 'Chantier A', code: 'CA1' };
    expect(mapProject(project)).toEqual({ id: 'project-1', name: 'Chantier A', code: 'CA1' });
  });

  it("mapType mappe code, nom et exigence d'approbation", () => {
    const type: ApiTicketType = { id: 'type-1', code: 'RFI', name: 'RFI', requires_approval_chain: true };
    expect(mapType(type)).toEqual({ id: 'type-1', code: 'RFI', name: 'RFI', requiresApprovalChain: true });
  });
});

describe('mapTicket', () => {
  function apiTicket(overrides: Partial<ApiTicket> = {}): ApiTicket {
    return {
      id: 'ticket-1',
      ticket_number: 'T-1',
      title: 'Fuite au sous-sol',
      description: null,
      priority: 'medium',
      is_blocking: false,
      location_zone: null,
      trade: null,
      external_party: null,
      cost_impact_amount: null,
      schedule_impact_days: null,
      due_date: null,
      resolved_at: null,
      closed_at: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-05T00:00:00.000Z',
      plan_id: null,
      plan_x: null,
      plan_y: null,
      plan_page: null,
      plan: null,
      project: { id: 'project-1', name: 'Chantier A', code: 'CA1' },
      ticket_type: { id: 'type-1', code: 'RFI', name: 'RFI' },
      status: { id: 'status-1', code: 'NEW', name: 'Nouveau', sort_order: 0, is_terminal: false },
      created_by_user: apiUser(),
      assigned_to_user: null,
      ...overrides,
    };
  }

  it('mappe les champs de base et retombe sur des valeurs par défaut sûres', () => {
    const mapped = mapTicket(apiTicket());
    expect(mapped.reference).toBe('T-1');
    expect(mapped.description).toBe('');
    expect(mapped.assignees).toEqual([]);
    expect(mapped.tags).toEqual([]);
    expect(mapped.attachments).toEqual([]);
    expect(mapped.customFields).toEqual({});
    expect(mapped.planName).toBeNull();
  });

  it("utilise updated_at comme dernière activité sans commentaire", () => {
    const mapped = mapTicket(apiTicket({ updated_at: '2026-01-05T00:00:00.000Z' }));
    expect(mapped.lastActivityAt).toBe('2026-01-05T00:00:00.000Z');
    expect(mapped.lastActivityPreview).toBeNull();
    expect(mapped.lastActivityAuthor).toBeNull();
  });

  it('utilise le dernier commentaire comme dernière activité quand il est plus récent', () => {
    const mapped = mapTicket(
      apiTicket({
        updated_at: '2026-01-05T00:00:00.000Z',
        comments: [
          {
            id: 'comment-1',
            comment_text: 'Un commentaire',
            is_internal: false,
            created_at: '2026-01-06T00:00:00.000Z',
            edited_at: null,
            deleted_at: null,
            user: apiUser(),
          },
        ],
      }),
    );
    expect(mapped.lastActivityAt).toBe('2026-01-06T00:00:00.000Z');
    expect(mapped.lastActivityPreview).toBe('Un commentaire');
    expect(mapped.lastActivityAuthor).toBe('Alice Martin');
  });

  it('garde updated_at comme dernière activité quand le dernier commentaire est plus ancien', () => {
    const mapped = mapTicket(
      apiTicket({
        updated_at: '2026-01-05T00:00:00.000Z',
        comments: [
          {
            id: 'comment-1',
            comment_text: 'Ancien commentaire',
            is_internal: false,
            created_at: '2026-01-01T00:00:00.000Z',
            edited_at: null,
            deleted_at: null,
            user: apiUser(),
          },
        ],
      }),
    );
    expect(mapped.lastActivityAt).toBe('2026-01-05T00:00:00.000Z');
  });

  it("affiche 'Commentaire supprimé' comme aperçu quand le dernier commentaire est supprimé", () => {
    const mapped = mapTicket(
      apiTicket({
        comments: [
          {
            id: 'comment-1',
            comment_text: 'Texte original',
            is_internal: false,
            created_at: '2026-01-06T00:00:00.000Z',
            edited_at: null,
            deleted_at: '2026-01-07T00:00:00.000Z',
            user: apiUser(),
          },
        ],
      }),
    );
    expect(mapped.lastActivityPreview).toBe('Commentaire supprimé');
  });

  it("mappe l'assigné quand présent", () => {
    const mapped = mapTicket(apiTicket({ assigned_to_user: apiUser({ id: 'user-2', first_name: 'Bob', last_name: 'Durand' }) }));
    expect(mapped.assignees).toEqual([expect.objectContaining({ id: 'user-2', name: 'Bob Durand' })]);
  });

  it("convertit cost_impact_amount en nombre quand présent", () => {
    const mapped = mapTicket(apiTicket({ cost_impact_amount: '2500.5' }));
    expect(mapped.costImpactAmount).toBe(2500.5);
  });

  it('mappe le nom du plan épinglé quand présent', () => {
    const mapped = mapTicket(
      apiTicket({ plan: { id: 'plan-1', name: 'Plan RDC', discipline: null, version: null } }),
    );
    expect(mapped.planName).toBe('Plan RDC');
  });
});
