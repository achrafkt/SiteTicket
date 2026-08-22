import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { FunctionCall } from '@google/genai';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { PrismaService } from '../prisma/prisma.service';
import { CopilotConversationsService } from './copilot-conversations.service';
import { CopilotActor, CopilotToolsService } from './copilot-tools.service';
import { CopilotService } from './copilot.service';

// getClient() only needs GoogleGenAI to be constructible — its actual
// generateContentStream API is exercised by streamReply(), which stays
// out of scope here (see the comment above).
const googleGenAICtor = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: class {
    constructor(...args: unknown[]) {
      googleGenAICtor(...args);
    }
  },
}));

// See tickets.service.spec.ts: sanitize-html's dependency htmlparser2@12 is
// ESM-only and gets pulled in transitively via CopilotToolsService ->
// TicketsService even though only checkAndConsumeQuota() is under test here.
jest.mock('../common/sanitize-comment-html', () => ({
  sanitizeCommentHtml: jest.fn((text: string) => text),
}));

// streamReply() (the SSE + Gemini tool-calling loop) is intentionally not
// covered here — it needs a mocked Express Response and a mocked Gemini
// async-iterator stream, which is a lot of scaffolding for a thin
// orchestration method whose real logic (tool dispatch, error mapping) is
// already covered in copilot-tools.service.spec.ts and toToolErrorMessage's
// callers. checkAndConsumeQuota() is self-contained business logic and is
// fully covered below.
describe('CopilotService.checkAndConsumeQuota()', () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let service: CopilotService;

  const userId = 'user-1';

  function buildService(dailyLimit = 2) {
    const config = {
      get: jest.fn((key: string) => {
        if (key === 'COPILOT_DAILY_MESSAGE_LIMIT') return String(dailyLimit);
        return undefined;
      }),
    } as never;
    const tools = {} as CopilotToolsService;
    const conversations = {} as CopilotConversationsService;

    return new CopilotService(config, prisma as unknown as PrismaService, tools, conversations);
  }

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    service = buildService();
  });

  it('resets the rolling window and allows the message when no window has started yet', async () => {
    prisma.user.findUniqueOrThrow.mockResolvedValue({
      copilot_message_count: 0,
      copilot_window_started_at: null,
    } as never);

    const allowed = await service.checkAndConsumeQuota(userId);

    expect(allowed).toBe(true);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ copilot_message_count: 1 }),
      }),
    );
  });

  it('resets the rolling window and allows the message once the 24h window has expired', async () => {
    const expiredWindowStart = new Date(Date.now() - 25 * 60 * 60 * 1000);
    prisma.user.findUniqueOrThrow.mockResolvedValue({
      copilot_message_count: 2,
      copilot_window_started_at: expiredWindowStart,
    } as never);

    const allowed = await service.checkAndConsumeQuota(userId);

    expect(allowed).toBe(true);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ copilot_message_count: 1 }),
      }),
    );
  });

  it('increments the counter and allows the message when still under the daily limit', async () => {
    prisma.user.findUniqueOrThrow.mockResolvedValue({
      copilot_message_count: 1,
      copilot_window_started_at: new Date(),
    } as never);

    const allowed = await service.checkAndConsumeQuota(userId);

    expect(allowed).toBe(true);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { copilot_message_count: { increment: 1 } },
      }),
    );
  });

  it('refuses the message without incrementing once the daily limit is reached', async () => {
    prisma.user.findUniqueOrThrow.mockResolvedValue({
      copilot_message_count: 2,
      copilot_window_started_at: new Date(),
    } as never);

    const allowed = await service.checkAndConsumeQuota(userId);

    expect(allowed).toBe(false);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

// getClient() and runTool() are private, but both are self-contained pieces
// of orchestration logic (API-key guard / client memoization, and tool
// dispatch + error-message sanitization) that don't need the SSE/streaming
// scaffolding streamReply() would require. Accessed via bracket notation
// (a standard way to unit-test a private method without changing its
// visibility) rather than only indirectly through streamReply().
describe('CopilotService.getClient()', () => {
  function buildService(apiKey: string | undefined) {
    const config = {
      get: jest.fn((key: string) => {
        if (key === 'GEMINI_API_KEY') return apiKey;
        if (key === 'COPILOT_DAILY_MESSAGE_LIMIT') return '30';
        return undefined;
      }),
    } as never;
    const prisma = {} as PrismaService;
    const tools = {} as CopilotToolsService;
    const conversations = {} as CopilotConversationsService;

    return new CopilotService(config, prisma, tools, conversations);
  }

  beforeEach(() => {
    googleGenAICtor.mockClear();
  });

  it('throws when GEMINI_API_KEY is not configured', () => {
    const service = buildService(undefined);

    expect(() => (service as any).getClient()).toThrow(
      "GEMINI_API_KEY n'est pas configurée sur le serveur.",
    );
    expect(googleGenAICtor).not.toHaveBeenCalled();
  });

  it('constructs a GoogleGenAI client with the configured api key', () => {
    const service = buildService('gemini-key');

    const client = (service as any).getClient();

    expect(client).toBeInstanceOf(Object);
    expect(googleGenAICtor).toHaveBeenCalledWith({ apiKey: 'gemini-key' });
  });

  it('memoizes the client across calls instead of reconstructing it', () => {
    const service = buildService('gemini-key');

    const first = (service as any).getClient();
    const second = (service as any).getClient();

    expect(second).toBe(first);
    expect(googleGenAICtor).toHaveBeenCalledTimes(1);
  });
});

describe('CopilotService.runTool()', () => {
  let tools: jest.Mocked<CopilotToolsService>;
  let service: CopilotService;

  const actor: CopilotActor = { id: 'user-1', role: 'qse' as never };

  beforeEach(() => {
    const config = { get: jest.fn(() => undefined) } as never;
    const prisma = {} as PrismaService;
    tools = { execute: jest.fn() } as unknown as jest.Mocked<CopilotToolsService>;
    const conversations = {} as CopilotConversationsService;

    service = new CopilotService(config, prisma, tools, conversations);
  });

  function buildCall(overrides: Partial<FunctionCall> = {}): FunctionCall {
    return { name: 'search_tickets', id: 'call-1', args: {}, ...overrides };
  }

  it('returns a functionResponse part with the tool output on success', async () => {
    tools.execute.mockResolvedValue({ tickets: [] });

    const part = await (service as any).runTool(buildCall(), actor);

    expect(tools.execute).toHaveBeenCalledWith('search_tickets', {}, actor);
    expect(part).toEqual({
      functionResponse: {
        name: 'search_tickets',
        id: 'call-1',
        response: { output: { tickets: [] } },
      },
    });
  });

  it('defaults to an empty tool name and args when the call has none', async () => {
    tools.execute.mockResolvedValue('ok');

    await (service as any).runTool(
      { id: 'call-2' } as FunctionCall,
      actor,
    );

    expect(tools.execute).toHaveBeenCalledWith('', {}, actor);
  });

  it('surfaces a ForbiddenException message from a scoped service as-is', async () => {
    tools.execute.mockRejectedValue(
      new ForbiddenException("Vous n'avez pas accès à ce chantier."),
    );

    const part = await (service as any).runTool(buildCall(), actor);

    expect(part).toEqual({
      functionResponse: {
        name: 'search_tickets',
        id: 'call-1',
        response: { error: "Vous n'avez pas accès à ce chantier." },
      },
    });
  });

  it('surfaces a NotFoundException message from a scoped service as-is', async () => {
    tools.execute.mockRejectedValue(new NotFoundException('Chantier introuvable.'));

    const part = await (service as any).runTool(buildCall(), actor);

    expect((part as any).functionResponse.response).toEqual({
      error: 'Chantier introuvable.',
    });
  });

  it('replaces any other error with a generic message so internals never leak', async () => {
    tools.execute.mockRejectedValue(new Error('connection refused: 10.0.0.5:5432'));

    const part = await (service as any).runTool(buildCall(), actor);

    expect((part as any).functionResponse.response).toEqual({
      error: 'Une erreur est survenue lors de l\'exécution de cet outil.',
    });
  });
});
