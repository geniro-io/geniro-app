import { describe, expect, it, vi } from 'vitest';

import type { RunOutcomeBroker } from '../../../agents/services/run-outcome.broker';
import type { McpCallContext } from '../../mcp.types';
import { RecordOutcomeTool } from './record-outcome.tool';

const CONTEXT: McpCallContext = {
  runId: 'run-1',
  memberId: 'agent',
  conversationId: null,
  caller: 'agent',
  requestId: 1,
  remote: false,
  whileCancellable: (call) => call(new AbortController().signal),
};

function toolOver(recordThread: ReturnType<typeof vi.fn>): RecordOutcomeTool {
  return new RecordOutcomeTool({
    canUse: () => true,
    recordThread,
  } as unknown as RunOutcomeBroker);
}

describe('record_outcome with a pull request beside the outcome', () => {
  it('is refused with the pull request fields, and the pull request then records in a call of its own', async () => {
    const recordThread = vi.fn();
    const record = vi.fn().mockResolvedValue({
      status: 'recorded',
      seq: 9,
      questionsAsked: 0,
    });
    const tool = new RecordOutcomeTool({
      canUse: () => true,
      recordThread,
      record,
    } as unknown as RunOutcomeBroker);
    const pr = {
      pr_number: 12,
      pr_url: 'https://github.com/o/r/pull/12',
      draft: true,
      review_rounds: 1,
      acceptance: 'not_yet',
    };

    const refused = await tool.call(
      'record_outcome',
      { outcome: 'success', summary: 'Done.', ...pr },
      CONTEXT,
    );
    const second = await tool.call('record_outcome', pr, CONTEXT);

    expect(refused.isError).toBe(true);
    expect(recordThread).not.toHaveBeenCalled();
    expect(refused.content[0]?.text).toContain('in a second call of its own');
    expect(refused.content[0]?.text).toContain(
      '"acceptance" (accepted, changes_requested, not_yet, not_needed)',
    );
    expect(second.isError).toBe(false);
    expect(record).toHaveBeenCalledWith(
      'run-1',
      'agent',
      'agent',
      expect.objectContaining({ prNumber: 12, draft: true }),
      undefined,
    );
  });
});

describe('record_outcome with an empty main_page', () => {
  it('hands the broker the same thread outcome, with no main page, on the first send and on its repeat', async () => {
    const recordThread = vi
      .fn()
      .mockResolvedValueOnce({ status: 'recorded', seq: 7 })
      .mockResolvedValueOnce({ status: 'unchanged', seq: 7 });
    const tool = toolOver(recordThread);
    const call = {
      outcome: 'success',
      summary: 'Done.',
      needs_you: '',
      main_page: '',
    };

    const first = await tool.call('record_outcome', call, CONTEXT);
    const repeat = await tool.call('record_outcome', call, CONTEXT);

    expect(first.isError).toBe(false);
    expect(first.content[0]?.text).toBe("Recorded as the thread's outcome 7.");
    expect(repeat.isError).toBe(false);
    expect(repeat.content[0]?.text).toContain('nothing was written');
    const input = {
      kind: 'success',
      summary: 'Done.',
      needsYou: '',
      mainPage: null,
    };
    expect(recordThread).toHaveBeenNthCalledWith(
      1,
      'run-1',
      'agent',
      'agent',
      input,
      undefined,
    );
    expect(recordThread).toHaveBeenNthCalledWith(
      2,
      'run-1',
      'agent',
      'agent',
      input,
      undefined,
    );
  });

  it('hands a named page to the broker and words the receipt of one the broker ignored', async () => {
    const recordThread = vi.fn().mockResolvedValue({
      status: 'recorded',
      seq: 8,
      droppedMainPage: 'nope',
    });

    const answer = await toolOver(recordThread).call(
      'record_outcome',
      { outcome: 'success', summary: 'Done.', main_page: ' nope ' },
      CONTEXT,
    );

    expect(recordThread.mock.calls[0]?.[3]).toMatchObject({
      mainPage: 'nope',
    });
    expect(answer.content[0]?.text).toContain(
      'names no page this thread published',
    );
  });
});

describe('record_outcome with an answer beside a thread outcome', () => {
  it('marks no answer when the outcome beside it is refused', async () => {
    const recordThread = vi.fn().mockResolvedValue({
      status: 'refused',
      reason: 'Not recorded: goal g1 ("Cover the board") is still open',
    });
    const markAnswer = vi.fn();
    const tool = new RecordOutcomeTool({
      canUse: () => true,
      recordThread,
      markAnswer,
    } as unknown as RunOutcomeBroker);

    const result = await tool.call(
      'record_outcome',
      { outcome: 'success', summary: 'Done.', answer: 'final' },
      CONTEXT,
    );

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('g1');
    expect(markAnswer).not.toHaveBeenCalled();
  });
});

describe('record_outcome naming the user’s message it answers', () => {
  const call = (markAnswer: ReturnType<typeof vi.fn>) =>
    new RecordOutcomeTool({
      canUse: () => true,
      markAnswer,
    } as unknown as RunOutcomeBroker).call(
      'record_outcome',
      { answer: 'final', reply_to: 'ab12cd34' },
      CONTEXT,
    );

  it('hands the name to the mark and says where the answer shows', async () => {
    const markAnswer = vi
      .fn()
      .mockResolvedValue({ status: 'recorded', seq: 7 });
    const answer = await call(markAnswer);

    expect(markAnswer).toHaveBeenCalledWith(
      'run-1',
      'agent',
      'agent',
      'final',
      undefined,
      'ab12cd34',
    );
    expect(answer.content[0]?.text).toContain('The Manager shows it');
  });

  it('refuses a name no message gave, so the agent sends it again', async () => {
    const answer = await call(
      vi.fn().mockResolvedValue({ status: 'unknown-reply' }),
    );

    expect(answer.isError).toBe(true);
    expect(answer.content[0]?.text).toContain('nothing was marked');
  });
});
