import { BadRequestException } from '@nestjs/common';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { TicketAttachmentsController } from './ticket-attachments.controller';
import { TicketsService } from './tickets.service';

// See tickets.service.spec.ts: sanitize-html's dependency htmlparser2@12 is
// ESM-only and gets pulled in transitively via TicketsService, even though
// this suite only exercises the controller's pure delegation.
jest.mock('../common/sanitize-comment-html', () => ({
  sanitizeCommentHtml: jest.fn((text: string) => text),
}));

// Thin delegation layer over TicketsService's attachment methods, plus the
// controller's own guard logic (missing-file rejection on upload).
describe('TicketAttachmentsController', () => {
  let ticketsService: jest.Mocked<TicketsService>;
  let controller: TicketAttachmentsController;

  const user: AuthenticatedUser = {
    sub: 'user-1',
    email: 'user@example.com',
    role: 'chef_chantier',
  };

  beforeEach(() => {
    ticketsService = {
      addAttachment: jest.fn(),
      removeAttachment: jest.fn(),
    } as unknown as jest.Mocked<TicketsService>;

    controller = new TicketAttachmentsController(ticketsService);
  });

  it('upload rejects when no file is provided', () => {
    expect(() =>
      controller.upload('ticket-1', undefined as never, undefined, user),
    ).toThrow(BadRequestException);
    expect(ticketsService.addAttachment).not.toHaveBeenCalled();
  });

  it('upload delegates to the service when a file is provided', () => {
    const file = { buffer: Buffer.from('x'), mimetype: 'image/png' } as Express.Multer.File;
    ticketsService.addAttachment.mockReturnValue({ id: 'att-1' } as never);

    const result = controller.upload('ticket-1', file, 'comment-1', user);

    expect(ticketsService.addAttachment).toHaveBeenCalledWith(
      'ticket-1',
      file,
      'comment-1',
      'user-1',
    );
    expect(result).toEqual({ id: 'att-1' });
  });

  it('remove delegates to the service with the actor', () => {
    ticketsService.removeAttachment.mockReturnValue({ success: true } as never);

    const result = controller.remove('ticket-1', 'att-1', user);

    expect(ticketsService.removeAttachment).toHaveBeenCalledWith('ticket-1', 'att-1', {
      id: 'user-1',
      role: 'chef_chantier',
    });
    expect(result).toEqual({ success: true });
  });
});
