// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  bareThreadIdentity,
  type ThreadIdentity,
} from '../components/thread-head';
import {
  WORKING_THREADS_CEILING,
  type WorkingThread,
  WorkingThreadsCard,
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
  options: { onOpenThread?: (runId: string) => void } = {},
): HTMLElement {
  ({ root, container } = openRoot());
  act(() => {
    root.render(
      <WorkingThreadsCard
        threads={threads}
        onOpenThread={options.onOpenThread}
      />,
    );
  });
  return container;
}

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
      'Chats at work · 2 working · 1 waiting on you',
    );
  });

  it('lists a thread whose machine is silent under No answer, never as working, its work no longer moving', async () => {
    const el = render([
      thread({ runId: 'a' }),
      thread({
        runId: 'b',
        status: 'silent',
        background: { held: false, subagents: 1, commands: 0, monitors: 0 },
      }),
    ]);

    expect(trigger(el).getAttribute('aria-label')).toBe(
      'Chats at work · 1 working · 1 not answering',
    );
    await openPanel(el);
    const silent = el.querySelector(
      '[data-slot="working-threads-group"][data-status="silent"]',
    )!;
    expect(silent.querySelector('h3')!.textContent).toBe('No answer1');
    expect(rowsOf(silent).map((row) => row.dataset.run)).toEqual(['b']);
    expect(silent.querySelector('.animate-spin')).toBeNull();
  });

  it('lists a thread on a monitor under Working and counts it there, as a command is', async () => {
    const el = render([
      thread({
        runId: 'a',
        background: { held: false, subagents: 0, commands: 1, monitors: 0 },
      }),
      thread({
        runId: 'b',
        background: { held: false, subagents: 0, commands: 0, monitors: 1 },
      }),
    ]);

    expect(trigger(el).textContent).toBe('Chats at work2');
    await openPanel(el);

    const groups = Array.from(
      el.querySelectorAll<HTMLElement>('[data-slot="working-threads-group"]'),
    );
    expect(groups.map((group) => group.dataset.status)).toEqual(['working']);
    expect(rowsOf(el).map((row) => row.dataset.run)).toEqual(['a', 'b']);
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

  it('gives the title, labels and message the whole row, the crew leading the time’s line, on a desktop as on a phone', async () => {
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
        },
      }),
    ]);

    await openPanel(el);

    const row = rowsOf(el)[0]!;
    const faces = row.querySelectorAll('[data-slot="working-thread-face"]');
    expect(faces).toHaveLength(1);
    expect(slot(row, 'working-thread-meta')!.firstElementChild).toBe(faces[0]);
    expect(slot(row, 'working-thread-head')!.childElementCount).toBe(1);
  });

  it('names a thread’s title in its tip in the same words, so the tip shows only for one that is cut', async () => {
    const el = render([thread({ runId: 'a' })], { onOpenThread: vi.fn() });

    await openPanel(el);

    const title = slot(rowsOf(el)[0]!, 'working-thread-title')!;
    expect(title.title).toBe(title.textContent);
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
    expect(slot(row, 'working-thread-labels')!.className).toContain(
      'flex-wrap',
    );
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
      'geniro.read_analyzed_thread',
    );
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
