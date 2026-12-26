// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { notificationSchema } from '../../main/ipc-schemas';
import type { GeniroApi } from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import type { RunStatusKind } from '../chats/run-status';
import type { LessonsChangedEvent, SharesChangedEvent } from '../daemon-client';
import type { AgentNotice } from './run-notifications';
import {
  useLessonsFiledNotifications,
  useRunNotifications,
  useShareSignInNotifications,
} from './use-run-notifications';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

interface Row {
  id: string;
  title?: string;
  status: RunStatusKind;
  shellsOpen: number;
}

// Module scope, so the hook's effects re-run on the run list alone — the way
// `Chats` hands it memoized readers.
const statusOf = (run: Row): RunStatusKind => run.status;
const labelOf = (run: Row): string => run.title ?? run.id;
const awaitingOf = (): null => null;
const shellsOpenOf = (run: Row): number => run.shellsOpen;

function Probe({
  runs,
  notices,
  quiet,
  answered,
}: {
  runs: readonly Row[];
  notices: readonly AgentNotice[];
  quiet?: ReadonlySet<string>;
  answered?: ReadonlySet<string>;
}): null {
  useRunNotifications({
    runs,
    statusOf,
    labelOf,
    awaitingOf,
    shellsOpenOf,
    quiet,
    answered,
    notices,
    activeRunId: null,
  });
  return null;
}

describe('useRunNotifications', () => {
  let container: HTMLDivElement;
  let root: Root;
  let notices: AgentNotice[];
  const notify = vi.fn<GeniroApi['notify']>(async () => {});
  const retractNotification = vi.fn<GeniroApi['retractNotification']>(
    async () => {},
  );

  beforeEach(() => {
    notify.mockClear();
    retractNotification.mockClear();
    notices = [];
    window.geniro = createPreloadStub({ notify, retractNotification });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  /** One reading of the one run under test. */
  const show = (status: RunStatusKind, shellsOpen = 0): void => {
    act(() =>
      root.render(
        <Probe
          runs={[{ id: 'r1', status, shellsOpen }]}
          notices={[...notices]}
        />,
      ),
    );
  };

  /** The agent's `notify_user` call arriving, with the run as it stands. */
  const agentSays = (
    message: string,
    status: RunStatusKind,
    shellsOpen = 0,
  ): void => {
    notices.push({ id: notices.length + 1, runId: 'r1', message });
    show(status, shellsOpen);
  };

  it('announces a finished turn with nothing left running', () => {
    show('running');
    show('completed');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('announces a thread whose name is longer than a banner title may be', () => {
    const named = { id: 'r1', title: 'a'.repeat(200), shellsOpen: 0 };
    for (const status of ['running', 'completed'] as const) {
      act(() =>
        root.render(<Probe runs={[{ ...named, status }]} notices={[]} />),
      );
    }

    const sent = notify.mock.calls[0]![0];
    expect(sent.title.startsWith('aaa')).toBe(true);
    expect(notificationSchema.safeParse(sent).success).toBe(true);
  });

  it('announces a finished turn with a command still running, as a banner it can take back', () => {
    // The reported case: the agent finished and left a dev server up.
    show('running', 1);
    show('completed', 1);
    expect(notify).toHaveBeenCalledWith({
      kind: 'finished',
      runId: 'r1',
      title: 'r1',
      body: 'The turn finished — 1 command still running.',
      retractable: true,
    });
    expect(retractNotification).not.toHaveBeenCalled();
  });

  it('withdraws that banner when the run goes back to work — the agent was only waiting', () => {
    show('running', 1);
    show('completed', 1);
    // The command reported back and the CLI opened a turn of its own.
    show('running', 0);
    expect(retractNotification).toHaveBeenCalledWith('r1');

    // That continuation's ending is the real one, and it is final.
    show('completed', 0);
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify.mock.calls[1]![0]).not.toHaveProperty('retractable');
  });

  it('leaves the answer’s banner standing, and posts no other, while the agent tidies up after the command', () => {
    const only = new Set(['r1']);
    const read = (status: RunStatusKind, shellsOpen: number, quiet = false) =>
      act(() =>
        root.render(
          <Probe
            runs={[{ id: 'r1', status, shellsOpen }]}
            notices={[]}
            answered={only}
            quiet={quiet ? only : undefined}
          />,
        ),
      );
    read('running', 1);
    read('completed', 1);
    read('running', 0);
    read('completed', 0, true);

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![0]).not.toHaveProperty('retractable');
    expect(retractNotification).not.toHaveBeenCalled();
  });

  it('still announces a FAILED turn while a command is running — nobody asked for it', () => {
    show('running', 1);
    show('failed', 1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("posts the agent's own notification, in its words", () => {
    show('running', 1);
    agentSays(
      'The dev server is running at http://localhost:3000.',
      'running',
      1,
    );
    expect(notify).toHaveBeenCalledWith({
      kind: 'decision',
      runId: 'r1',
      title: 'r1',
      body: 'The dev server is running at http://localhost:3000.',
    });
  });

  it('posts each notice once, however often the list re-renders', () => {
    show('running', 1);
    agentSays('Ready to try.', 'running', 1);
    show('running', 1);
    show('running', 1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('posts a notice for a thread the window learns of only afterwards, once', () => {
    const late = { id: 'r2', status: 'running' as const, shellsOpen: 0 };
    notices.push({ id: 1, runId: 'r2', message: 'the report is ready' });
    show('running');
    expect(notify).not.toHaveBeenCalled();

    const showBoth = (): void => {
      act(() =>
        root.render(
          <Probe
            runs={[{ id: 'r1', status: 'running', shellsOpen: 0 }, late]}
            notices={[...notices]}
          />,
        ),
      );
    };
    showBoth();
    showBoth();

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![0]).toMatchObject({
      runId: 'r2',
      body: 'the report is ready',
    });
  });

  it('does not announce the ending of a turn whose agent already notified', () => {
    show('running');
    agentSays('All done — the build is green.', 'running');
    show('completed');
    // The one banner is the agent's own — not the turn's plain ending.
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ body: 'All done — the build is green.' }),
    );
  });

  it('never skips a question', () => {
    show('running', 1);
    show('needs-input', 1);
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

describe('useRunNotifications — which switch a banner falls under', () => {
  let container: HTMLDivElement;
  let root: Root;
  const notify = vi.fn<GeniroApi['notify']>(async () => {});

  interface Reading {
    status: RunStatusKind;
    awaiting?: 'question' | 'approval';
    needsYou?: string;
    monitor?: boolean;
  }
  const needsYouOf = (run: Row & Reading): string | null =>
    run.needsYou ?? null;
  const readAwaiting = (run: Row & Reading) => run.awaiting ?? null;

  function EventProbe({
    activeRunId,
    ...reading
  }: Reading & { activeRunId: string | null }): null {
    useRunNotifications({
      runs: [{ id: 'r1', shellsOpen: 0, ...reading }],
      statusOf,
      labelOf,
      awaitingOf: readAwaiting,
      needsYouOf,
      monitorTurns: new Set(reading.monitor === true ? ['r1'] : []),
      activeRunId,
    });
    return null;
  }

  const read = (
    readings: readonly Reading[],
    activeRunId: string | null = null,
  ): void => {
    for (const reading of readings) {
      act(() =>
        root.render(<EventProbe {...reading} activeRunId={activeRunId} />),
      );
    }
  };

  beforeEach(() => {
    notify.mockClear();
    window.geniro = createPreloadStub({ notify });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it.each<[string, Reading]>([
    ['question', { status: 'needs-input', awaiting: 'question' }],
    ['approval', { status: 'needs-input', awaiting: 'approval' }],
    ['finished', { status: 'completed' }],
    ['failed', { status: 'failed' }],
    ['decision', { status: 'completed', needsYou: 'merge it' }],
    ['monitor', { status: 'completed', monitor: true }],
  ])('reports %s', (kind, ending) => {
    read([{ status: 'running' }, ending]);

    expect(notify.mock.calls.map(([sent]) => sent.kind)).toEqual([kind]);
    expect(notificationSchema.safeParse(notify.mock.calls[0]![0]).success).toBe(
      true,
    );
  });

  it('reports a plain finish when the outcome that needed the user is from an earlier turn', () => {
    read([
      { status: 'completed', needsYou: 'merge it' },
      { status: 'running', needsYou: 'merge it' },
      { status: 'completed', needsYou: 'merge it' },
    ]);

    expect(notify.mock.calls.map(([sent]) => sent.kind)).toEqual(['finished']);
  });

  it('marks the ending of the thread on screen as watched only while the window has focus', () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    read([{ status: 'running' }, { status: 'completed' }], 'r1');
    focus.mockReturnValue(false);
    read([{ status: 'running' }, { status: 'completed' }], 'r1');

    expect(notify.mock.calls.map(([sent]) => sent.watched)).toEqual([
      true,
      undefined,
    ]);
  });
});

describe('useRunNotifications — an ending whose settle is still owed', () => {
  // The open thread ends on its terminal ITEM, which lands before the settle
  // announce that says whether the turn was housekeeping — so its ending waits
  // for that announce instead of reading the previous turn's verdict.
  let container: HTMLDivElement;
  let root: Root;
  const notify = vi.fn<GeniroApi['notify']>(async () => {});

  function SettlingProbe({
    status,
    quiet,
    settling,
  }: {
    status: RunStatusKind;
    quiet: ReadonlySet<string>;
    settling: ReadonlySet<string>;
  }): null {
    useRunNotifications({
      runs: [{ id: 'r1', status, shellsOpen: 0 }],
      statusOf,
      labelOf,
      awaitingOf,
      shellsOpenOf,
      quiet,
      settling,
      activeRunId: null,
    });
    return null;
  }

  const NONE: ReadonlySet<string> = new Set();
  const R1: ReadonlySet<string> = new Set(['r1']);

  const show = (
    status: RunStatusKind,
    { quiet = NONE, settling = NONE } = {},
  ): void => {
    act(() =>
      root.render(
        <SettlingProbe status={status} quiet={quiet} settling={settling} />,
      ),
    );
  };

  beforeEach(() => {
    notify.mockClear();
    window.geniro = createPreloadStub({ notify });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('holds the ending until the settle lands, then posts it', () => {
    show('running', { settling: R1 });
    show('completed', { settling: R1 });
    expect(notify).not.toHaveBeenCalled();

    show('completed');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('drops it when that settle says the turn was only housekeeping', () => {
    show('running', { settling: R1 });
    show('completed', { settling: R1 });
    show('completed', { quiet: R1 });
    expect(notify).not.toHaveBeenCalled();
  });

  it('never holds a question', () => {
    show('running', { settling: R1 });
    show('needs-input', { settling: R1 });
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

describe('useShareSignInNotifications', () => {
  let container: HTMLDivElement;
  let root: Root;
  const notify = vi.fn<GeniroApi['notify']>(async () => {});
  let listeners: Set<(event: SharesChangedEvent) => void>;
  const client = {
    onSharesChanged: (listener: (event: SharesChangedEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const event: SharesChangedEvent = {
    runId: 'r1',
    shareId: 's1',
    status: 'awaiting-sign-in',
    title: 'Delivery report',
    destinationName: 'Team bucket',
    askedByAgent: true,
    signInRequested: true,
  };

  function SignInProbe({ activeRunId }: { activeRunId: string | null }): null {
    useShareSignInNotifications({
      client,
      runs: [{ id: 'r1' }],
      labelOf: () => 'Ship the report',
      activeRunId,
    });
    return null;
  }

  beforeEach(() => {
    notify.mockClear();
    listeners = new Set();
    window.geniro = createPreloadStub({ notify });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const announce = (next: SharesChangedEvent): void => {
    act(() => {
      for (const listener of listeners) {
        listener(next);
      }
    });
  };

  it('posts one share-sign-in banner, titled with the thread, when an agent’s share starts waiting', () => {
    act(() => root.render(<SignInProbe activeRunId={null} />));

    announce(event);
    announce({ ...event, signInRequested: false });

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({
      kind: 'share-sign-in',
      runId: 'r1',
      title: 'Ship the report',
      body: expect.stringContaining('sign in to Team bucket'),
    });
    expect(JSON.stringify(notify.mock.calls)).not.toContain('#k=');
  });
});

describe('useLessonsFiledNotifications', () => {
  let container: HTMLDivElement;
  let root: Root;
  const notify = vi.fn<GeniroApi['notify']>(async () => {});
  let listeners: Set<(event: LessonsChangedEvent) => void>;
  const client = {
    onLessonsChanged: (listener: (event: LessonsChangedEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  function LessonsProbe({ activeRunId }: { activeRunId: string | null }): null {
    useLessonsFiledNotifications({
      client,
      runs: [{ id: 'r1' }],
      labelOf: () => 'Migrate the cache',
      activeRunId,
    });
    return null;
  }

  beforeEach(() => {
    notify.mockClear();
    listeners = new Set();
    window.geniro = createPreloadStub({ notify });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const announce = (next: LessonsChangedEvent): void => {
    act(() => {
      for (const listener of listeners) {
        listener(next);
      }
    });
  };

  it('posts one lessons banner, titled with the thread, when a reflection’s card lands with lessons', () => {
    act(() => root.render(<LessonsProbe activeRunId={null} />));

    announce({ runId: 'r1', filed: { saved: 2, waiting: 1 } });
    announce({ runId: 'r1' });

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({
      kind: 'lessons',
      runId: 'r1',
      title: 'Migrate the cache',
      body: '2 lessons saved to memory · 1 lesson waits for your review',
    });
  });

  it('posts nothing for a reflection that filed nothing', () => {
    act(() => root.render(<LessonsProbe activeRunId={null} />));

    announce({ runId: 'r1', filed: { saved: 0, waiting: 0 } });

    expect(notify).not.toHaveBeenCalled();
  });

  it('still posts for the open chat while its window is in the background', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    act(() => root.render(<LessonsProbe activeRunId="r1" />));

    announce({ runId: 'r1', filed: { saved: 1, waiting: 0 } });

    expect(notify).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});
