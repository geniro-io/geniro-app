import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_NOTIFICATION_EVENTS,
  NOTIFICATION_EVENTS,
  type RunNotification,
  type Settings,
} from '../../shared/contracts';
import { type PresentedWindow, setHeadless } from '../headless';
import { NOTIFICATION_LOG_SIZE, NotificationLog } from './notification-log';
import {
  DOWNLOAD_NOTICE_MS,
  NotificationService,
} from './notifications.service';
import type { Notifier } from './notifier';

const notification: RunNotification = {
  kind: 'question',
  runId: 'run-1',
  title: 'Refactor the parser',
  body: 'Waiting for your answer.',
};

const switches =
  (over: Partial<Settings> = {}) =>
  (): Pick<Settings, 'notificationsEnabled' | 'notificationEvents'> => ({
    notificationsEnabled: true,
    notificationEvents: DEFAULT_NOTIFICATION_EVENTS,
    ...over,
  });

/** A notifier double that records what it was asked to post and replays a click. */
function fakeNotifier(
  supported = true,
  /** What the platform reports back, as macOS does asynchronously. */
  outcome: { shown: boolean; error: string | null } | null = {
    shown: true,
    error: null,
  },
): Notifier & {
  posted: { title: string; body: string }[];
  /** The titles of the banners withdrawn, in order. */
  closed: string[];
  click(): void;
} {
  const posted: { title: string; body: string }[] = [];
  const closed: string[] = [];
  let onClick: (() => void) | null = null;
  return {
    posted,
    closed,
    isSupported: () => supported,
    post: (options, listener, onOutcome) => {
      posted.push(options);
      onClick = listener;
      if (outcome !== null) {
        onOutcome?.(outcome);
      }
      return { close: () => closed.push(options.title) };
    },
    click: () => {
      if (onClick === null) {
        throw new Error('clicked a banner that was never posted');
      }
      onClick();
    },
  };
}

function fakeWindow(
  overrides: Partial<PresentedWindow> = {},
): PresentedWindow & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    isDestroyed: () => false,
    isMinimized: () => false,
    restore: () => calls.push('restore'),
    show: () => calls.push('show'),
    focus: () => calls.push('focus'),
    ...overrides,
  };
}

afterEach(() => setHeadless(false));

describe('NotificationService', () => {
  it('posts a banner carrying the thread name and the reason', () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);

    const posted = service.post(notification, {
      window: fakeWindow(),
      onActivate: vi.fn(),
    });

    expect(posted).toBe(true);
    expect(notifier.posted).toEqual([
      { title: 'Refactor the parser', body: 'Waiting for your answer.' },
    ]);
  });

  it('posts NOTHING when the user switched notifications off', () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(
      switches({ notificationsEnabled: false }),
      notifier,
    );

    expect(
      service.post(notification, {
        window: fakeWindow(),
        onActivate: vi.fn(),
      }),
    ).toBe(false);
    // The gate is before the notifier is even reached — the whole reason the
    // decision lives here rather than in the renderer.
    expect(notifier.posted).toEqual([]);
  });

  it('posts nothing on a system that cannot show notifications', () => {
    const notifier = fakeNotifier(false);
    const service = new NotificationService(switches(), notifier);

    expect(
      service.post(notification, {
        window: fakeWindow(),
        onActivate: vi.fn(),
      }),
    ).toBe(false);
    expect(notifier.posted).toEqual([]);
  });

  it('raises the window and reports the run when the banner is clicked', () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);
    const window = fakeWindow();
    const onActivate = vi.fn();

    service.post(notification, { window, onActivate });
    notifier.click();

    expect(window.calls).toEqual(['show', 'focus']);
    expect(onActivate).toHaveBeenCalledWith({ kind: 'run', runId: 'run-1' });
  });

  it('reports the run without raising the window on a headless stand', () => {
    setHeadless(true);
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);
    const window = fakeWindow();
    const onActivate = vi.fn();

    service.post(notification, { window, onActivate });
    notifier.click();

    expect(window.calls).toEqual([]);
    expect(onActivate).toHaveBeenCalledWith({ kind: 'run', runId: 'run-1' });
  });

  it('still reports the run when the window is gone by the time it is clicked', () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);
    const onActivate = vi.fn();
    const window = fakeWindow({
      isDestroyed: () => true,
      // Reaching into a destroyed window throws, and that throw would land
      // inside the OS click callback.
      show: () => {
        throw new Error('window destroyed');
      },
    });

    service.post(notification, { window, onActivate });

    expect(() => notifier.click()).not.toThrow();
    expect(onActivate).toHaveBeenCalledWith({ kind: 'run', runId: 'run-1' });
  });

  it("opens the schedule, not a chat, when a schedule's banner is clicked", () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);
    const onActivate = vi.fn();

    service.post(
      {
        kind: 'scheduled-missed',
        runId: '',
        scheduleId: 'schedule-1',
        title: 'Nightly triage',
        body: 'Did not run at 09:00 — Geniro was closed',
      },
      { window: fakeWindow(), onActivate },
    );
    notifier.click();

    expect(onActivate).toHaveBeenCalledWith({
      kind: 'schedule',
      scheduleId: 'schedule-1',
    });
  });

  it('reports the run when the sender has no window at all', () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);
    const onActivate = vi.fn();

    service.post(notification, { window: null, onActivate });
    notifier.click();

    expect(onActivate).toHaveBeenCalledWith({ kind: 'run', runId: 'run-1' });
  });

  it('swallows a banner the platform refused to construct', () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const service = new NotificationService(switches(), {
      isSupported: () => true,
      post: () => {
        throw new Error('no notification centre');
      },
    });

    // The renderer awaits the IPC call behind this; a throw would surface as a
    // failed request in the middle of a chat, over a banner.
    expect(() =>
      service.post(notification, {
        window: fakeWindow(),
        onActivate: vi.fn(),
      }),
    ).not.toThrow();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});

describe('withdrawing a banner', () => {
  const provisional: RunNotification = {
    kind: 'finished',
    runId: 'run-1',
    title: 'Start the dev server',
    body: 'The turn finished — 1 command still running.',
    retractable: true,
  };
  const target = (): Parameters<NotificationService['post']>[1] => ({
    window: fakeWindow(),
    onActivate: vi.fn(),
  });

  it('closes a retractable banner, once', () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);
    service.post(provisional, target());

    service.retract('run-1');
    service.retract('run-1');

    expect(notifier.closed).toEqual(['Start the dev server']);
  });

  it('never closes a final banner', () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);
    service.post(notification, target());

    service.retract('run-1');

    expect(notifier.closed).toEqual([]);
  });

  it('has nothing to close once the banner was clicked', () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);
    service.post(provisional, target());
    notifier.click();

    service.retract('run-1');

    expect(notifier.closed).toEqual([]);
  });
});

describe('the on-demand test banner', () => {
  const target = (): Parameters<NotificationService['testPost']>[0] => ({
    window: fakeWindow(),
    onActivate: vi.fn(),
  });

  it('reports a banner the platform SHOWED', async () => {
    const service = new NotificationService(switches(), fakeNotifier());

    await expect(service.testPost(target())).resolves.toEqual({
      posted: true,
      shown: true,
      reason: null,
    });
  });

  it('hands back the system’s REFUSAL instead of claiming success', async () => {
    // The whole point of the control: an app macOS has not been authorised for
    // fails here, silently, and every other path in this file would report
    // "posted" and move on.
    const service = new NotificationService(
      switches(),
      fakeNotifier(true, { shown: false, error: 'not authorized' }),
    );

    const result = await service.testPost(target());

    expect(result).toMatchObject({ posted: true, shown: false });
    expect(result.reason).toContain('not authorized');
  });

  it('says it is the SETTING when the switch is off, and posts nothing', async () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(
      switches({ notificationsEnabled: false }),
      notifier,
    );

    const result = await service.testPost(target());

    expect(result).toMatchObject({ posted: false, shown: null });
    expect(result.reason).toContain('switched off');
    expect(notifier.posted).toHaveLength(0);
    expect(service.readLog().records[0]).toMatchObject({
      kind: 'test',
      outcome: 'withheld',
      reason: 'off',
    });
  });
});

describe('NotificationService: search model failure', () => {
  it('posts the failure under the search model title with its plain sentence', () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);

    service.postSearchModelFailure('checksum', {
      window: fakeWindow(),
      onActivate: vi.fn(),
    });

    expect(notifier.posted).toEqual([
      {
        title: 'Search model download failed',
        body: "The download didn't match its checksum.",
      },
    ]);
  });

  it('a click opens Settings → Knowledge and search rather than a chat, and raises the window', () => {
    const notifier = fakeNotifier();
    const service = new NotificationService(switches(), notifier);
    const win = fakeWindow();
    const onActivate = vi.fn();

    service.postSearchModelFailure('network', { window: win, onActivate });
    notifier.click();

    expect(onActivate).toHaveBeenCalledWith({
      kind: 'settings',
      section: 'knowledge',
    });
    expect(win.calls).toEqual(['show', 'focus']);
  });
});

describe('NotificationService: a browser download', () => {
  const finished = () => {
    let end: (state: 'completed' | 'cancelled' | 'interrupted') => void = () =>
      undefined;
    const done = new Promise<'completed' | 'cancelled' | 'interrupted'>(
      (resolve) => {
        end = resolve;
      },
    );
    return {
      download: { name: 'report.pdf', path: '/downloads/report.pdf', done },
      end: async (state: 'completed' | 'cancelled' | 'interrupted') => {
        end(state);
        await done;
        await Promise.resolve();
      },
    };
  };
  const service = (notifier: Notifier) =>
    new NotificationService(switches(), notifier);

  afterEach(() => vi.useRealTimers());

  it('says a slow download is running, then that it was saved', async () => {
    vi.useFakeTimers();
    const notifier = fakeNotifier();
    const reveal = vi.fn();
    const { download, end } = finished();

    service(notifier).announceDownload(download, reveal);
    vi.advanceTimersByTime(DOWNLOAD_NOTICE_MS);
    await end('completed');
    notifier.click();

    expect(notifier.posted).toEqual([
      { title: 'Downloading', body: 'report.pdf' },
      { title: 'Downloaded', body: 'report.pdf' },
    ]);
    expect(notifier.closed).toEqual(['Downloading']);
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('says only how a quick download failed', async () => {
    const notifier = fakeNotifier();
    const { download, end } = finished();

    service(notifier).announceDownload(download, vi.fn());
    await end('interrupted');

    expect(notifier.posted).toEqual([
      { title: 'Download failed', body: 'report.pdf' },
    ]);
  });

  it('says nothing of a download that was cancelled', async () => {
    const notifier = fakeNotifier();
    const { download, end } = finished();

    service(notifier).announceDownload(download, vi.fn());
    await end('cancelled');

    expect(notifier.posted).toEqual([]);
  });
});

describe('NotificationService: the event switches and the log', () => {
  const target = (): Parameters<NotificationService['post']>[1] => ({
    window: fakeWindow(),
    onActivate: vi.fn(),
  });
  const allOn = {
    question: true,
    approval: true,
    decision: true,
    finished: true,
    failed: true,
    monitor: true,
    plugin: true,
  };
  const withLog = (
    over: Partial<Settings> = {},
    notifier: ReturnType<typeof fakeNotifier> = fakeNotifier(),
  ) => ({
    notifier,
    service: new NotificationService(
      switches({ notificationEvents: allOn, ...over }),
      notifier,
      new NotificationLog(),
    ),
  });

  it.each(NOTIFICATION_EVENTS)(
    'with %s off posts every other event and logs why that one was not sent',
    (off) => {
      const { service, notifier } = withLog({
        notificationEvents: { ...allOn, [off]: false },
      });

      for (const kind of NOTIFICATION_EVENTS) {
        service.post({ ...notification, kind, title: kind }, target());
      }

      expect(notifier.posted.map((banner) => banner.title)).toEqual(
        NOTIFICATION_EVENTS.filter((kind) => kind !== off),
      );
      expect(
        service
          .readLog()
          .records.filter((record) => record.outcome === 'withheld'),
      ).toMatchObject([{ kind: off, reason: 'event-off' }]);
    },
  );

  it('opens the manager’s chat from the banner of a plugin’s message', () => {
    const { service, notifier } = withLog();
    const to = { window: fakeWindow(), onActivate: vi.fn() };

    service.post({ ...notification, kind: 'plugin', runId: '' }, to);
    notifier.click();

    expect(to.onActivate).toHaveBeenCalledWith({ kind: 'manager' });
  });

  it('posts a notice that is no thread event whatever the event switches say', () => {
    const { service, notifier } = withLog({
      notificationEvents: {
        question: false,
        approval: false,
        decision: false,
        finished: false,
        failed: false,
        monitor: false,
        plugin: false,
      },
    });

    service.post({ ...notification, kind: 'lessons' }, target());

    expect(notifier.posted).toHaveLength(1);
  });

  it('posts nothing about the thread on screen, and logs that it was watched', () => {
    const { service, notifier } = withLog();

    service.post({ ...notification, watched: true }, target());

    expect(notifier.posted).toEqual([]);
    expect(service.readLog().records).toMatchObject([
      { outcome: 'withheld', reason: 'watching', title: 'Refactor the parser' },
    ]);
  });

  it('logs a refusal by macOS with its words, and keeps it as the last answer', () => {
    const { service } = withLog(
      {},
      fakeNotifier(true, { shown: false, error: 'not allowed' }),
    );
    expect(service.readLog().verdict).toBeNull();

    service.post(notification, target());

    expect(service.readLog()).toMatchObject({
      verdict: { shown: false, error: 'not allowed' },
      records: [{ outcome: 'refused', error: 'not allowed' }],
    });
  });

  it('says a banner it took back was taken back, not merely sent', () => {
    const { service } = withLog();
    service.post(
      { ...notification, kind: 'finished', retractable: true },
      target(),
    );
    expect(service.readLog().records[0]?.outcome).toBe('shown');

    service.retract('run-1');

    expect(service.readLog().records[0]?.outcome).toBe('withdrawn');
  });

  it('keeps the newest twenty, newest first', () => {
    const { service } = withLog();
    for (let at = 0; at <= NOTIFICATION_LOG_SIZE; at += 1) {
      service.post({ ...notification, title: `n${at}` }, target());
    }

    const titles = service.readLog().records.map((record) => record.title);
    expect(titles).toHaveLength(NOTIFICATION_LOG_SIZE);
    expect(titles[0]).toBe(`n${NOTIFICATION_LOG_SIZE}`);
    expect(titles.at(-1)).toBe('n1');
  });

  it('a chatty monitor whose reports are off does not push the other rows out', () => {
    const { service } = withLog({
      notificationEvents: { ...allOn, monitor: false },
    });
    service.post(notification, target());
    for (let at = 0; at <= NOTIFICATION_LOG_SIZE; at += 1) {
      service.post({ ...notification, kind: 'monitor' }, target());
    }

    expect(service.readLog().records.map((record) => record.kind)).toEqual([
      'monitor',
      'question',
    ]);
  });
});
