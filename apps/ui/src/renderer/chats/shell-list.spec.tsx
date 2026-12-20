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
  it("shows the command with its clock, and the agent's note under it", () => {
    const el = render([
      shell({
        background: true,
        command: 'pnpm dev',
        description: 'Dev server',
      }),
    ]);
    const row = el.querySelector('[data-slot="shell-row"]')!;

    // There is deliberately no caption over the rows — the band used to carry
    // `1 shell running`, which on the commonest case was a whole line counting
    // the single line beneath it.
    expect(row.querySelector('svg')).not.toBeNull();
    expect(row.textContent).toContain('pnpm dev');
    expect(row.textContent).toMatch(/\d+s/);
    expect(row.textContent).toContain('Dev server');
    // A detached command carries no tag in its words: the kind rides on the row
    // (`data-shell-background`), so the detail line says only what is useful.
    expect(row.textContent).not.toContain('background');
  });

  it('keeps a foreground command with no note to ONE line', () => {
    const el = render([shell()]);
    expect(el.querySelector('[data-slot="shell-detail"]')).toBeNull();
  });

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

  it('draws NO agent label for a list that is already about one agent', () => {
    // The agents panel's band sits inside one agent's card and a 1:1 chat has
    // one agent, so the name would be the same word down every row — and this
    // popover is 22rem, where a redundant column costs the command its width.
    const el = render([shell()]);
    expect(el.querySelector('[data-slot="shell-agent"]')).toBeNull();
  });

  it('marks a DETACHED command on the row, not in its words', () => {
    const detached = render([shell({ background: true })]).querySelector(
      '[data-shell-background="true"]',
    )!;
    expect(detached.textContent).not.toContain('background');
    expect(detached.textContent).not.toContain('BG');
  });

  it('marks only a DETACHED command, so a foreground one carries no tag', () => {
    const el = render([shell()]);
    expect(el.textContent).not.toContain('background');
    expect(el.querySelector('[data-shell-background="false"]')).not.toBeNull();
  });

  it('lifts the glyph off the box centre so it reads on the text’s line', () => {
    // REPORTED as "it should be on the same line, now icon a bit more down".
    // `items-center` centres BOXES, and a line box reserves descender space its
    // ink mostly does not use — so the command's visible band sits above the
    // box centre while a square glyph lands exactly on it. Measured in the
    // running app at 3.5 device px of divergence, closed to 1.5.
    //
    // The CLASS is the observable and not a proxy: jsdom computes no layout, so
    // there is no rendered position to assert, and this class is the whole of
    // the correction — delete it and the glyph drops back.
    const el = render([shell()]);
    const glyph = el.querySelector('[data-slot="shell-row"] svg')!;
    expect(glyph.getAttribute('class')).toContain('-translate-y-px');
  });

  it('keeps the command line to the command and its clock, the note and controls under it', () => {
    ({ root, container } = openRoot());
    act(() => {
      root.render(
        <ShellRows
          shells={[shell({ command: 'pnpm dev', description: 'Dev server' })]}
          onOpen={vi.fn()}
          onKill={vi.fn()}
        />,
      );
    });
    const row = container.querySelector('[data-slot="shell-row"]')!;
    const [first, second] = [...row.children];
    expect(
      first?.querySelector('[data-slot="shell-command"]')?.textContent,
    ).toBe('pnpm dev');
    expect(first?.querySelector('[data-slot="shell-output"]')).toBeNull();
    expect(first?.querySelector('[data-slot="shell-kill"]')).toBeNull();
    expect(second?.textContent).toContain('Dev server');
    expect(second?.querySelector('[data-slot="shell-output"]')).not.toBeNull();
    expect(second?.querySelector('[data-slot="shell-kill"]')).not.toBeNull();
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

  it('withholds the clock rather than reading an unparseable stamp as zero', () => {
    // A timestamp that will not parse is not a duration of nothing, which is
    // what `NaN` renders as once it reaches `formatElapsed`'s `Math.max(0, …)`.
    const el = render([shell({ startedAt: 'not-a-date' })]);
    expect(el.textContent).toContain('sleep 400');
    expect(el.textContent).not.toMatch(/\d+s/);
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

  it('names the command it stops, since the row above it truncates', () => {
    // The command is the flex column and is routinely a pipeline, so the row's
    // own text is not a reliable answer to "which one am I about to stop" —
    // which is the question worth answering on the press that cannot be undone.
    const el = render(
      [shell({ command: 'pnpm dev --filter @geniro/ui' })],
      undefined,
      vi.fn(),
    );

    expect(killButton(el)!.getAttribute('title')).toContain(
      'pnpm dev --filter @geniro/ui',
    );
  });

  it('keeps Stop a text button, tinted destructive on hover', () => {
    const el = render([shell({})], undefined, () => undefined);
    const button = killButton(el)!;
    expect(button.textContent).toBe('Stop');
    expect(button.className).toContain('text-destructive');
    expect(button.className).toContain('hover:bg-destructive-soft');
  });
});
