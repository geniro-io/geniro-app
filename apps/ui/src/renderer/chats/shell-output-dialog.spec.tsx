// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isBusyButton, unsettled } from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import type { ShellRun } from './shell-activity';
import { ShellOutputDialog } from './shell-output-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

async function render(element: React.ReactElement): Promise<HTMLElement> {
  root = openRoot().root;
  await act(async () => {
    root!.render(element);
  });
  return document.body;
}

const shell = (over: Partial<ShellRun> = {}): ShellRun => ({
  id: 'c1',
  command: 'pnpm dev',
  description: null,
  background: true,
  handle: 'bash_1',
  status: 'running',
  exitCode: null,
  launchSeq: null,
  trackedSeq: null,
  startedAt: new Date(Date.now() - 5_000).toISOString(),
  agentId: null,
  callId: null,
  ...over,
});

const output = (text: string, over = {}) => ({
  text,
  truncated: false,
  unavailableReason: null,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
});

const openRoot = mountRoots();

describe('ShellOutputDialog', () => {
  it.each([null, undefined])(
    'offers no copy of a command it only names by its process (%s)',
    async (byProcess) => {
      const body = await render(
        <ShellOutputDialog
          shell={shell({ byProcess })}
          onClose={() => undefined}
          load={() => Promise.resolve(output('ready'))}
        />,
      );
      expect(
        body.querySelector('[aria-label="Copy the command"]') === null,
      ).toBe(byProcess !== undefined);
    },
  );

  it('spins on Stop, keeping its label and its focus, while the command is being stopped', async () => {
    const pending = unsettled<string | null>();
    const onStop = vi.fn(() => pending.promise);
    const el = await render(
      <ShellOutputDialog
        shell={shell()}
        onClose={vi.fn()}
        load={vi.fn().mockResolvedValue(output('Ready\n'))}
        onStop={onStop}
      />,
    );
    const stop = [...el.ownerDocument.body.querySelectorAll('button')].find(
      (button) => button.textContent === 'Stop',
    )!;
    stop.focus();

    await act(async () => stop.click());

    expect(isBusyButton(stop)).toBe(true);
    expect(stop.textContent).toBe('Stop');
    expect(document.activeElement).toBe(stop);
    await act(async () => stop.click());
    expect(onStop).toHaveBeenCalledTimes(1);
    await act(async () => pending.settle(null));
  });

  it('shows the failure a Stop answers on the command it was for only, and again when that command is reopened', async () => {
    const stopA = unsettled<string | null>();
    const onStop = vi.fn(() => stopA.promise);
    const load = vi.fn().mockResolvedValue(output('Ready\n'));
    const commandA = shell({ id: 'cA', command: 'pnpm dev' });
    const commandB = shell({ id: 'cB', command: 'pnpm test --watch' });
    const draw = (open: ShellRun | null) =>
      act(async () => {
        root!.render(
          <ShellOutputDialog
            shell={open}
            onClose={vi.fn()}
            load={load}
            onStop={onStop}
          />,
        );
      });
    await render(
      <ShellOutputDialog
        shell={commandA}
        onClose={vi.fn()}
        load={load}
        onStop={onStop}
      />,
    );
    const stopButton = (): HTMLButtonElement =>
      [...document.body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Stop',
      )!;
    await act(async () => stopButton().click());
    await draw(null);
    await draw(commandB);

    await act(async () =>
      stopA.settle('pnpm dev: the process refused to stop'),
    );
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
    expect(document.body.textContent).not.toContain('refused to stop');

    await draw(commandA);
    expect(
      document.body.querySelector('[role="alert"]')?.textContent,
    ).toContain('pnpm dev: the process refused to stop');
  });

  it('drops a failed Stop’s message once the command has ended on its own', async () => {
    const load = vi.fn().mockResolvedValue(output('Ready\n'));
    const onStop = vi.fn().mockResolvedValue('pnpm dev: the process refused');
    const draw = (open: ShellRun) =>
      act(async () => {
        root!.render(
          <ShellOutputDialog
            shell={open}
            onClose={vi.fn()}
            load={load}
            onStop={onStop}
          />,
        );
      });
    await render(
      <ShellOutputDialog
        shell={shell()}
        onClose={vi.fn()}
        load={load}
        onStop={onStop}
      />,
    );
    await act(async () =>
      [...document.body.querySelectorAll('button')]
        .find((button) => button.textContent === 'Stop')!
        .click(),
    );
    expect(
      document.body.querySelector('[role="alert"]')?.textContent,
    ).toContain('the process refused');

    await draw(shell({ status: 'completed' }));

    expect(document.body.textContent).toContain('completed');
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
  });

  it('POLLS while the command is running', async () => {
    // A detached command is still writing, so the view has to follow it — this
    // is the difference from the context panel next door, which is one
    // multi-second ask per open.
    const load = vi.fn().mockResolvedValue(output('starting\n'));
    await render(
      <ShellOutputDialog shell={shell()} onClose={vi.fn()} load={load} />,
    );
    expect(load).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_100);
    });
    expect(load.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('reads a FINISHED command exactly once', async () => {
    // Nothing more can arrive, so polling would be a request every two seconds
    // for a byte-identical answer.
    const load = vi.fn().mockResolvedValue(output('done\n'));
    await render(
      <ShellOutputDialog
        shell={shell({ status: 'completed' })}
        onClose={vi.fn()}
        load={load}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('says how the open command ended, keeps its output on screen and stops polling once it settles', async () => {
    const load = vi.fn().mockResolvedValue(output('Ready in 812ms\n'));
    const onStop = vi.fn();
    const draw = (open: ShellRun) =>
      act(async () => {
        root!.render(
          <ShellOutputDialog
            shell={open}
            onClose={vi.fn()}
            load={load}
            onStop={onStop}
          />,
        );
      });
    const stopButton = (): HTMLButtonElement | undefined =>
      [...document.body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Stop',
      );
    await render(
      <ShellOutputDialog
        shell={shell()}
        onClose={vi.fn()}
        load={load}
        onStop={onStop}
      />,
    );
    expect(stopButton()).toBeDefined();
    expect(document.body.textContent).toContain('running');

    const finalRead = unsettled<ReturnType<typeof output>>();
    load.mockReturnValue(finalRead.promise);
    await draw(shell({ status: 'killed' }));

    expect(stopButton()).toBeUndefined();
    expect(document.body.textContent).toContain('cancelled');
    expect(document.body.textContent).not.toContain('running');
    expect(
      document.body.querySelector('[data-slot="shell-output"]')?.textContent,
    ).toContain('Ready in 812ms');
    await act(async () =>
      finalRead.settle(output('Ready in 812ms\nstopped\n')),
    );
    const reads = load.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(load).toHaveBeenCalledTimes(reads);
  });

  it('states the daemon’s reason instead of an empty terminal', async () => {
    const load = vi
      .fn()
      .mockResolvedValue(
        output('', { unavailableReason: 'still running — this command…' }),
      );
    const el = await render(
      <ShellOutputDialog shell={shell()} onClose={vi.fn()} load={load} />,
    );

    expect(el.ownerDocument.body.textContent).toContain('still running');
    // No output box at all: an empty one reads as a command that printed
    // nothing, which is a different claim.
    expect(
      el.ownerDocument.body.querySelector('[data-slot="shell-output"]'),
    ).toBeNull();
  });

  it('surfaces a failed read rather than an empty box', async () => {
    const load = vi
      .fn()
      .mockRejectedValue(new Error('daemon GET failed (500)'));
    const el = await render(
      <ShellOutputDialog shell={shell()} onClose={vi.fn()} load={load} />,
    );

    expect(
      el.ownerDocument.body.querySelector('[role="alert"]')?.textContent,
    ).toContain('daemon GET failed');
  });
});
