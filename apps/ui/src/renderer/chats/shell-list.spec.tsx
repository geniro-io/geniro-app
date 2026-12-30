// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { confirmInDialog } from '../__tests__/confirm-in-dialog';
import { mountRoots } from '../__tests__/mount-into-document';
import type { ShellRun } from './shell-activity';
import { ShellRows } from './shell-list';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

const shell = (over: Partial<ShellRun> = {}): ShellRun =>
  ({
    id: 'c1',
    command: 'sleep 400',
    description: null,
    background: false,
    handle: null,
    status: 'running',
    exitCode: null,
    startedAt: new Date(Date.now() - 8_000).toISOString(),
    agentId: null,
    callId: null,
    ...over,
  }) as ShellRun;

function render(
  shells: ShellRun[],
  agentNameOf?: ReadonlyMap<string, string>,
  onKill?: (shell: ShellRun) => void | Promise<void>,
): HTMLElement {
  ({ root, container } = openRoot());
  act(() => {
    root.render(
      <ShellRows shells={shells} agentNameOf={agentNameOf} onKill={onKill} />,
    );
  });
  return container;
}

const killButton = (el: HTMLElement): HTMLButtonElement | null =>
  el.querySelector<HTMLButtonElement>('[data-slot="shell-kill"]');

afterEach(() => {
  vi.restoreAllMocks();
});

const openRoot = mountRoots();

describe('ShellRows', () => {
  it('names the agent that started each command when the list mixes several', () => {
    // The shelf flattens every agent's shells into ONE popover, so on a
    // team the rows it holds come from different agents with nothing on
    // them saying which — asked for as "we should have labels there then for
    // each terminal - from which agent is it (in case if we are in team)".
    const el = render(
      [shell({ id: 'c1' }), shell({ id: 'c2', command: 'pnpm dev' })],
      new Map([
        ['c1', 'Engineer'],
        ['c2', 'Manager'],
      ]),
    );
    const rows = [...el.querySelectorAll('[data-slot="shell-row"]')];
    expect(
      rows.map(
        (r) => r.querySelector('[data-slot="shell-agent"]')?.textContent,
      ),
    ).toEqual(['Engineer', 'Manager']);
  });

  it('shows three commands and folds the rest behind Show N more, never a box that cuts a row', () => {
    const el = render(
      ['a', 'b', 'c', 'd', 'e'].map((id) =>
        shell({ id, command: `run ${id}` }),
      ),
    );
    expect(el.querySelectorAll('[data-slot="shell-row"]')).toHaveLength(3);
    const more = el.querySelector<HTMLButtonElement>('[data-slot="show-all"]')!;
    expect(more.textContent).toBe('Show 2 more');
    expect(el.querySelector('[data-slot="shell-rows"]')?.className).not.toMatch(
      /overflow|max-h/,
    );
    act(() => more.click());
    expect(el.querySelectorAll('[data-slot="shell-row"]')).toHaveLength(5);
  });

  it('offers NO stop control to a caller that handed it none', () => {
    // The rule every list on this surface follows: it never invents a surface
    // it was not given. A button that looked like it stopped a command and did
    // nothing is worse here than in most places, because the reader would go
    // looking for the process by hand having been told it was dealt with.
    expect(killButton(render([shell()]))).toBeNull();
  });

  it('asks in a dialog, naming the command, before stopping it', async () => {
    const onKill = vi.fn();
    const el = render([shell({ command: 'pnpm dev' })], undefined, onKill);

    act(() => killButton(el)!.click());

    expect(onKill).not.toHaveBeenCalled();
    expect(
      document.querySelector('[role="dialog"][aria-modal="true"]')?.textContent,
    ).toContain('pnpm dev');

    await act(async () => confirmInDialog('Stop').click());

    expect(onKill).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }));
  });

  it.each([
    [
      { lines: ['shop.js, pid 1', 'admin.js, pid 2'], shared: true },
      ['shop.js, pid 1', 'admin.js, pid 2', 'may end with this one'],
    ],
    [{ lines: [], shared: false }, ['has not found which processes run it']],
  ])(
    'asks about all a Stop ends where the command is named by its process',
    (stops, said) => {
      const el = render(
        [
          shell({
            command: 'Process not known',
            byProcess: null,
            stops: { ...stops, processes: stops.lines.length },
          }),
        ],
        undefined,
        vi.fn(),
      );
      act(() => killButton(el)!.click());
      const words = document.querySelector('[role="dialog"]')?.textContent;
      for (const part of said) {
        expect(words).toContain(part);
      }
    },
  );

  it('tells commands of no known process apart by what each is for, in full and in the question before its Stop', () => {
    const purposes = ['the shop', 'the admin', 'the docs'].map(
      (what) =>
        `Serve the preview of ${what} with the seeded synthetic data on this Mac`,
    );
    const el = render(
      purposes.map((description, index) =>
        shell({
          id: `c${index}`,
          command: 'Process not known',
          description,
          byProcess: null,
          stops: { lines: [], processes: 0, shared: false },
        }),
      ),
      undefined,
      vi.fn(),
    );
    const notes = [...el.querySelectorAll('[data-slot="shell-note"]')];
    expect(notes.map((note) => note.textContent)).toEqual(purposes);
    expect(notes.some((note) => note.matches('.truncate'))).toBe(false);

    act(() =>
      el
        .querySelector<HTMLElement>(
          `[aria-label="Stop Process not known: ${purposes[1]}"]`,
        )!
        .click(),
    );
    const target = document.querySelector('[data-slot="shell-stop-target"]');
    expect(target?.textContent).toContain(`${purposes[1]} · running for `);
  });

  it('keeps a refused Stop’s reason in its open confirmation', async () => {
    const reason =
      'pnpm dev: geniro could not confirm that the process running this command is this thread’s own, so it stopped nothing — ask the agent to stop it';
    const el = render([shell({ command: 'pnpm dev' })], undefined, () =>
      Promise.reject(new Error(reason)),
    );

    act(() => killButton(el)!.click());
    await act(async () => confirmInDialog('Stop').click());

    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    expect(dialog?.textContent).toContain(reason);
  });
});
