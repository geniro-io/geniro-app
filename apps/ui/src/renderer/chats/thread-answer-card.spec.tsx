// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ThreadAnswerCard } from './thread-answer-card';
import { ThreadOpenContext } from './thread-title';
import type { ToolPair } from './transcript-groups';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const ANSWERED = {
  status: 'answered',
  thread: 't1',
  runId: 'run-1',
  title: 'Retry policy',
  answer: 'Exponential',
  delivered: true,
};

function pairOf(result: string | null, isError = false): ToolPair {
  const row = (kind: string, payload: unknown) => ({
    id: kind,
    runId: 'manager',
    memberId: null,
    seq: 1,
    kind,
    role: null,
    payload,
    createdAt: '2026-12-26T10:00:00.000Z',
  });
  return {
    call: row('tool_call', {
      id: 'c1',
      name: 'mcp__geniro__answer_question',
      input: { thread: 't1' },
    }),
    result:
      result === null
        ? null
        : row('tool_result', { id: 'c1', result, isError }),
  } as ToolPair;
}

describe('ThreadAnswerCard', () => {
  let container: HTMLElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('says what was answered for the user and opens the thread it answered', () => {
    const open = vi.fn();
    act(() =>
      root.render(
        <ThreadOpenContext.Provider value={open}>
          <ThreadAnswerCard pair={pairOf(JSON.stringify(ANSWERED))} />
        </ThreadOpenContext.Provider>,
      ),
    );

    const card = container.querySelector('button')!;
    expect(card.textContent).toContain('Answered for you: Exponential');
    expect(card.textContent).toContain('Retry policy');
    act(() => card.click());
    expect(open).toHaveBeenCalledWith('run-1');
  });

  it('never says answered when nothing was sent, whether refused, failed or cut off', () => {
    const refused = JSON.stringify({
      status: 'refused',
      code: 'ASK_FIRST',
      reason: 'the user confirms it first',
    });
    for (const [pair, closed] of [
      [pairOf(`${refused}\nNothing was sent to the thread.`), false],
      [pairOf('The command center could not answer: x', true), false],
      [pairOf(null), true],
    ] as const) {
      act(() => root.render(<ThreadAnswerCard pair={pair} closed={closed} />));
      expect(container.textContent).toContain('Not answered');
      expect(container.textContent).not.toContain('for you');
    }
  });
});
