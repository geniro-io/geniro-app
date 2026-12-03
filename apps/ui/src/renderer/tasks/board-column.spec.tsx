// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BoardColumn, BoardColumnSkeleton } from './board-column';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

type Props = React.ComponentProps<typeof BoardColumn>;

function column(over: Partial<Props> = {}): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <BoardColumn
        status="todo"
        tasks={[]}
        selectedTaskId={null}
        draggingTaskId={null}
        isDropTarget={false}
        boardEmpty={false}
        phoneOpen={true}
        onOpenTask={vi.fn()}
        onDragStartTask={vi.fn()}
        onDragEndTask={vi.fn()}
        onDragOver={vi.fn()}
        onDragLeave={vi.fn()}
        onDrop={vi.fn()}
        onAddTask={vi.fn()}
        {...over}
      />,
    );
  });
  return container;
}

const tagOf = (el: HTMLElement): HTMLElement | null =>
  el.querySelector('[aria-label="Autopilot settings for this column"]');

describe('BoardColumn — the intake tag', () => {
  it('draws no tag on a column the autopilot does not read', () => {
    const el = column();

    expect(tagOf(el)).toBeNull();
  });

  it('tags the intake column and opens the autopilot settings when pressed', () => {
    const onOpen = vi.fn();
    const el = column({
      autopilot: { breakerOpen: false, resumesAt: null, onOpen },
    });

    expect(tagOf(el)?.textContent).toContain('Autopilot');
    act(() => {
      tagOf(el)?.click();
    });

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('says Stopped in the attention tone once the autopilot has stopped itself', () => {
    const el = column({
      autopilot: { breakerOpen: true, resumesAt: null, onOpen: vi.fn() },
    });

    const pill = el.querySelector('[data-slot="warn-pill"]');
    expect(pill?.textContent).toContain('Stopped');
    expect(pill?.className).toContain('text-attention');
  });

  it('says when the autopilot goes on after a usage limit', () => {
    const el = column({
      autopilot: {
        breakerOpen: false,
        resumesAt: 'Dec 1, 2:30 PM',
        onOpen: vi.fn(),
      },
    });

    expect(tagOf(el)?.textContent).toContain('Waits · Dec 1, 2:30 PM');
  });

  it('draws no caption line under the head, so every column head keeps one height', () => {
    const el = column({
      autopilot: { breakerOpen: false, resumesAt: null, onOpen: vi.fn() },
    });

    expect(el.textContent).not.toContain('Autopilot starts tasks here');
    expect(el.querySelector('header')?.className).toContain('h-[30px]');
  });
});

describe('BoardColumn — empty states', () => {
  it('draws a neutral drop slot in an empty column while the board holds tasks', () => {
    const el = column();

    expect(el.querySelector('[data-slot="task-drop-slot"]')?.textContent).toBe(
      'Drop here',
    );
  });

  it('on a board with no task, only the first column says how to start', () => {
    const onAddTask = vi.fn();
    const el = column({ status: 'backlog', boardEmpty: true, onAddTask });

    expect(el.textContent).toContain(
      'No tasks yet. Write the first one — a title is enough.',
    );
    expect(el.querySelector('[data-slot="task-drop-slot"]')).toBeNull();
    const add = [...el.querySelectorAll('button')].find(
      (button) => button.textContent === 'New task',
    );
    act(() => {
      add?.click();
    });

    expect(onAddTask).toHaveBeenCalledWith('backlog');
  });

  it('leaves the other columns quiet on a board with no task', () => {
    const el = column({ status: 'todo', boardEmpty: true });

    expect(el.textContent).not.toContain('No tasks yet');
    expect(el.querySelector('[data-slot="task-drop-slot"]')).toBeNull();
  });
});

describe('BoardColumn — loading more', () => {
  it('loads the next batch from a quiet button and states how many are shown', () => {
    const onLoadMore = vi.fn();
    const el = column({
      loadMore: { batchSize: 20, total: 45, onLoadMore },
    });

    const more = el.querySelector('[data-slot="task-load-more"]');
    expect(more?.textContent).toBe('Load 20 more');
    expect(el.textContent).toContain('0 of 45');
    act(() => {
      (more as HTMLElement | null)?.click();
    });

    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });
});

describe('BoardColumnSkeleton', () => {
  it('draws the head and cards of the final size, hidden from the reader', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(<BoardColumnSkeleton status="todo" cards={2} />);
    });

    expect(
      container.querySelector('section')?.getAttribute('aria-hidden'),
    ).toBe('true');
    expect(container.querySelectorAll('.h-\\[104px\\]').length).toBe(2);
  });
});
