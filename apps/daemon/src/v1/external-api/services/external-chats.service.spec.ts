import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { CardOrigin } from '../../agents/utils/card-origin';
import { noMachineActs } from '../../machines/__tests__/no-machine-acts';
import { ExternalChatsService } from './external-chats.service';

const RUN = '7b1ab30a-6f0c-4a8e-9f61-3f2f7ec5a001';
const answers = { answer: vi.fn(), verdict: vi.fn() };
let approvals: ApprovalRegistry;
let stored: { kind: string; payload: string }[];
let service: ExternalChatsService;

function raise(
  origin: CardOrigin,
  respond: () => boolean | Promise<void> = () => true,
): void {
  approvals.track({
    runId: RUN,
    memberId: 'agent',
    requestId: 'card',
    toolName: 'propose_plan',
    input: {},
    question: origin === 'question',
    origin,
    respond,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  approvals = new ApprovalRegistry();
  stored = [];
  service = new ExternalChatsService(
    { fork: () => ({}) } as never,
    { conversation: () => Promise.resolve({ id: RUN, teamId: null }) } as never,
    { rowsByPayloadId: () => Promise.resolve(stored) } as never,
    {} as never,
    {} as never,
    {} as never,
    approvals,
    {} as never,
    {} as never,
    answers as never,
    {
      state: () => Promise.resolve({ status: 'running', waiting: [] }),
    } as never,
    {} as never,
    noMachineActs(),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe('answering a card with an access key', () => {
  it.each([{ answer: 'yes' }, { allow: true }, { allow: false }])(
    'never reaches a card of Geniro’s own with %j, open or closed',
    async (said) => {
      raise('geniro');
      const refused = { errorCode: 'ANSWER_IN_GENIRO', statusCode: 403 };
      await expect(
        service.answer(RUN, { question: 'card', ...said }),
      ).rejects.toMatchObject(refused);

      approvals = Object.assign(approvals, { pending: new Map() });
      stored = [
        { kind: 'approval_request', payload: '{"id":"card"}' },
        { kind: 'approval_verdict', payload: '{"id":"card","allow":true}' },
      ];
      await expect(
        service.answer(RUN, { question: 'card', ...said }),
      ).rejects.toMatchObject(refused);

      expect(answers.answer).not.toHaveBeenCalled();
      expect(answers.verdict).not.toHaveBeenCalled();
    },
  );

  it('takes the same answer again before its row is written, and refuses another', async () => {
    raise('question', () => Promise.withResolvers<void>().promise);
    answers.answer.mockImplementationOnce((run, card, { text }) =>
      approvals.resolve(run, card, true, text),
    );
    vi.useFakeTimers();
    const first = service.answer(RUN, { question: 'card', answer: 'UTC' });
    await vi.advanceTimersByTimeAsync(0);
    const again = service.answer(RUN, { question: 'card', answer: 'UTC' });
    const other = service.answer(RUN, { question: 'card', answer: 'CET' });

    await expect(other).rejects.toMatchObject({
      errorCode: 'ALREADY_ANSWERED',
      statusCode: 409,
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await again).toEqual(await first);
    expect(answers.answer).toHaveBeenCalledOnce();
  });

  it('answers a question in words and a permission once, never for the session', async () => {
    raise('question');
    await service.answer(RUN, { question: 'card', answer: 'UTC' });
    expect(answers.answer).toHaveBeenCalledWith(
      RUN,
      'card',
      { text: 'UTC', images: [] },
      'remote',
    );
    approvals.sweepNode(RUN, 'agent');
    raise('cli_command');
    await service.answer(RUN, { question: 'card', allow: true });
    expect(answers.verdict).toHaveBeenCalledWith(
      RUN,
      'card',
      { allow: true },
      'remote',
    );
  });
});
