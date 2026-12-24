import { describe, expect, it, vi } from 'vitest';

import type { BrowserRunOutcome } from '../../../agents/chat.types';
import type { BrowserBroker } from '../../../agents/services/browser.broker';
import type { BrowserOp } from '../../../browser/browser.types';
import type { McpCallContext } from '../../mcp.types';
import { BrowserWaitForTool } from './browser-wait-for.tool';

function setup(ceilingMs: number | null) {
  const run = vi.fn(
    async (
      _runId: string,
      _memberId: string,
      _op: BrowserOp,
    ): Promise<BrowserRunOutcome> => ({
      status: 'done',
      text: 'Not met after 48.0 s: the text "x" was not on the page.',
      tab: 't1',
    }),
  );
  const tool = new BrowserWaitForTool({
    canDrive: () => true,
    callCeilingMs: () => ceilingMs,
    run,
  } as unknown as BrowserBroker);
  const call = async (scriptCallId?: string) => {
    const result = await tool.call(
      tool.name,
      { tab: 't1', text: 'x', timeout_ms: 60_000 },
      {
        runId: 'r1',
        memberId: 'm1',
        conversationId: null,
        caller: 'm1',
        requestId: 1,
        remote: false,
        whileCancellable: (work) => work(new AbortController().signal),
        ...(scriptCallId === undefined ? {} : { scriptCallId }),
      } satisfies McpCallContext,
    );
    return {
      sent: run.mock.lastCall?.[2],
      text: result.content[0]!.text,
    };
  };
  return { call };
}

describe('browser_wait_for', () => {
  it('marks a wait the user’s Stop ended, so nothing tells the agent of it later', async () => {
    const tool = new BrowserWaitForTool({
      canDrive: () => true,
      callCeilingMs: () => null,
      run: async () => ({
        status: 'failed',
        reason: 'The user stopped the turn.',
        stopped: true,
      }),
    } as unknown as BrowserBroker);

    const result = await tool.call(
      tool.name,
      { tab: 't1', text: 'x' },
      {
        runId: 'r1',
        memberId: 'm1',
        conversationId: null,
        caller: 'm1',
        requestId: 1,
        remote: false,
        whileCancellable: (work) => work(new AbortController().signal),
      },
    );

    expect(result).toMatchObject({ isError: true, endedByStop: true });
  });

  it('cuts a direct call to what its CLI holds open, and says so', async () => {
    const { sent, text } = await setup(48_000).call();

    expect(sent).toMatchObject({ kind: 'waitFor', timeoutMs: 48_000 });
    expect(text).toContain('Not met after 48.0 s');
    expect(text).toContain('The wait was limited to 48 s');
  });

  it.each([
    ['a script makes the call', 48_000, 'script-1'],
    ['the CLI holds a call long enough', 240_000, undefined],
    ['nothing bounds the CLI', null, undefined],
  ])('waits the whole time when %s', async (_case, ceiling, scriptCallId) => {
    const { sent, text } = await setup(ceiling).call(scriptCallId);

    expect(sent).toMatchObject({ timeoutMs: 60_000 });
    expect(text).not.toContain('limited to');
  });
});
