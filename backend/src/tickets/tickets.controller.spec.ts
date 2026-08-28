import { RoleCode } from '@prisma/client';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';

// See tickets.service.spec.ts: sanitize-html's dependency htmlparser2@12 is
// ESM-only and gets pulled in transitively via TicketsService, even though
// this suite only exercises the controller's pure delegation.
jest.mock('../common/sanitize-comment-html', () => ({
  sanitizeCommentHtml: jest.fn((text: string) => text),
}));

// Thin delegation layer: each handler just forwards to TicketsService with a
// TicketActor built from the authenticated user. These tests verify the
// wiring (correct service method, correct argument shape/order) rather than
// any business logic, which already lives in tickets.service.spec.ts.
describe('TicketsController', () => {
  let service: jest.Mocked<TicketsService>;
  let controller: TicketsController;

  const user: AuthenticatedUser = {
    sub: 'user-1',
    email: 'user@example.com',
    role: RoleCode.qse,
  };
  const expectedActor = { id: 'user-1', role: RoleCode.qse };

  beforeEach(() => {
    service = {
      findAll: jest.fn(),
      search: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      addComment: jest.fn(),
      updateComment: jest.fn(),
      removeComment: jest.fn(),
      addTag: jest.fn(),
      removeTag: jest.fn(),
      addSubtask: jest.fn(),
      updateSubtask: jest.fn(),
      removeSubtask: jest.fn(),
      addLink: jest.fn(),
      removeLink: jest.fn(),
      setCustomField: jest.fn(),
      removeCustomField: jest.fn(),
    } as unknown as jest.Mocked<TicketsService>;

    controller = new TicketsController(service);
  });

  it('findAll delegates to the service with the built actor', async () => {
    service.findAll.mockResolvedValue(['ticket'] as never);

    const result = await controller.findAll(user);

    expect(service.findAll).toHaveBeenCalledWith(expectedActor);
    expect(result).toEqual(['ticket']);
  });

  it('search returns an empty array without calling the service for a blank query', async () => {
    const result = await controller.search('   ', user);

    expect(result).toEqual([]);
    expect(service.search).not.toHaveBeenCalled();
  });

  it('search delegates to the service with the query and actor', async () => {
    service.search.mockResolvedValue(['ticket'] as never);

    const result = await controller.search('fuite', user);

    expect(service.search).toHaveBeenCalledWith({ query: 'fuite', limit: 5 }, expectedActor);
    expect(result).toEqual(['ticket']);
  });

  it('findOne delegates with the ticket id and actor', async () => {
    service.findOne.mockResolvedValue({ id: 'ticket-1' } as never);

    const result = await controller.findOne('ticket-1', user);

    expect(service.findOne).toHaveBeenCalledWith('ticket-1', expectedActor);
    expect(result).toEqual({ id: 'ticket-1' });
  });

  it('create delegates with the dto and actor', async () => {
    const dto = { title: 'New ticket' } as never;
    service.create.mockResolvedValue({ id: 'ticket-1' } as never);

    const result = await controller.create(dto, user);

    expect(service.create).toHaveBeenCalledWith(dto, expectedActor);
    expect(result).toEqual({ id: 'ticket-1' });
  });

  it('update delegates with id, dto and actor', async () => {
    const dto = { status_id: 'status-2' } as never;
    service.update.mockResolvedValue({ id: 'ticket-1' } as never);

    const result = await controller.update('ticket-1', dto, user);

    expect(service.update).toHaveBeenCalledWith('ticket-1', dto, expectedActor);
    expect(result).toEqual({ id: 'ticket-1' });
  });

  it('remove delegates with id and actor', async () => {
    service.remove.mockResolvedValue(undefined as never);

    const result = await controller.remove('ticket-1', user);

    expect(service.remove).toHaveBeenCalledWith('ticket-1', expectedActor);
    expect(result).toBeUndefined();
  });

  it('addComment delegates with id, dto and actor', async () => {
    const dto = { content: 'hello' } as never;
    service.addComment.mockResolvedValue({ id: 'comment-1' } as never);

    const result = await controller.addComment('ticket-1', dto, user);

    expect(service.addComment).toHaveBeenCalledWith(
      'ticket-1',
      dto,
      expectedActor,
    );
    expect(result).toEqual({ id: 'comment-1' });
  });

  it('updateComment delegates with ticket id, comment id, dto and actor', async () => {
    const dto = { content: 'edited' } as never;
    service.updateComment.mockResolvedValue({ id: 'comment-1' } as never);

    const result = await controller.updateComment(
      'ticket-1',
      'comment-1',
      dto,
      user,
    );

    expect(service.updateComment).toHaveBeenCalledWith(
      'ticket-1',
      'comment-1',
      dto,
      expectedActor,
    );
    expect(result).toEqual({ id: 'comment-1' });
  });

  it('removeComment delegates with ticket id, comment id and actor', async () => {
    service.removeComment.mockResolvedValue(undefined as never);

    const result = await controller.removeComment(
      'ticket-1',
      'comment-1',
      user,
    );

    expect(service.removeComment).toHaveBeenCalledWith(
      'ticket-1',
      'comment-1',
      expectedActor,
    );
    expect(result).toBeUndefined();
  });

  it('addTag delegates with ticket id, dto and actor', async () => {
    const dto = { label: 'urgent' } as never;
    service.addTag.mockResolvedValue({ id: 'tag-1' } as never);

    const result = await controller.addTag('ticket-1', dto, user);

    expect(service.addTag).toHaveBeenCalledWith('ticket-1', dto, expectedActor);
    expect(result).toEqual({ id: 'tag-1' });
  });

  it('removeTag delegates with ticket id, tag id and actor', async () => {
    service.removeTag.mockResolvedValue(undefined as never);

    const result = await controller.removeTag('ticket-1', 'tag-1', user);

    expect(service.removeTag).toHaveBeenCalledWith(
      'ticket-1',
      'tag-1',
      expectedActor,
    );
    expect(result).toBeUndefined();
  });

  it('addSubtask delegates with ticket id, dto and actor', async () => {
    const dto = { title: 'Subtask' } as never;
    service.addSubtask.mockResolvedValue({ id: 'subtask-1' } as never);

    const result = await controller.addSubtask('ticket-1', dto, user);

    expect(service.addSubtask).toHaveBeenCalledWith(
      'ticket-1',
      dto,
      expectedActor,
    );
    expect(result).toEqual({ id: 'subtask-1' });
  });

  it('updateSubtask delegates with ticket id, subtask id, dto and actor', async () => {
    const dto = { done: true } as never;
    service.updateSubtask.mockResolvedValue({ id: 'subtask-1' } as never);

    const result = await controller.updateSubtask(
      'ticket-1',
      'subtask-1',
      dto,
      user,
    );

    expect(service.updateSubtask).toHaveBeenCalledWith(
      'ticket-1',
      'subtask-1',
      dto,
      expectedActor,
    );
    expect(result).toEqual({ id: 'subtask-1' });
  });

  it('removeSubtask delegates with ticket id, subtask id and actor', async () => {
    service.removeSubtask.mockResolvedValue(undefined as never);

    const result = await controller.removeSubtask(
      'ticket-1',
      'subtask-1',
      user,
    );

    expect(service.removeSubtask).toHaveBeenCalledWith(
      'ticket-1',
      'subtask-1',
      expectedActor,
    );
    expect(result).toBeUndefined();
  });

  it('addLink delegates with ticket id, dto and actor', async () => {
    const dto = { linkedTicketId: 'ticket-2' } as never;
    service.addLink.mockResolvedValue({ id: 'link-1' } as never);

    const result = await controller.addLink('ticket-1', dto, user);

    expect(service.addLink).toHaveBeenCalledWith(
      'ticket-1',
      dto,
      expectedActor,
    );
    expect(result).toEqual({ id: 'link-1' });
  });

  it('removeLink delegates with ticket id, linked ticket id and actor', async () => {
    service.removeLink.mockResolvedValue(undefined as never);

    const result = await controller.removeLink('ticket-1', 'ticket-2', user);

    expect(service.removeLink).toHaveBeenCalledWith(
      'ticket-1',
      'ticket-2',
      expectedActor,
    );
    expect(result).toBeUndefined();
  });

  it('setCustomField delegates with ticket id, dto and actor', async () => {
    const dto = { key: 'surface', value: '120m2' } as never;
    service.setCustomField.mockResolvedValue(undefined as never);

    const result = await controller.setCustomField('ticket-1', dto, user);

    expect(service.setCustomField).toHaveBeenCalledWith(
      'ticket-1',
      dto,
      expectedActor,
    );
    expect(result).toBeUndefined();
  });

  it('removeCustomField delegates with ticket id, key and actor', async () => {
    service.removeCustomField.mockResolvedValue(undefined as never);

    const result = await controller.removeCustomField(
      'ticket-1',
      'surface',
      user,
    );

    expect(service.removeCustomField).toHaveBeenCalledWith(
      'ticket-1',
      'surface',
      expectedActor,
    );
    expect(result).toBeUndefined();
  });
});
