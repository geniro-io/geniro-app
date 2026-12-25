// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it } from 'vitest';

import { unsettled } from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import type { ShellRun } from './shell-activity';
import { settledShell, useOpenShell } from './use-open-shell';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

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
  startedAt: '2026-12-20T10:00:00.000Z',
  agentId: null,
  callId: null,
  ...over,
});

describe('settledShell', () => {
  const none: ReadonlySet<string> = new Set();

  it('keeps a command the live list still names running', () => {
    const running = shell();

    expect(settledShell(running, new Set(['c1']), none)).toBe(running);
  });

  it('calls a command the user stopped killed, even while the list still names it', () => {
    expect(
      settledShell(shell(), new Set(['c1']), new Set(['c1']))?.status,
    ).toBe('killed');
  });

  it('says of a command that ended by itself what the transcript says of it', () => {
    const settled = (told: readonly ShellRun[]): ShellRun | null =>
      settledShell(shell(), none, none, none, told);

    expect(settled([shell({ status: 'failed', exitCode: 1 })])).toMatchObject({
      status: 'failed',
      exitCode: 1,
    });
    expect(settled([shell()])?.status).toBe('ended');
  });

  it('keeps a command running while its Stop is out, whatever the list says meanwhile', () => {
    expect(settledShell(shell(), none, none, new Set(['c1']))?.status).toBe(
      'running',
    );
  });
});

describe('useOpenShell', () => {
  function mount(initialLive: ReadonlySet<string>): {
    get: () => ReturnType<typeof useOpenShell>;
    show: (live: ReadonlySet<string>, thread?: string) => void;
  } {
    let latest!: ReturnType<typeof useOpenShell>;
    function Probe({
      thread,
      live,
    }: {
      thread: string;
      live: ReadonlySet<string>;
    }): null {
      latest = useOpenShell(thread, live);
      return null;
    }
    const { root } = openRoot();
    const show = (live: ReadonlySet<string>, thread = 'run-1'): void => {
      act(() => {
        root.render(<Probe thread={thread} live={live} />);
      });
    };
    show(initialLive);
    return { get: () => latest, show };
  }

  it('follows the live list: running while listed, only ended once it leaves', () => {
    const view = mount(new Set(['c1']));
    act(() => view.get().open(shell()));
    expect(view.get().shell?.status).toBe('running');

    view.show(new Set());

    expect(view.get().shell?.status).toBe('ended');
    expect(view.get().shell?.command).toBe('pnpm dev');
  });

  it('closes the command when another thread opens, and keeps it closed on the way back', () => {
    const view = mount(new Set(['c1']));
    act(() => view.get().open(shell()));

    view.show(new Set(), 'run-2');
    expect(view.get().shell).toBeNull();

    view.show(new Set(['c1']));
    expect(view.get().shell).toBeNull();
  });

  it('shows a stopped command as killed, and keeps it so once the list drops it', async () => {
    const view = mount(new Set(['c1']));
    act(() => view.get().open(shell()));

    await act(async () => {
      await view.get().stop('c1', () => Promise.resolve(null));
    });
    expect(view.get().shell?.status).toBe('killed');

    view.show(new Set());
    expect(view.get().shell?.status).toBe('killed');
  });

  it('says running, not completed, when the list drops the command before its Stop has answered', async () => {
    const view = mount(new Set(['c1']));
    act(() => view.get().open(shell()));
    const answer = unsettled<null>();
    let stopping!: Promise<null>;
    act(() => {
      stopping = view.get().stop('c1', () => answer.promise);
    });

    view.show(new Set());
    expect(view.get().shell?.status).toBe('running');

    await act(async () => {
      answer.settle(null);
      await stopping;
    });
    expect(view.get().shell?.status).toBe('killed');
  });

  it('goes back to the live list when a Stop is refused', async () => {
    const view = mount(new Set(['c1']));
    act(() => view.get().open(shell()));
    const answer = unsettled<string | null>();
    let stopping!: Promise<string | null>;
    act(() => {
      stopping = view.get().stop('c1', () => answer.promise);
    });

    await act(async () => {
      answer.settle('pnpm dev: the process refused to stop');
      expect(await stopping).toBe('pnpm dev: the process refused to stop');
    });
    expect(view.get().shell?.status).toBe('running');

    view.show(new Set());
    expect(view.get().shell?.status).toBe('ended');
  });
});
