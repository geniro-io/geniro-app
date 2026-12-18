// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { createLiveValue } from '../components/live-value';
import {
  bareThreadIdentity,
  type ThreadIdentity,
} from '../components/thread-head';
import {
  WORKING_THREADS_CEILING,
  type WorkingThread,
  WorkingThreadsCard,
  WorkingThreadsCorner,
} from './working-threads-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

const openRoot = mountRoots();

const AGENT: ThreadIdentity = {
  ...bareThreadIdentity('Export the CSV'),
  face: { kind: 'agent', icon: 'terminal', name: 'claude' },
  status: { attention: 'working', text: 'Working' },
  agentLabel: 'claude',
};

function thread(
  over: Partial<Omit<WorkingThread, 'identity'>> & {
    identity?: Partial<ThreadIdentity>;
  },
): WorkingThread {
  return {
    runId: 'run-1',
    status: 'working',
    lastMessage: null,
    lastAt: '2026-11-19T08:00:00Z',
    background: { held: false, subagents: 0, commands: 0, monitors: 0 },
    ...over,
    identity: { ...AGENT, ...over.identity },
  };
}

function render(
  threads: readonly WorkingThread[],
  options: {
    onOpenThread?: (runId: string) => void;
    size?: 'default' | 'compact';
  } = {},
): HTMLElement {
  ({ root, container } = openRoot());
  act(() => {
    root.render(
      <WorkingThreadsCard
        threads={threads}
        onOpenThread={options.onOpenThread}
        size={options.size}
      />,
    );
  });
  return container;
}

function renderCorner(threads: readonly WorkingThread[]): HTMLElement {
  ({ root, container } = openRoot());
  act(() => {
    root.render(<WorkingThreadsCorner threads={createLiveValue(threads)} />);
  });
  return container;
}

const summaryRow = (el: Element): HTMLElement =>
  slot(el, 'working-threads-tile-summary')!.parentElement!;

const slot = (el: Element, name: string): HTMLElement | null =>
  el.querySelector<HTMLElement>(`[data-slot="${name}"]`);

const trigger = (el: Element): HTMLButtonElement =>
  slot(el, 'working-threads-toggle')!.querySelector('button')!;

const rowsOf = (el: Element): HTMLElement[] =>
  Array.from(
    el.querySelectorAll<HTMLElement>('[data-slot="working-thread-row"]'),
  );

async function openPanel(el: Element): Promise<void> {
  await act(async () => {
    trigger(el).dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

async function press(target: HTMLElement): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

describe('WorkingThreadsCard', () => {
  it('keeps the 44px pill and its 12.5px words when no size is given', () => {
    const el = render([thread({})]);

    expect(summaryRow(el).className).toContain('h-[44px]');
    expect(slot(el, 'working-threads-tile-summary')!.className).toContain(
      'text-[12.5px]',
    );
  });

  it('draws the compact pill 32px high with a 24px tile and 12px words', () => {
    const el = render([thread({})], { size: 'compact' });
    const tileSized = Array.from(summaryRow(el).querySelectorAll('*')).some(
      (node) => node.classList.contains('size-[24px]'),
    );

    expect(summaryRow(el).className).toContain('h-[32px]');
    expect(summaryRow(el).className).not.toContain('h-[44px]');
    expect(slot(el, 'working-threads-tile-summary')!.className).toContain(
      'text-[12px]',
    );
    expect(tileSized).toBe(true);
  });

  it('draws the compact pill tile at the pill size, its +N badge centred under the face', () => {
    const el = render(
      [thread({}), thread({ runId: 'run-2' }), thread({ runId: 'run-3' })],
      { size: 'compact' },
    );
    const tile = slot(el, 'working-agents-tile')!;
    const more = slot(tile, 'working-agents-tile-more')!;

    expect(tile.dataset.size).toBe('pill');
    expect(more.textContent).toBe('+2');
    expect(more.className).toContain('left-1/2');
    expect(more.className).toContain('-translate-x-1/2');
  });

  it('keeps the card-size tile in the default pill', () => {
    const el = render([thread({}), thread({ runId: 'run-2' })]);

    expect(slot(el, 'working-agents-tile')!.dataset.size).toBe('card');
  });

  it('keeps the compact pill a 44px press target on a touch screen', () => {
    const el = render([thread({})], { size: 'compact' });

    expect(trigger(el).className).toContain(
      'pointer-coarse:after:-inset-y-[6px]',
    );
  });

  it('draws the manager chat corner compact', () => {
    const el = renderCorner([thread({})]);

    expect(summaryRow(el).className).toContain('h-[32px]');
  });

  const three = (): HTMLElement =>
    render([
      thread({ runId: 'a' }),
      thread({ runId: 'b' }),
      thread({ runId: 'c', status: 'monitoring' }),
      thread({ runId: 'd', status: 'waiting' }),
    ]);

  it('breaks its counts only between them, so none is torn across two lines', () => {
    const el = three();
    const summary = slot(el, 'working-threads-tile-summary')!;

    expect([...summary.children].map((part) => part.textContent)).toEqual([
      '2 working ·',
      '1 on a monitor ·',
      '1 waiting on you',
    ]);
    for (const part of summary.children) {
      expect(part.classList.contains('whitespace-nowrap')).toBe(true);
    }
    expect(summary.classList.contains('whitespace-nowrap')).toBe(false);
    expect(summary.textContent).toBe(
      '2 working · 1 on a monitor · 1 waiting on you',
    );
  });

  it('lets the pill narrow to the room it has, keeping its faces whole', () => {
    const el = three();
    const summary = slot(el, 'working-threads-tile-summary')!;
    const narrowing = [
      slot(el, 'working-threads-card')!,
      slot(el, 'working-threads-toggle')!,
      trigger(el),
      summaryRow(el),
      summary,
    ];

    for (const element of narrowing) {
      expect(element.classList.contains('min-w-0')).toBe(true);
    }
    expect(slot(el, 'working-threads-toggle')!.classList).not.toContain(
      'shrink-0',
    );
    expect(slot(el, 'working-agents-tile')!.parentElement!.classList).toContain(
      'shrink-0',
    );
  });

  it('keeps the compact pill’s counts on one line', () => {
    const el = render([thread({}), thread({ runId: 'b', status: 'waiting' })], {
      size: 'compact',
    });

    expect(slot(el, 'working-threads-tile-summary')!.classList).toContain(
      'whitespace-nowrap',
    );
  });

  it('draws nothing with no thread to list', () => {
    const el = render([]);

    expect(slot(el, 'working-threads-card')).toBeNull();
  });

  it('names the working and the waiting threads in the trigger’s label', () => {
    const el = render([
      thread({ runId: 'a' }),
      thread({ runId: 'b' }),
      thread({ runId: 'c', status: 'waiting' }),
    ]);

    expect(trigger(el).getAttribute('aria-label')).toBe(
      'Threads working · 2 working · 1 waiting on you',
    );
  });

  it("reads its counts beside the faces, as the redesign's corner pill does", () => {
    const el = render([
      thread({ runId: 'a' }),
      thread({ runId: 'b' }),
      thread({ runId: 'c', status: 'waiting' }),
    ]);

    expect(slot(el, 'working-threads-count')).toBeNull();
    expect(slot(el, 'working-threads-tile-summary')!.textContent).toBe(
      '2 working · 1 waiting on you',
    );
  });

  it('lists a thread on a monitor under its own group and names it in the summary', async () => {
    const el = render([
      thread({ runId: 'a' }),
      thread({ runId: 'b', status: 'monitoring' }),
    ]);

    expect(slot(el, 'working-threads-tile-summary')!.textContent).toBe(
      '1 working · 1 on a monitor',
    );
    await openPanel(el);

    const groups = Array.from(
      el.querySelectorAll<HTMLElement>('[data-slot="working-threads-group"]'),
    );
    expect(groups.map((group) => group.dataset.status)).toEqual([
      'working',
      'monitoring',
    ]);
    expect(groups[1]!.querySelector('h3')!.textContent).toBe('On a monitor1');
    expect(rowsOf(el).map((row) => row.dataset.run)).toEqual(['a', 'b']);
  });

  it('still draws the card for threads that are all on a monitor, not as working', () => {
    const el = render([
      thread({ runId: 'a', status: 'monitoring' }),
      thread({ runId: 'b', status: 'monitoring' }),
    ]);

    expect(slot(el, 'working-threads-card')).not.toBeNull();
    expect(slot(el, 'working-threads-tile-summary')!.textContent).toBe(
      '2 on a monitor',
    );
    expect(
      el.querySelector('[data-activity]')!.getAttribute('data-activity'),
    ).not.toBe('working');
  });

  it('leaves out the waiting count in the label when nobody waits', () => {
    const el = render([thread({ runId: 'a' }), thread({ runId: 'b' })]);

    expect(trigger(el).getAttribute('aria-label')).toBe(
      'Threads working · 2 working',
    );
  });

  it('leaves out the working count in the label when every thread waits', () => {
    const el = render([thread({ status: 'waiting' })]);

    expect(trigger(el).getAttribute('aria-label')).toBe(
      'Threads working · 1 waiting on you',
    );
  });

  it('repeats the counts in the panel head once it is open', async () => {
    const el = render([
      thread({ runId: 'a' }),
      thread({ runId: 'b', status: 'waiting' }),
    ]);

    await openPanel(el);

    expect(slot(el, 'working-threads-panel-summary')!.textContent).toBe(
      '1 working · 1 waiting on you',
    );
  });

  it('lists the threads waiting on the user first, then the working ones, each group under its name and count', async () => {
    const el = render([
      thread({ runId: 'a' }),
      thread({ runId: 'b', status: 'waiting' }),
      thread({ runId: 'c' }),
    ]);

    await openPanel(el);

    const groups = Array.from(
      el.querySelectorAll<HTMLElement>('[data-slot="working-threads-group"]'),
    );
    expect(groups.map((group) => group.dataset.status)).toEqual([
      'waiting',
      'working',
    ]);
    expect(groups[0]!.querySelector('h3')!.textContent).toBe('Waiting on you1');
    expect(groups[1]!.querySelector('h3')!.textContent).toBe('Working2');
    expect(rowsOf(el).map((row) => row.dataset.run)).toEqual(['b', 'a', 'c']);
  });

  it('draws no Waiting on you group when nobody waits', async () => {
    const el = render([thread({ runId: 'a' }), thread({ runId: 'b' })]);

    await openPanel(el);

    const groups = Array.from(
      el.querySelectorAll<HTMLElement>('[data-slot="working-threads-group"]'),
    );
    expect(groups.map((group) => group.dataset.status)).toEqual(['working']);
  });

  it('heads each row as the thread’s node on the graph: face, title, pull request, status, agent, board card and project in colour', async () => {
    const el = render([
      thread({
        runId: 'a',
        identity: {
          title: 'Export the CSV',
          pullRequest: { number: 146, state: 'open', url: null },
          boardCard: { identifier: 'PRI-10', title: 'Export', status: 'todo' },
          project: 'Geniro',
          projectColor: 'teal',
        },
      }),
    ]);

    await openPanel(el);

    const row = rowsOf(el)[0]!;
    expect(slot(row, 'working-thread-face')!.dataset.face).toBe('agent');
    expect(slot(row, 'working-thread-title')!.textContent).toBe(
      'Export the CSV',
    );
    expect(slot(row, 'working-thread-pull-request')!.textContent).toContain(
      `#${146}`,
    );
    expect(slot(row, 'working-thread-status')!.textContent).toBe('Working');
    expect(slot(row, 'working-thread-agent')!.textContent).toBe('claude');
    expect(slot(row, 'working-thread-board-card')!.textContent).toBe('PRI-10');
    expect(slot(row, 'working-thread-project')!.textContent).toBe('Geniro');
    expect(
      slot(row, 'working-thread-project-dot')!.getAttribute('data-color'),
    ).toBe('teal');
    expect(slot(row, 'working-thread-time')!.title).not.toBe('');
  });

  it('shows a team thread by its crew’s faces', async () => {
    const el = render([
      thread({
        runId: 'a',
        identity: {
          face: {
            kind: 'team',
            people: [
              { key: 'senior', name: 'Tony Stark', avatar: null },
              { key: 'middle', name: 'Peter Parker', avatar: null },
            ],
            total: 4,
          },
          agentLabel: 'dev-team',
          isTeam: true,
        },
      }),
    ]);

    await openPanel(el);

    const face = slot(rowsOf(el)[0]!, 'working-thread-face')!;
    expect(face.dataset.face).toBe('team');
    expect(face.getAttribute('aria-label')).toBe('4 members');
    expect(face.dataset.size).toBe('sm');
    const stack = slot(face, 'avatar-stack')!;
    expect(stack.children).toHaveLength(3);
    expect(slot(stack, 'avatar-stack-rest')!.textContent).toBe('+2');
  });

  it('keeps the face beside the title on a desktop-width window', async () => {
    const el = render([thread({ runId: 'a' })]);

    await openPanel(el);

    const row = rowsOf(el)[0]!;
    const face = slot(row, 'working-thread-face')!;
    expect(slot(row, 'working-thread-meta')!.contains(face)).toBe(false);
    expect(slot(row, 'working-thread-head')!.contains(face)).toBe(true);
  });

  describe('on a phone-width window', () => {
    beforeEach(() => {
      window.matchMedia = vi.fn(
        (query: string) =>
          ({
            matches: query === '(max-width: 639px)',
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          }) as unknown as MediaQueryList,
      );
    });

    afterEach(() => {
      Reflect.deleteProperty(window, 'matchMedia');
    });

    it('gives the title, labels and message the whole row and draws the crew on the time’s line', async () => {
      const el = render([
        thread({
          runId: 'a',
          lastMessage: 'Rebased on main',
          identity: {
            face: {
              kind: 'team',
              people: [
                { key: 'senior', name: 'Tony Stark', avatar: null },
                { key: 'middle', name: 'Peter Parker', avatar: null },
              ],
              total: 4,
            },
            agentLabel: 'dev-team',
            isTeam: true,
          },
        }),
      ]);

      await openPanel(el);

      const row = rowsOf(el)[0]!;
      const head = slot(row, 'working-thread-head')!;
      const meta = slot(row, 'working-thread-meta')!;
      const faces = row.querySelectorAll('[data-slot="working-thread-face"]');
      expect(faces).toHaveLength(1);
      expect(meta.contains(faces[0]!)).toBe(true);
      expect(meta.firstElementChild).toBe(faces[0]);
      expect(
        slot(faces[0] as HTMLElement, 'avatar-stack')!.children,
      ).toHaveLength(3);
      const column = head.firstElementChild!;
      expect(column.contains(slot(row, 'working-thread-title'))).toBe(true);
      expect(column.contains(slot(row, 'working-thread-rail'))).toBe(true);
    });
  });

  it('folds a long title onto a second line and runs the labels on, with the time on a line of its own', async () => {
    const el = render([
      thread({
        runId: 'a',
        identity: {
          title: 'Mobile command center: the threads popover is shifted right',
          boardCard: {
            identifier: 'GEN-486',
            title: 'Popover',
            status: 'todo',
          },
          project: 'Geniro app',
          projectColor: 'teal',
        },
      }),
    ]);

    await openPanel(el);

    const row = rowsOf(el)[0]!;
    const title = slot(row, 'working-thread-title')!;
    expect(slot(row, 'working-thread-labels')!.dataset.wrap).toBe('true');
    const time = slot(row, 'working-thread-time')!;
    expect(slot(row, 'working-thread-meta')!.contains(time)).toBe(true);
    expect(title.parentElement!.contains(time)).toBe(false);
  });

  it('names the work a thread still has out after its turn, and says nothing when it has none', async () => {
    const el = render([
      thread({
        runId: 'a',
        background: { held: true, subagents: 2, commands: 1, monitors: 2 },
      }),
      thread({ runId: 'b' }),
    ]);

    await openPanel(el);

    const [busy, plain] = rowsOf(el);
    expect(slot(busy!, 'working-thread-held')).not.toBeNull();
    expect(slot(busy!, 'working-thread-subagents')!.textContent).toBe(
      '2 sub-agents',
    );
    expect(slot(busy!, 'working-thread-commands')!.textContent).toBe(
      '1 command',
    );
    expect(slot(busy!, 'working-thread-monitors')!.textContent).toBe(
      '2 monitors',
    );
    expect(slot(plain!, 'working-thread-background')).toBeNull();
  });

  it('names the call a thread’s script still waits for', async () => {
    const el = render([
      thread({
        runId: 'a',
        background: {
          held: false,
          subagents: 0,
          commands: 0,
          monitors: 0,
          scripts: ['read_analyzed_thread'],
        },
      }),
    ]);

    await openPanel(el);

    expect(slot(rowsOf(el)[0]!, 'working-thread-scripts')!.textContent).toBe(
      'Waiting for the result of geniro.read_analyzed_thread',
    );
  });

  it('draws the latest message on a rail, and no rail without one', async () => {
    const el = render([
      thread({
        runId: 'a',
        lastMessage: 'Rebased on **main**, two specs left',
      }),
      thread({ runId: 'b', lastMessage: null }),
    ]);

    await openPanel(el);

    const [withMessage, without] = rowsOf(el);
    expect(slot(withMessage!, 'working-thread-message')!.textContent).toBe(
      'Rebased on main, two specs left',
    );
    expect(slot(withMessage!, 'working-thread-rail')).not.toBeNull();
    expect(slot(without!, 'working-thread-rail')).toBeNull();
  });

  it('draws it with no markdown markers, list bullets and code fences included', async () => {
    const el = render([
      thread({
        runId: 'a',
        lastMessage: '## Done\n\n- rebased\n- green\n\n```sh\npnpm test\n```',
      }),
    ]);

    await openPanel(el);

    expect(slot(rowsOf(el)[0]!, 'working-thread-message')!.textContent).toBe(
      'Done rebased green pnpm test',
    );
  });

  it('gives the latest message three lines on a phone and two elsewhere', async () => {
    const el = render([thread({ runId: 'a', lastMessage: 'Rebased on main' })]);

    await openPanel(el);

    const classes = slot(rowsOf(el)[0]!, 'working-thread-message')!.className;
    expect(classes.split(/\s+/)).toContain('max-sm:line-clamp-3');
  });

  it('a press on the row opens that thread by its run', async () => {
    const onOpenThread = vi.fn();
    const el = render([thread({ runId: 'a' }), thread({ runId: 'b' })], {
      onOpenThread,
    });
    await openPanel(el);

    await press(rowsOf(el)[1]!);

    expect(onOpenThread).toHaveBeenCalledTimes(1);
    expect(onOpenThread).toHaveBeenCalledWith('b');
  });

  it('a press on the title opens the thread once, not once more from the row', async () => {
    const onOpenThread = vi.fn();
    const el = render([thread({ runId: 'a' })], { onOpenThread });
    await openPanel(el);

    await press(slot(rowsOf(el)[0]!, 'working-thread-title')!);

    expect(onOpenThread).toHaveBeenCalledTimes(1);
    expect(onOpenThread).toHaveBeenCalledWith('a');
  });

  it('offers no second way to open a thread beside its row', async () => {
    const el = render([thread({})], { onOpenThread: () => {} });
    await openPanel(el);

    expect(rowsOf(el)[0]!.querySelectorAll('button')).toHaveLength(
      rowsOf(el)[0]!.querySelectorAll('[data-slot="working-thread-title"]')
        .length,
    );
  });

  it('keeps no Go to thread button in the row', async () => {
    const el = render([thread({})], { onOpenThread: () => {} });
    await openPanel(el);

    expect(rowsOf(el)[0]!.textContent).not.toContain('Go to thread');
  });

  it('a row with no way to open its thread is not pressable', async () => {
    const el = render([thread({})]);
    await openPanel(el);

    const row = rowsOf(el)[0]!;
    expect(slot(row, 'working-thread-title')!.tagName).toBe('SPAN');
    expect(row.className).not.toContain('cursor-pointer');
  });

  it('never lets the list rise past the top of the page body', async () => {
    const tops = new Map<Element, number>();
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return { top: tops.get(this) ?? 0 } as DOMRect;
      });
    try {
      container = document.createElement('div');
      container.setAttribute(WORKING_THREADS_CEILING, '');
      document.body.append(container);
      root = openRoot(container).root;
      act(() => {
        root.render(<WorkingThreadsCard threads={[thread({})]} />);
      });
      tops.set(container, 100);
      tops.set(slot(container, 'working-threads-card')!, 500);

      await openPanel(container);

      expect(slot(container, 'working-threads-list')!.style.maxHeight).toBe(
        `${500 - 100 - 44 - 8}px`,
      );
    } finally {
      rect.mockRestore();
    }
  });
});
