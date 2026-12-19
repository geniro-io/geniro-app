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
