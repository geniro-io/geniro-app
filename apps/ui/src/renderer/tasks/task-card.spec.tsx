// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { aTask } from './__tests__/fixtures';
import type { RowState } from './board-state';
import { TaskCard } from './task-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

function card(
  state: RowState | null = null,
  handlers: {
    onOpen?: (id: string) => void;
    onDragStart?: (id: string) => void;
  } = {},
): HTMLButtonElement {
  const { root, container } = openRoot();
  act(() => {
    root.render(
      <TaskCard
        task={aTask({ title: 'Wire the board' })}
        taskKey="GEN"
        state={state}
        onOpen={handlers.onOpen ?? vi.fn()}
        onDragStart={handlers.onDragStart}
      />,
    );
  });
  return container.querySelector('button')!;
}

describe('TaskCard', () => {
  it('opens its task on a press, and hands its id to a drag for the drop', () => {
    const onOpen = vi.fn();
    const onDragStart = vi.fn();
    const el = card(null, { onOpen, onDragStart });
    const setData = vi.fn();
    const drag = new Event('dragstart', { bubbles: true });
    Object.assign(drag, { dataTransfer: { setData, effectAllowed: '' } });

    act(() => {
      el.click();
      el.dispatchEvent(drag);
    });

    expect(onOpen).toHaveBeenCalledWith('t1');
    expect(onDragStart).toHaveBeenCalledWith('t1');
    expect(setData).toHaveBeenCalledWith('text/plain', 't1');
  });

  it.each<[RowState, string, string]>([
    [
      {
        kind: 'word',
        failed: false,
        action: null,
        word: 'Answer',
        text: null,
      },
      'Answer',
      'needs you: Answer',
    ],
    [
      { kind: 'cannot-start', reason: 'no agent or team' },
      'Can’t start',
      'can’t start: no agent or team',
    ],
  ])(
    'says what holds the card, on it and in its accessible name (%o)',
    (state, written, named) => {
      const el = card(state);

      expect(el.textContent).toContain(written);
      expect(el.getAttribute('aria-label')).toContain(named);
    },
  );
});
