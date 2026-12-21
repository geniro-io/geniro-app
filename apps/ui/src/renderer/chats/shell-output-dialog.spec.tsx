// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isBusyButton, unsettled } from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import { WHOLE_SECOND } from '../__tests__/whole-second';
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
  it('shows what the command has printed, and the command itself', async () => {
    const load = vi.fn().mockResolvedValue(output('Ready in 812ms\n'));
    const el = await render(
      <ShellOutputDialog shell={shell()} onClose={vi.fn()} load={load} />,
    );

    expect(load).toHaveBeenCalledWith('c1');
    expect(
      el.ownerDocument.body.querySelector('[data-slot="shell-output"]')
        ?.textContent,
    ).toContain('Ready in 812ms');
    // The whole command, which the panel row truncates to one line.
    expect(el.ownerDocument.body.textContent).toContain('pnpm dev');
  });

  it('draws the command’s OWN colours, and copies the text without them', async () => {
    // Command output is not plain text: anything with `--color=always` or
    // `FORCE_COLOR` emits escape sequences, and drawn as text the escape byte
    // is invisible while its tail is not — a green `PASS` read as `[32mPASS`.
    const load = vi
      .fn()
      .mockResolvedValue(output('\u001b[32mPASS\u001b[0m 42 tests\n'));
    const el = await render(
      <ShellOutputDialog shell={shell()} onClose={vi.fn()} load={load} />,
    );

    const box = el.ownerDocument.body.querySelector(
      '[data-slot="shell-output"]',
    )!;
    expect(box.querySelector('[data-ansi-color="green"]')?.textContent).toBe(
      'PASS',
    );
    // Every character, none of the codes.
    expect(box.textContent).toBe('PASS 42 tests\n');
    // And the copy control hands over what a reader would paste into a bug
    // report, not the bytes that coloured it.
    expect(
      el.ownerDocument.body.querySelector(
        'button[aria-label="Copy the output"]',
      ),
    ).not.toBeNull();
  });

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

  it('keeps a Stop in flight with its own command: the next command opened has an idle Stop that works', async () => {
    const stopA = unsettled<string | null>();
    const stopB = unsettled<string | null>();
    const onStop = vi.fn((callId: string) =>
      callId === 'cA' ? stopA.promise : stopB.promise,
    );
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
    const stopButton = (): HTMLButtonElement =>
      [...document.body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Stop',
      )!;
    await render(
      <ShellOutputDialog
        shell={commandA}
        onClose={vi.fn()}
        load={load}
        onStop={onStop}
      />,
    );

    await act(async () => stopButton().click());
    expect(isBusyButton(stopButton())).toBe(true);

    await draw(null);
    await draw(commandB);
    expect(stopButton().getAttribute('aria-busy')).toBeNull();
    expect(stopButton().hasAttribute('aria-disabled')).toBe(false);
    await act(async () => stopButton().click());
    expect(onStop).toHaveBeenLastCalledWith('cB');
    expect(isBusyButton(stopButton())).toBe(true);

    await draw(commandA);
    expect(isBusyButton(stopButton())).toBe(true);

    await act(async () => stopA.settle(null));
    expect(isBusyButton(stopButton())).toBe(false);
    await draw(commandB);
    expect(isBusyButton(stopButton())).toBe(true);
    await act(async () => stopB.settle(null));
    expect(isBusyButton(stopButton())).toBe(false);
    expect(onStop).toHaveBeenCalledTimes(2);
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

  it('clears a shown failure when a repeated Stop answers none', async () => {
    const answers = [
      Promise.resolve<string | null>('pnpm dev: not yet'),
      Promise.resolve<string | null>(null),
    ];
    const onStop = vi.fn(() => answers.shift()!);
    await render(
      <ShellOutputDialog
        shell={shell()}
        onClose={vi.fn()}
        load={vi.fn().mockResolvedValue(output('Ready\n'))}
        onStop={onStop}
      />,
    );
    const stopButton = (): HTMLButtonElement =>
      [...document.body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Stop',
      )!;

    await act(async () => stopButton().click());
    expect(
      document.body.querySelector('[role="alert"]')?.textContent,
    ).toContain('pnpm dev: not yet');

    await act(async () => stopButton().click());
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
  });

  it('reports a failed Stop on the command it was for, not on the one opened since', async () => {
    let failA!: (reason: Error) => void;
    const onStop = vi.fn(
      () =>
        new Promise<string | null>((_, reject) => {
          failA = reject;
        }),
    );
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
    const stopA = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent === 'Stop',
    )!;
    await act(async () => stopA.click());
    await draw(commandB);

    await act(async () => failA(new Error('daemon POST failed (503)')));
    expect(document.body.querySelector('[role="alert"]')).toBeNull();

    await draw(commandA);
    expect(
      document.body.querySelector('[role="alert"]')?.textContent,
    ).toContain('daemon POST failed (503)');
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

  it('counts the started line of a finished command on the shared second', async () => {
    vi.setSystemTime(WHOLE_SECOND);
    const load = vi.fn().mockResolvedValue(output('done\n'));
    const el = await render(
      <ShellOutputDialog
        shell={shell({
          status: 'completed',
          exitCode: 0,
          startedAt: new Date(WHOLE_SECOND - 65_000).toISOString(),
        })}
        onClose={vi.fn()}
        load={load}
      />,
    );
    expect(el.textContent).toContain('started 1m 5s ago');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(el.textContent).toContain('started 1m 6s ago');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(el.textContent).toContain('started 1m 8s ago');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('says a KILLED command in the run vocabulary’s word, not its own', async () => {
    // `ShellStatus` is a model, and this dialog printed it verbatim — so a
    // command the agent stopped read `killed` here while the block beside it,
    // which already translates through `RUN_STATUS_META`, read `cancelled`.
    // One event spelled two ways on one screen is the whole of the
    // standardization report.
    const load = vi.fn().mockResolvedValue(output('interrupted\n'));
    const el = await render(
      <ShellOutputDialog
        shell={shell({ status: 'killed' })}
        onClose={vi.fn()}
        load={load}
      />,
    );

    expect(el.textContent).toContain('cancelled');
    expect(el.textContent).not.toContain('killed');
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

  it('keeps the state word apart from the detached mark, exit code and start time that follow it', async () => {
    const load = vi.fn().mockResolvedValue(output(''));
    await render(
      <ShellOutputDialog
        shell={shell({ status: 'failed', exitCode: 2 })}
        onClose={vi.fn()}
        load={load}
      />,
    );

    const title = document.body.querySelector('[data-slot="dialog-title"]')!;
    const spans = [...title.querySelectorAll('span')].map(
      (span) => span.textContent,
    );
    expect(spans).toContain('failed');
    expect(title.textContent).toContain('failed · detached · exit 2 · started');
  });

  it('moves focus to the dialog’s own controls when the Stop button it was on goes', async () => {
    const load = vi.fn().mockResolvedValue(output('Ready\n'));
    const draw = (open: ShellRun) =>
      act(async () => {
        root!.render(
          <ShellOutputDialog
            shell={open}
            onClose={vi.fn()}
            load={load}
            onStop={vi.fn()}
          />,
        );
      });
    await render(
      <ShellOutputDialog
        shell={shell()}
        onClose={vi.fn()}
        load={load}
        onStop={vi.fn()}
      />,
    );
    const stop = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent === 'Stop',
    )!;
    act(() => stop.focus());
    expect(document.activeElement).toBe(stop);

    await draw(shell({ status: 'killed' }));

    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Copy the command',
    );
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

  it('says when it is showing only the END of a longer output', async () => {
    const load = vi
      .fn()
      .mockResolvedValue(output('…tail\n', { truncated: true }));
    const el = await render(
      <ShellOutputDialog shell={shell()} onClose={vi.fn()} load={load} />,
    );

    expect(el.ownerDocument.body.textContent).toContain(
      'Showing the end of a longer output',
    );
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

  it('renders nothing when no command is open', async () => {
    const el = await render(
      <ShellOutputDialog shell={null} onClose={vi.fn()} load={vi.fn()} />,
    );

    expect(el.ownerDocument.body.textContent).not.toContain('Shell output');
  });
});
