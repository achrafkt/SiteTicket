import type { Response } from 'express';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { CopilotController } from './copilot.controller';
import { CopilotService } from './copilot.service';

// See tickets.service.spec.ts: sanitize-html's dependency htmlparser2@12 is
// ESM-only and gets pulled in transitively via TicketsService, which
// CopilotService imports for tool execution.
jest.mock('../common/sanitize-comment-html', () => ({
  sanitizeCommentHtml: jest.fn((text: string) => text),
}));

describe('CopilotController', () => {
  let copilotService: jest.Mocked<CopilotService>;
  let controller: CopilotController;
  let res: jest.Mocked<Response>;

  const user: AuthenticatedUser = {
    sub: 'user-1',
    email: 'user@example.com',
    role: 'chef_chantier',
  };

  beforeEach(() => {
    copilotService = {
      checkAndConsumeQuota: jest.fn(),
      streamReply: jest.fn(),
    } as unknown as jest.Mocked<CopilotService>;
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    } as unknown as jest.Mocked<Response>;

    controller = new CopilotController(copilotService);
  });

  it('responds 429 without streaming when the daily quota is exhausted', async () => {
    copilotService.checkAndConsumeQuota.mockResolvedValue(false);

    await controller.sendMessage({ message: 'Bonjour' } as never, user, res);

    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.any(String) }),
    );
    expect(copilotService.streamReply).not.toHaveBeenCalled();
  });

  it('streams the reply when the quota allows it', async () => {
    copilotService.checkAndConsumeQuota.mockResolvedValue(true);

    await controller.sendMessage(
      { message: 'Bonjour', conversationId: 'conv-1' } as never,
      user,
      res,
    );

    expect(copilotService.streamReply).toHaveBeenCalledWith(
      { id: 'user-1', role: 'chef_chantier' },
      'Bonjour',
      'conv-1',
      res,
    );
    expect(res.status).not.toHaveBeenCalled();
  });
});
