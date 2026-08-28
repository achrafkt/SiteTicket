import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { FunctionCall } from '@google/genai';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { PrismaService } from '../prisma/prisma.service';
import { CopilotConversationsService } from './copilot-conversations.service';
import { CopilotActor, CopilotToolsService } from './copilot-tools.service';
import { CopilotService } from './copilot.service';

// getClient() only needs GoogleGenAI to be constructible; streamReply()'s
// tests below additionally drive models.generateContentStream directly.
const googleGenAICtor = jest.fn();
const generateContentStreamMock = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContentStream: generateContentStreamMock };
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

// checkAndConsumeQuota() is self-contained business logic, fully covered
// below. The SSE + Gemini tool-calling loop itself is covered further down
// in the streamReply() describe block.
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

describe('CopilotService.streamReply()', () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let tools: jest.Mocked<CopilotToolsService>;
  let conversations: jest.Mocked<CopilotConversationsService>;
  let service: CopilotService;
  let res: { setHeader: jest.Mock; write: jest.Mock; end: jest.Mock };

  const actor: CopilotActor = { id: 'user-1', role: 'qse' as never };

  function asyncStreamOf(chunks: unknown[]) {
    return {
      [Symbol.asyncIterator]: async function* () {
        for (const chunk of chunks) yield chunk;
      },
    };
  }

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    const config = {
      get: jest.fn((key: string) => {
        if (key === 'GEMINI_API_KEY') return 'gemini-key';
        if (key === 'COPILOT_DAILY_MESSAGE_LIMIT') return '30';
        return undefined;
      }),
    } as never;
    tools = {
      execute: jest.fn(),
      definitions: [],
    } as unknown as jest.Mocked<CopilotToolsService>;
    conversations = {
      getOwned: jest.fn(),
      create: jest.fn(),
      appendMessage: jest.fn(),
    } as unknown as jest.Mocked<CopilotConversationsService>;
    res = { setHeader: jest.fn(), write: jest.fn(), end: jest.fn() };

    service = new CopilotService(config, prisma as unknown as PrismaService, tools, conversations);
    generateContentStreamMock.mockReset();
  });

  it('creates a new conversation, streams the reply, and saves the assistant message', async () => {
    conversations.create.mockResolvedValue({ id: 'conv-1' } as never);
    generateContentStreamMock.mockResolvedValue(
      asyncStreamOf([
        { text: 'Bonjour', candidates: [{ content: { parts: [{ text: 'Bonjour' }] } }] },
      ]),
    );

    await service.streamReply(actor, 'Salut', undefined, res as never);

    expect(conversations.create).toHaveBeenCalledWith('user-1', 'Salut');
    expect(conversations.appendMessage).toHaveBeenCalledWith('conv-1', 'user', 'Salut');
    expect(conversations.appendMessage).toHaveBeenCalledWith('conv-1', 'assistant', 'Bonjour');
    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining('event: conversation'),
    );
    expect(res.write).toHaveBeenCalledWith(expect.stringContaining('event: done'));
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('resumes an existing conversation and maps prior roles for Gemini history', async () => {
    conversations.getOwned.mockResolvedValue({
      id: 'conv-2',
      messages: [
        { role: 'user', content: 'Salut' },
        { role: 'assistant', content: 'Bonjour !' },
      ],
    } as never);
    generateContentStreamMock.mockResolvedValue(asyncStreamOf([{ text: 'Oui' }]));

    await service.streamReply(actor, 'Une autre question', 'conv-2', res as never);

    expect(conversations.getOwned).toHaveBeenCalledWith('conv-2', 'user-1');
    expect(conversations.create).not.toHaveBeenCalled();
    const call = generateContentStreamMock.mock.calls[0][0] as { contents: unknown[] };
    expect(call.contents[0]).toEqual({ role: 'user', parts: [{ text: 'Salut' }] });
    expect(call.contents[1]).toEqual({ role: 'model', parts: [{ text: 'Bonjour !' }] });
  });

  it('runs a requested tool then finishes once the model replies with text', async () => {
    conversations.create.mockResolvedValue({ id: 'conv-1' } as never);
    tools.execute.mockResolvedValue({ tickets: [] });
    generateContentStreamMock
      .mockResolvedValueOnce(
        asyncStreamOf([
          {
            candidates: [
              {
                content: {
                  parts: [{ functionCall: { name: 'search_tickets', id: 'call-1', args: {} } }],
                },
              },
            ],
          },
        ]),
      )
      .mockResolvedValueOnce(asyncStreamOf([{ text: 'Voici les tickets.' }]));

    await service.streamReply(actor, 'Cherche mes tickets', undefined, res as never);

    expect(tools.execute).toHaveBeenCalledWith('search_tickets', {}, actor);
    expect(generateContentStreamMock).toHaveBeenCalledTimes(2);
    expect(conversations.appendMessage).toHaveBeenCalledWith(
      'conv-1',
      'assistant',
      'Voici les tickets.',
    );
  });

  it('sends an error event once the tool-calling loop exceeds the iteration cap', async () => {
    conversations.create.mockResolvedValue({ id: 'conv-1' } as never);
    tools.execute.mockResolvedValue('ok');
    generateContentStreamMock.mockResolvedValue(
      asyncStreamOf([
        {
          candidates: [
            {
              content: {
                parts: [{ functionCall: { name: 'search_tickets', id: 'call-1', args: {} } }],
              },
            },
          ],
        },
      ]),
    );

    await service.streamReply(actor, 'Question sans fin', undefined, res as never);

    expect(generateContentStreamMock).toHaveBeenCalledTimes(6);
    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining("trop d'étapes"),
    );
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('sends a generic error event and ends the response when the model call fails', async () => {
    conversations.create.mockResolvedValue({ id: 'conv-1' } as never);
    generateContentStreamMock.mockRejectedValue(new Error('network down'));

    await service.streamReply(actor, 'Salut', undefined, res as never);

    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining('Le copilote a rencontré une erreur'),
    );
    expect(res.end).toHaveBeenCalledTimes(1);
  });
});
