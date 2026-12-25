import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  UPDATE_COMMAND,
  type UpdateFailure,
  type UpdateState,
} from '../shared/contracts';
import { UpdateFailureError } from '../shared/update-failure';
import type { InstallInput } from './update-installer';
import type { UpdateRecord, UpdateRecordStore } from './update-record';
import {
  createUpdateService,
  UpdateService,
  type UpdateServiceDeps,
} from './update-service';
import type { LatestRelease, ReleaseLookup } from './updater';

// `createUpdateService` (and only it) touches electron; the class under test
// takes every dependency as an argument.
const electron = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('electron', () => ({
  app: {
    getVersion: () => '1.0.0',
    isPackaged: true,
    getPath: () => '/tmp',
    relaunch: () => electron.calls.push('relaunch'),
    quit: () => electron.calls.push('quit'),
  },
  BrowserWindow: { getAllWindows: () => [] },
}));

const RELEASE: LatestRelease = {
  version: '1.4.0',
  zip: {
    name: 'Geniro-1.4.0-arm64-mac.zip',
    url: 'https://example.test/zip',
    size: null,
  },
  checksums: {
    name: 'SHA256SUMS.txt',
    url: 'https://example.test/sums',
    size: null,
  },
};

interface LogLine {
  level: string;
  message: string;
  context: Record<string, string>;
}

let broadcasts: UpdateState[];
let installed: InstallInput[];
let applied: string[];
let relaunched: number;
let swept: { workDir: string; bundlePath: string }[];
let logged: LogLine[];

function build(overrides: Partial<UpdateServiceDeps> = {}): UpdateService {
  broadcasts = [];
  installed = [];
  applied = [];
  relaunched = 0;
  swept = [];
  logged = [];
  return new UpdateService({
    currentVersion: () => '1.0.0',
    isPackaged: () => true,
    bundlePath: () => '/Applications/Geniro.app',
    workDir: () => '/tmp/updates',
    fetchLatest: (): Promise<ReleaseLookup> =>
      Promise.resolve({
        ok: true,
        release: RELEASE,
        published: RELEASE.version,
      }),
    install: async (input) => {
      installed.push(input);
    },
    apply: async (bundlePath) => {
      applied.push(bundlePath);
    },
    canWrite: () => Promise.resolve(true),
    sweep: (input) => {
      swept.push(input);
      return Promise.resolve([]);
    },
    relaunch: () => {
      relaunched += 1;
    },
    broadcast: (state) => broadcasts.push(state),
    log: (level, message, context) => logged.push({ level, message, context }),
    ...overrides,
  });
}

beforeEach(() => {
  vi.useRealTimers();
});

describe('UpdateService.check', () => {
  it('asks the feed for the picked channel and the running version, and holds a beta it cannot leave', async () => {
    const asked: unknown[] = [];
    const service = build({
      currentVersion: () => '1.449.1-beta.2',
      channel: () => 'stable',
      fetchLatest: (query) => {
        asked.push(query);
        return Promise.resolve({
          ok: true,
          release: null,
          published: '1.449.1',
          heldBeta: { latestStable: '1.449.1' },
        });
      },
    });

    const state = await service.check();

    expect(asked).toEqual([{ channel: 'stable', current: '1.449.1-beta.2' }]);
    expect(state).toMatchObject({
      phase: 'up-to-date',
      channel: 'stable',
      heldBeta: { latestStable: '1.449.1' },
    });
  });

  it('keeps the held state the same object across quiet checks, so nothing is re-broadcast', async () => {
    const service = build({
      currentVersion: () => '1.449.1-beta.2',
      fetchLatest: () =>
        Promise.resolve({
          ok: true,
          release: null,
          published: '1.449.1',
          heldBeta: { latestStable: '1.449.1' },
        }),
    });

    await service.check({ announce: false });
    const after = broadcasts.length;
    await service.check({ announce: false });

    expect(broadcasts.length).toBe(after);
  });

  it('a channel change says so at once and re-reads the feed for the new channel', async () => {
    let channel: 'stable' | 'beta' = 'stable';
    const asked: string[] = [];
    const service = build({
      channel: () => channel,
      fetchLatest: (query) => {
        asked.push(query.channel);
        return Promise.resolve({
          ok: true,
          release: RELEASE,
          published: RELEASE.version,
        });
      },
    });

    channel = 'beta';
    service.channelChanged();
    await vi.waitFor(() => expect(asked).toEqual(['beta']));

    expect(broadcasts[0]?.channel).toBe('beta');
  });

  it('offers a newer release, and says which version', async () => {
    const service = build();

    const state = await service.check();

    expect(state).toMatchObject({
      phase: 'available',
      version: '1.4.0',
      canInstall: true,
      message: null,
    });
    // The renderer is told it is working before the network call, not only
    // after it — otherwise a slow feed is a button that does nothing.
    expect(broadcasts[0]?.phase).toBe('checking');
  });

  it('reports up-to-date when the feed is not ahead of this build', async () => {
    const service = build({ currentVersion: () => '1.4.0' });

    const state = await service.check();

    expect(state).toMatchObject({ phase: 'up-to-date', version: '1.4.0' });
    // Genuinely current: nothing newer is published either, so there is nothing
    // to add. The message is what the next test is about.
    expect(state.message).toBeNull();
  });

  it('does not claim to be current while a newer tag is waiting on its archive', async () => {
    // REPORTED as "terminal not saying truth — there is a new version". A
    // release and its macOS archive are published in two steps, so between them
    // the newest INSTALLABLE release is an older one — and reading only that,
    // the app told a user on 1.4.0 they were up to date while 1.5.0 was on the
    // releases page. The publishing side of the same race is what `26e2e6f`
    // fixed; this is the reading side.
    const service = build({
      currentVersion: () => '1.4.0',
      fetchLatest: () =>
        Promise.resolve({ ok: true, release: RELEASE, published: '1.5.0' }),
    });

    const state = await service.check();

    // Still `up-to-date`: nothing is downloadable, so a phase that offers an
    // Update button would put a control on screen with nothing behind it.
    expect(state.phase).toBe('up-to-date');
    expect(state.message).toContain('1.5.0');
    expect(state.message).toContain('has not been uploaded yet');
  });

  it('says nothing extra when the newest published tag is the one running', async () => {
    // The guard is on `isNewerVersion`, not on "published differs from the
    // installable release": an EQUAL tag is the ordinary case every check
    // takes, and announcing it would put a permanent notice about the running
    // version on the Settings screen.
    const service = build({
      currentVersion: () => '1.4.0',
      fetchLatest: () =>
        Promise.resolve({ ok: true, release: RELEASE, published: '1.4.0' }),
    });

    expect((await service.check()).message).toBeNull();
  });

  it('carries the lookup failure through verbatim', async () => {
    const service = build({
      fetchLatest: () => Promise.resolve({ ok: false, error: 'HTTP 503' }),
    });

    expect(await service.check()).toMatchObject({
      phase: 'error',
      message: 'HTTP 503',
    });
  });

  it('does not check at all in an unpackaged build', async () => {
    const fetchLatest = vi.fn();
    const service = build({ isPackaged: () => false, fetchLatest });

    const state = await service.check();

    expect(fetchLatest).not.toHaveBeenCalled();
    expect(state.phase).toBe('idle');
  });

  it('names the update command when this copy cannot replace itself', async () => {
    const service = build({ canWrite: () => Promise.resolve(false) });

    const state = await service.check();

    // An app installed by another user, or on a read-only volume: still worth
    // announcing the release, but with the one command that can apply it.
    expect(state).toMatchObject({ phase: 'available', canInstall: false });
    expect(state.message).toContain(UPDATE_COMMAND);
  });
});

describe('UpdateService.install', () => {
  it('installs the release the user was offered, and WAITS to be told to restart', async () => {
    const service = build();
    await service.check();

    const state = await service.install();

    expect(installed).toHaveLength(1);
    expect(installed[0]?.release).toBe(RELEASE);
    expect(installed[0]?.bundlePath).toBe('/Applications/Geniro.app');
    expect(state.phase).toBe('ready');
    // The version the app now reports is the one on disk, not the one it
    // launched as.
    expect(state.currentVersion).toBe('1.4.0');
    // The reported ask. Restarting quits the app and takes the daemon and every
    // running turn with it, so the moment belongs to the user.
    expect(relaunched).toBe(0);

    service.relaunch();
    expect(relaunched).toBe(1);
  });

  it('puts the staged release in place only when the app QUITS, and only once', async () => {
    // Replacing the bundle under a running app left the renderer loading its
    // next screen from the new archive at the old one's offsets — REPORTED as
    // "Something went wrong. Unexpected token ')'" on opening Teams after
    // an update had installed. So an install stages, and the quit applies.
    const service = build();
    await service.check();
    await service.install();

    expect(service.hasStagedUpdate()).toBe(true);
    expect(applied).toEqual([]);

    expect(await service.applyStaged()).toBe(true);
    expect(applied).toEqual(['/Applications/Geniro.app']);
    // One attempt: this runs on the quit path, and a quit that retried a
    // failing swap would never finish.
    expect(service.hasStagedUpdate()).toBe(false);
    expect(await service.applyStaged()).toBe(false);
    expect(applied).toHaveLength(1);
  });

  it('has nothing to put in place when the install did not finish', async () => {
    const service = build({
      install: () => Promise.reject(new Error('checksum mismatch')),
    });
    await service.check();
    await service.install();

    expect(service.hasStagedUpdate()).toBe(false);
    expect(await service.applyStaged()).toBe(false);
    expect(applied).toEqual([]);
  });

  it('logs a swap that failed at quit, and does not try it again', async () => {
    const service = build({
      apply: () => Promise.reject(new Error('EXDEV: cross-device link')),
    });
    await service.check();
    await service.install();

    expect(await service.applyStaged()).toBe(false);
    expect(service.hasStagedUpdate()).toBe(false);
    const failure = logged.find(
      (l) => l.context.kind === 'update-apply-failed',
    );
    expect(failure?.level).toBe('error');
    expect(failure?.message).toContain('EXDEV');
  });

  it('does not re-offer a release it has already installed and is waiting to restart into', async () => {
    // REPORTED as an update that installs itself endlessly. `currentVersion` is
    // the RUNNING app's and does not change when a bundle is swapped — it
    // changes at the relaunch — so every check after a finished install finds
    // the same release still ahead of it and puts the app back to `available`.
    // The Restart button turns into an Update button, pressing it downloads and
    // swaps in the identical release, and the cycle repeats until the user
    // restarts by hand.
    let feeds = 0;
    const service = build({
      fetchLatest: (): Promise<ReleaseLookup> => {
        feeds += 1;
        return Promise.resolve({
          ok: true,
          release: RELEASE,
          published: RELEASE.version,
        });
      },
    });
    await service.check();
    expect(await service.install()).toMatchObject({ phase: 'ready' });
    const before = feeds;

    const state = await service.check();

    // Untouched — not merely "still offering 1.4.0", which `available` would
    // also satisfy while having replaced the only control that finishes the job.
    expect(state.phase).toBe('ready');
    expect(state.currentVersion).toBe('1.4.0');
    // And the feed was not even asked: there is nothing an answer could change
    // while a bundle is already on disk waiting for the restart.
    expect(feeds).toBe(before);
    // The install is still the one that ran, not one the check talked the app
    // into running again.
    expect(installed).toHaveLength(1);
  });

  it('will not restart when there is nothing installed to restart into', async () => {
    // A press outside `ready` would quit the app and come back on the same
    // build — indistinguishable from a crash.
    const service = build();
    await service.check();

    service.relaunch();

    expect(relaunched).toBe(0);
  });

  it('refuses when nothing has been offered, rather than installing "whatever is latest"', async () => {
    const service = build();

    const state = await service.install();

    expect(state.phase).toBe('error');
    expect(installed).toHaveLength(0);
    expect(relaunched).toBe(0);
  });

  it('leaves a running download alone when install is pressed again', async () => {
    let calls = 0;
    let started!: () => void;
    let finish!: () => void;
    const downloading = new Promise<void>((resolve) => {
      started = resolve;
    });
    const service = build({
      install: () => {
        calls += 1;
        started();
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      },
    });
    await service.check();

    const first = service.install();
    await downloading;

    // Neither a second download nor "there is no update ready to install" over
    // a running one — by then the phase IS `downloading`, so a readiness guard
    // consulted ahead of the busy latch would fail on the app's own state.
    expect((await service.install()).phase).toBe('downloading');
    expect(calls).toBe(1);

    finish();
    await first;
  });

  it('publishes download progress as it arrives', async () => {
    const service = build({
      install: async ({ onProgress, onStage }) => {
        onProgress?.({ fraction: 0.5, receivedBytes: 50, totalBytes: 100 });
        onProgress?.({ fraction: 1, receivedBytes: 100, totalBytes: 100 });
        onStage?.('unpacking');
      },
    });
    await service.check();

    await service.install();

    const progresses = broadcasts
      .filter((s) => s.phase === 'downloading')
      .map((s) => s.progress);
    expect(progresses).toContain(0.5);
    expect(progresses).toContain(1);
    expect(broadcasts.some((s) => s.phase === 'installing')).toBe(true);
  });

  it('does not relaunch into a failed install, and keeps the fallback command', async () => {
    const service = build({
      install: () => Promise.reject(new Error('checksum mismatch')),
    });
    await service.check();

    const state = await service.install();

    expect(state.phase).toBe('error');
    expect(state.message).toContain('checksum mismatch');
    expect(state.message).toContain(UPDATE_COMMAND);
    // Relaunching would restart the app onto the bundle it already had, which
    // reads as an update that silently did nothing.
    expect(relaunched).toBe(0);
  });

  it('recovers after a failed install — the next check can offer again', async () => {
    const service = build({
      install: () => Promise.reject(new Error('network down')),
    });
    await service.check();
    await service.install();

    // The `busy` latch must be released on the failure path, or the app is
    // stuck refusing every further check for the rest of the launch.
    expect((await service.check()).phase).toBe('available');
  });
});

describe('UpdateService scheduling', () => {
  it('checks on launch and on the interval, and stops when switched off', async () => {
    vi.useFakeTimers();
    const fetchLatest = vi.fn((): Promise<ReleaseLookup> =>
      Promise.resolve({
        ok: true,
        release: RELEASE,
        published: RELEASE.version,
      }),
    );
    const service = build({
      fetchLatest,
      intervalMs: 1000,
      launchDelayMs: 100,
    });

    service.start(true);
    expect(fetchLatest).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(fetchLatest).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchLatest).toHaveBeenCalledTimes(2);

    service.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchLatest).toHaveBeenCalledTimes(2);
  });

  it('says NOTHING to the renderer for a scheduled check that changes nothing', async () => {
    // REPORTED as the app appearing to re-render itself every so often. An
    // automatic check pushed `checking` and then its outcome at every window,
    // and `App` holds the subscription — so the whole renderer, transcript
    // included, re-rendered twice every five minutes to display a phase that
    // draws nothing (`footerUpdate` maps `checking` to `{kind:'none'}`) and
    // then a sentence identical to the one already on screen.
    vi.useFakeTimers();
    const service = build({
      intervalMs: 1000,
      launchDelayMs: 100,
      // Nothing new out there — the ordinary case, and the one that must be
      // completely silent.
      currentVersion: () => '1.4.0',
    });

    service.start(true);
    await vi.advanceTimersByTimeAsync(100);
    // The FIRST scheduled check still reports: `idle` → `up-to-date` is a real
    // change, and it is what fills in the version readout at launch.
    expect(broadcasts.map((s) => s.phase)).toEqual(['up-to-date']);

    await vi.advanceTimersByTimeAsync(5000);

    // Five more checks, all landing on the state already published. Not one of
    // them reaches a window.
    expect(broadcasts.map((s) => s.phase)).toEqual(['up-to-date']);
  });

  it('still tells the renderer a check the USER pressed has started', async () => {
    // The other half of the same rule: the Settings button reads "Checking…"
    // and disables itself off this phase, so suppressing it for every check
    // would answer a press with nothing visible.
    const service = build({ currentVersion: () => '1.4.0' });

    await service.check();

    expect(broadcasts.map((s) => s.phase)).toEqual(['checking', 'up-to-date']);
  });

  it('schedules nothing when the user has switched automatic checks off', async () => {
    vi.useFakeTimers();
    const fetchLatest = vi.fn((): Promise<ReleaseLookup> =>
      Promise.resolve({
        ok: true,
        release: RELEASE,
        published: RELEASE.version,
      }),
    );
    const service = build({ fetchLatest, intervalMs: 1000, launchDelayMs: 10 });

    service.start(false);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(fetchLatest).not.toHaveBeenCalled();
    // …but a MANUAL check still works: the switch governs what the app does by
    // itself, not what the user may ask for.
    await service.check();
    expect(fetchLatest).toHaveBeenCalledTimes(1);
  });

  it('schedules nothing in an unpackaged build even when the setting is on', async () => {
    vi.useFakeTimers();
    const fetchLatest = vi.fn();
    const service = build({
      isPackaged: () => false,
      fetchLatest,
      intervalMs: 1000,
      launchDelayMs: 10,
    });

    service.start(true);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(fetchLatest).not.toHaveBeenCalled();
  });
});

describe('UpdateService deadlines', () => {
  /**
   * REPORTED: the app sat on one non-terminal phase and never left it. Main
   * owns this state and pushes it at every window, so reloading the renderer
   * only re-read the same wedged value — the only recourse was quitting the
   * app, which nothing anywhere tells the user. These four pin the escape.
   */
  it('gives up on a check that never answers, instead of holding `checking` for the rest of the launch', async () => {
    vi.useFakeTimers();
    let hang = true;
    let answer!: (lookup: ReleaseLookup) => void;
    const service = build({
      checkDeadlineMs: 1000,
      fetchLatest: () =>
        hang
          ? new Promise<ReleaseLookup>((resolve) => {
              answer = resolve;
            })
          : Promise.resolve({
              ok: true,
              release: RELEASE,
              published: RELEASE.version,
            }),
    });

    void service.check();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.getState().phase).toBe('checking');

    await vi.advanceTimersByTimeAsync(1000);
    expect(service.getState().phase).toBe('error');
    expect(service.getState().message).toContain('did not finish');

    // The abandoned call answering late must not overwrite the failure the
    // user has already been shown — and may already have acted on.
    answer({ ok: true, release: RELEASE, published: RELEASE.version });
    await vi.advanceTimersByTimeAsync(0);
    expect(service.getState().phase).toBe('error');

    // …while the latch is free, so the app is usable again without a quit.
    hang = false;
    expect((await service.check()).phase).toBe('available');
  });

  it('re-arms the download budget on every chunk, then gives up once nothing more arrives', async () => {
    vi.useFakeTimers();
    let tick!: () => void;
    const service = build({
      downloadStallMs: 1000,
      install: ({ onProgress }) => {
        // A transfer the server declared no length for: `fraction` stays null
        // the whole way, so a budget re-armed off the PUBLISHED progress —
        // which never changes here — would give up on a healthy stream.
        tick = () =>
          onProgress?.({ fraction: null, receivedBytes: 1, totalBytes: null });
        return new Promise<void>(() => {});
      },
    });
    await service.check();

    void service.install();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.getState().phase).toBe('downloading');

    await vi.advanceTimersByTimeAsync(800);
    tick();
    await vi.advanceTimersByTimeAsync(800);
    // 1600ms in on a 1000ms budget, and still going: the chunk moved it.
    expect(service.getState().phase).toBe('downloading');

    // The SECOND chunk changes no published progress at all — null was already
    // broadcast by the first — so this is the tick a budget re-armed off the
    // emitted state would miss, giving up at 1800ms on a live download.
    tick();
    await vi.advanceTimersByTimeAsync(800);
    expect(service.getState().phase).toBe('downloading');
    expect(
      broadcasts.filter(
        (b) => b.phase === 'downloading' && b.progress === null,
      ),
    ).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(service.getState()).toMatchObject({
      phase: 'error',
      progress: null,
      // WHICH phase died, kept across the transition into `error` — the
      // renderer's lead sentence is built from it, and without it every
      // failure read "The update could not be installed." including this one,
      // which never installed anything.
      failedPhase: 'downloading',
    });
    expect(service.getState().message).toContain('made no progress');
    expect(service.getState().message).toContain(UPDATE_COMMAND);
  });

  it('hands `installing` a budget of its own — a swap reports no progress to re-arm with', async () => {
    vi.useFakeTimers();
    const service = build({
      downloadStallMs: 1000,
      installDeadlineMs: 5000,
      install: ({ onStage }) => {
        onStage?.('unpacking');
        return new Promise<void>(() => {});
      },
    });
    await service.check();

    void service.install();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.getState().phase).toBe('installing');

    // Well past the download's stall budget, which no longer applies.
    await vi.advanceTimersByTimeAsync(2000);
    expect(service.getState().phase).toBe('installing');

    await vi.advanceTimersByTimeAsync(4000);
    expect(service.getState().phase).toBe('error');
    expect(service.getState().message).toContain('installing did not finish');
  });

  it('CANCELS the attempt it abandons, and refuses the answer it eventually gives', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    let signal: AbortSignal | undefined;
    const service = build({
      downloadStallMs: 1000,
      install: (input) => {
        signal = input.signal;
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      },
    });
    await service.check();

    void service.install();
    await vi.advanceTimersByTimeAsync(1000);

    expect(service.getState().phase).toBe('error');
    // Ignoring a wedged install is not enough: the user can retry the moment
    // the app frees up, and a swap still running underneath would be a second
    // `ditto` writing the same bundle.
    expect(signal?.aborted).toBe(true);

    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.getState().phase).toBe('error');
    expect(relaunched).toBe(0);
    // …and it staged nothing a quit would then put in place.
    expect(service.hasStagedUpdate()).toBe(false);
  });
});

describe('UpdateService channel change', () => {
  const BETA: LatestRelease = { ...RELEASE, version: '1.4.0-beta.3' };

  function onBeta(overrides: Partial<UpdateServiceDeps> = {}): {
    service: UpdateService;
    backToStable: () => void;
  } {
    let channel: 'stable' | 'beta' = 'beta';
    const service = build({
      channel: () => channel,
      fetchLatest: (query) =>
        Promise.resolve(
          query.channel === 'beta'
            ? { ok: true, release: BETA, published: BETA.version }
            : { ok: true, release: null, published: '1.0.0' },
        ),
      ...overrides,
    });
    return {
      service,
      backToStable: () => {
        channel = 'stable';
        service.channelChanged();
      },
    };
  }

  it('drops a beta that waits for the quit once Stable is picked again', async () => {
    const { service, backToStable } = onBeta();
    await service.check();
    expect(await service.install()).toMatchObject({ phase: 'ready' });

    backToStable();

    expect(service.hasStagedUpdate()).toBe(false);
    expect(service.getState().phase).toBe('checking');
    await vi.waitFor(() =>
      expect(service.getState()).toMatchObject({
        phase: 'up-to-date',
        channel: 'stable',
        currentVersion: '1.0.0',
      }),
    );
    expect(await service.applyStaged()).toBe(false);
    expect(applied).toEqual([]);
    service.relaunch();
    expect(relaunched).toBe(0);
  });

  it('cancels a beta still downloading, and stages nothing when it finishes anyway', async () => {
    let finish: () => void = () => undefined;
    let signal: AbortSignal | undefined;
    const { service, backToStable } = onBeta({
      install: (input) => {
        signal = input.signal;
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      },
    });
    await service.check();
    const installing = service.install();
    await vi.waitFor(() => expect(signal).toBeDefined());

    backToStable();
    expect(signal?.aborted).toBe(true);
    finish();
    await installing;

    await vi.waitFor(() => expect(service.getState().phase).toBe('up-to-date'));
    expect(service.hasStagedUpdate()).toBe(false);
  });

  it('never offers the answer of a check begun for the old channel', async () => {
    let answerBeta: (lookup: ReleaseLookup) => void = () => undefined;
    const { service, backToStable } = onBeta({
      fetchLatest: (query) =>
        query.channel === 'beta'
          ? new Promise((resolve) => {
              answerBeta = resolve;
            })
          : Promise.resolve({ ok: true, release: null, published: '1.0.0' }),
    });
    const pressed = service.check();

    backToStable();
    await vi.waitFor(() => expect(service.getState().phase).toBe('up-to-date'));
    answerBeta({ ok: true, release: BETA, published: BETA.version });
    await pressed;

    expect(service.getState().phase).toBe('up-to-date');
    expect(broadcasts.map((state) => state.phase)).not.toContain('available');
  });

  it('keeps a stable release that waits for the quit', async () => {
    const { service, backToStable } = onBeta({
      fetchLatest: () =>
        Promise.resolve({
          ok: true,
          release: RELEASE,
          published: RELEASE.version,
        }),
    });
    await service.check();
    await service.install();

    backToStable();

    expect(service.getState()).toMatchObject({
      phase: 'ready',
      channel: 'stable',
    });
    expect(service.hasStagedUpdate()).toBe(true);
  });
});

describe('UpdateService retry', () => {
  it('retries the release the user was offered when the first attempt failed', async () => {
    let attempts = 0;
    const service = build({
      install: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('network down');
        }
      },
    });
    await service.check();
    expect((await service.install()).phase).toBe('error');

    // The rail's Retry control IS this call, and by then the phase is `error`.
    // A guard that accepted `available` alone made that button do nothing but
    // restate its own refusal.
    const state = await service.install();

    expect(attempts).toBe(2);
    expect(state).toMatchObject({ phase: 'ready', currentVersion: '1.4.0' });
  });

  it('refuses a retry when the failure was a CHECK — there is no release to install', async () => {
    const service = build({
      fetchLatest: () => Promise.resolve({ ok: false, error: 'HTTP 503' }),
    });
    await service.check();
    expect(service.getState().phase).toBe('error');

    // Accepting `error` widened the door only for an attempt that had
    // something to install; a check that failed never held a release, and
    // "install whatever is latest" is not what the user pressed.
    expect((await service.install()).message).toBe(
      'there is no update ready to install',
    );
    expect(installed).toHaveLength(0);
  });
});

describe('UpdateService.sweepDebris', () => {
  it('clears what previous updates left on disk, and says where it can be read back', async () => {
    const service = build({
      sweep: (input) => {
        swept.push(input);
        return Promise.resolve([
          '/tmp/updates/update-aaa',
          '/Applications/Geniro.app.old-111',
        ]);
      },
    });

    expect(await service.sweepDebris()).toHaveLength(2);
    expect(swept).toEqual([
      {
        workDir: '/tmp/updates',
        bundlePath: '/Applications/Geniro.app',
        currentVersion: '1.0.0',
      },
    ]);
    expect(logged.at(-1)?.message).toContain('Geniro.app.old-111');
  });

  it('sweeps nothing in an unpackaged build, where no bundle was ever replaced', async () => {
    const service = build({ isPackaged: () => false });

    expect(await service.sweepDebris()).toEqual([]);
    expect(swept).toEqual([]);
  });

  it('will not delete the scratch directory a running download is writing into', async () => {
    const service = build({ install: () => new Promise<void>(() => {}) });
    await service.check();
    void service.install();

    expect(await service.sweepDebris()).toEqual([]);
    expect(swept).toEqual([]);
  });
});

describe('UpdateService reporting', () => {
  it('writes a failed install where the user can actually read it back', async () => {
    // The gap beside the wedge, and why it could not be diagnosed: a packaged
    // Finder launch discards main's stdout, so nothing about a failed update
    // reached any file — the day of the reported failure held no record of it
    // anywhere on the machine.
    const service = build({
      install: () => Promise.reject(new Error('checksum mismatch')),
    });
    await service.check();
    await service.install();

    expect(
      logged.some((l) => l.context.kind === 'update-install-started'),
    ).toBe(true);
    const failure = logged.find(
      (l) => l.context.kind === 'update-install-failed',
    );
    expect(failure?.level).toBe('error');
    expect(failure?.message).toContain('checksum mismatch');
  });

  it('keeps a standing offer when a scheduled check fails, and logs the failure', async () => {
    let feedUp = true;
    const service = build({
      fetchLatest: () =>
        Promise.resolve(
          feedUp
            ? { ok: true, release: RELEASE, published: RELEASE.version }
            : { ok: false, error: 'release feed returned HTTP 504' },
        ),
    });
    await service.check();
    expect(service.getState().phase).toBe('available');
    const pushed = broadcasts.length;

    feedUp = false;
    await service.check({ announce: false });
    await service.check({ announce: false });

    expect(service.getState()).toMatchObject({
      phase: 'available',
      version: '1.4.0',
      failedPhase: null,
      lastFailure: { step: 'check', error: 'release feed returned HTTP 504' },
    });
    // One push for the episode, however many checks fail in it.
    expect(broadcasts).toHaveLength(pushed + 1);
    expect(
      logged.find((l) => l.context.kind === 'update-check-failed')?.message,
    ).toContain('HTTP 504');
  });

  it('keeps "up to date" when a scheduled check fails', async () => {
    let feedUp = true;
    const service = build({
      currentVersion: () => '1.4.0',
      fetchLatest: () =>
        Promise.resolve(
          feedUp
            ? { ok: true, release: RELEASE, published: RELEASE.version }
            : { ok: false, error: 'release feed returned HTTP 504' },
        ),
    });
    await service.check();
    expect(service.getState().phase).toBe('up-to-date');

    feedUp = false;
    await service.check({ announce: false });

    expect(service.getState().phase).toBe('up-to-date');
  });

  it('reports a failed check the user pressed, over a standing offer', async () => {
    let feedUp = true;
    const service = build({
      fetchLatest: () =>
        Promise.resolve(
          feedUp
            ? { ok: true, release: RELEASE, published: RELEASE.version }
            : { ok: false, error: 'release feed returned HTTP 504' },
        ),
    });
    await service.check();

    feedUp = false;
    await service.check();

    expect(service.getState()).toMatchObject({
      phase: 'error',
      failedPhase: 'checking',
      message: 'release feed returned HTTP 504',
    });
  });

  it('keeps the state and frees the latch when a scheduled check never answers', async () => {
    vi.useFakeTimers();
    let hang = false;
    const service = build({
      checkDeadlineMs: 1000,
      fetchLatest: () =>
        hang
          ? new Promise<ReleaseLookup>(() => {})
          : Promise.resolve({
              ok: true,
              release: RELEASE,
              published: RELEASE.version,
            }),
    });
    await service.check();
    expect(service.getState().phase).toBe('available');

    hang = true;
    void service.check({ announce: false });
    await vi.advanceTimersByTimeAsync(1000);

    expect(service.getState().phase).toBe('available');
    expect(
      logged.find((l) => l.context.kind === 'update-timed-out')?.message,
    ).toContain('did not finish');

    hang = false;
    await service.check();
    expect(service.getState().phase).toBe('available');
    expect(
      logged.filter((l) => l.context.kind === 'update-timed-out'),
    ).toHaveLength(1);
  });

  it('writes the check failure the user never sees a banner for', async () => {
    const service = build({
      fetchLatest: () => Promise.resolve({ ok: false, error: 'HTTP 503' }),
    });

    await service.check();

    // A background check failing is deliberately NOT put in the status row —
    // which leaves the log as the only place it is recorded at all.
    expect(
      logged.find((l) => l.context.kind === 'update-check-failed'),
    ).toMatchObject({ level: 'warn' });
  });
});

describe('UpdateService scheduled check failures in the log', () => {
  let lookup: ReleaseLookup;
  const failures = () =>
    logged.filter((l) => l.context.kind === 'update-check-failed');
  const scheduledService = () =>
    build({ fetchLatest: () => Promise.resolve(lookup) });
  const fresh: ReleaseLookup = {
    ok: true,
    release: RELEASE,
    published: RELEASE.version,
  };
  const http504: ReleaseLookup = {
    ok: false,
    error: 'release feed returned HTTP 504',
  };
  const dnsDown: ReleaseLookup = {
    ok: false,
    error: 'fetch failed',
    cause: new TypeError('fetch failed', {
      cause: {
        code: 'ENOTFOUND',
        message: 'getaddrinfo ENOTFOUND github.com',
      },
    }),
  };

  it('logs a repeated scheduled failure once', async () => {
    const service = scheduledService();
    lookup = http504;

    await service.check({ announce: false });
    await service.check({ announce: false });

    expect(failures()).toHaveLength(1);
  });

  it('logs a scheduled failure again when its reason or code changes', async () => {
    const service = scheduledService();
    lookup = http504;
    await service.check({ announce: false });

    lookup = dnsDown;
    await service.check({ announce: false });

    expect(failures()).toHaveLength(2);
    expect(failures()[1]?.context).toMatchObject({
      reason: 'offline',
      code: 'ENOTFOUND',
    });
  });

  it('logs a repeated failure again after a check that succeeded in between', async () => {
    const service = scheduledService();
    lookup = http504;
    await service.check({ announce: false });
    lookup = fresh;
    await service.check({ announce: false });

    lookup = http504;
    await service.check({ announce: false });

    expect(failures()).toHaveLength(2);
  });
});

describe('createUpdateService', () => {
  beforeEach(() => {
    Object.assign(process, { getSystemVersion: () => '15.0' });
  });
  afterEach(() => {
    Reflect.deleteProperty(process, 'getSystemVersion');
  });

  it("tells its caller the coming quit is the update's relaunch, before quitting", () => {
    // The quit is what stops the daemon; told after it, the supervisor would
    // already have recorded the stop as the user's own quit.
    electron.calls.length = 0;
    const service = createUpdateService(
      () => undefined,
      () => electron.calls.push('before-relaunch'),
    );

    (service as unknown as { deps: UpdateServiceDeps }).deps.relaunch();

    expect(electron.calls).toEqual(['before-relaunch', 'quit']);
  });
});

function recordStore(initial: UpdateRecord | null = null): {
  store: UpdateRecordStore;
  writes: UpdateRecord[];
  cleared: () => number;
} {
  let current = initial;
  let clears = 0;
  const writes: UpdateRecord[] = [];
  return {
    store: {
      read: () => current,
      write: (record) => {
        current = record;
        writes.push(record);
      },
      clear: () => {
        current = null;
        clears += 1;
      },
    },
    writes,
    cleared: () => clears,
  };
}

describe('UpdateService failure record', () => {
  it('keeps the reason and code of a failed manual check', async () => {
    const service = build({
      fetchLatest: () =>
        Promise.resolve({
          ok: false,
          error: 'fetch failed',
          cause: new TypeError('fetch failed', {
            cause: {
              code: 'ENOTFOUND',
              message: 'getaddrinfo ENOTFOUND github.com',
            },
          }),
        }),
    });

    await service.check();

    expect(service.getState()).toMatchObject({
      phase: 'error',
      lastFailure: {
        step: 'check',
        reason: 'offline',
        code: 'ENOTFOUND',
        error: 'fetch failed: getaddrinfo ENOTFOUND github.com',
        fromVersion: '1.0.0',
        toVersion: null,
      },
    });
  });

  it('keeps a failed scheduled check out of the status, and hands it to Settings and the log', async () => {
    const service = build({
      fetchLatest: () => Promise.resolve({ ok: false, error: 'HTTP 504' }),
    });

    await service.check({ announce: false });

    expect(service.getState()).toMatchObject({
      phase: 'idle',
      lastFailure: { step: 'check', error: 'HTTP 504' },
    });
    expect(
      logged.find((l) => l.context.kind === 'update-check-failed'),
    ).toMatchObject({
      level: 'warn',
      message: 'check: failed (scheduled check) — unknown: HTTP 504',
    });
  });

  it('clears a scheduled check’s failure once a scheduled check succeeds', async () => {
    let up = false;
    const service = build({
      currentVersion: () => '1.4.0',
      fetchLatest: () =>
        Promise.resolve(
          up
            ? { ok: true, release: RELEASE, published: RELEASE.version }
            : { ok: false, error: 'HTTP 504' },
        ),
    });
    await service.check({ announce: false });

    up = true;
    await service.check({ announce: false });

    expect(service.getState().lastFailure).toBeNull();
  });

  it('never replaces or clears a failed install with a scheduled check', async () => {
    let up = true;
    const service = build({
      install: () => Promise.reject(new Error('ditto: Archive read error')),
      fetchLatest: () =>
        Promise.resolve(
          up
            ? { ok: true, release: RELEASE, published: RELEASE.version }
            : { ok: false, error: 'HTTP 504' },
        ),
    });
    await service.check();
    await service.install();
    const failed = service.getState().lastFailure;
    expect(failed?.step).not.toBe('check');

    up = false;
    await service.check({ announce: false });
    expect(service.getState().lastFailure).toEqual(failed);

    up = true;
    await service.check({ announce: false });
    expect(service.getState().lastFailure).toEqual(failed);
  });

  it('hands a scheduled check that never answered to Settings, once an episode', async () => {
    vi.useFakeTimers();
    const service = build({
      checkDeadlineMs: 1000,
      fetchLatest: () => new Promise<ReleaseLookup>(() => {}),
    });

    for (let i = 0; i < 2; i += 1) {
      void service.check({ announce: false });
      await vi.advanceTimersByTimeAsync(1000);
    }

    expect(service.getState().lastFailure).toMatchObject({
      step: 'check',
      reason: 'timeout',
    });
    expect(
      logged.filter((l) => l.context.kind === 'update-timed-out'),
    ).toHaveLength(1);
    expect(broadcasts).toHaveLength(1);
  });

  it('records a failed install at the step it was in, between the two versions', async () => {
    const service = build({
      install: async ({ onStage }) => {
        onStage?.('unpacking');
        throw new Error('ditto: Archive read error');
      },
    });
    await service.check();

    await service.install();

    expect(service.getState().lastFailure).toMatchObject({
      step: 'unpack',
      reason: 'corrupt-archive',
      error: 'ditto: Archive read error',
      fromVersion: '1.0.0',
      toVersion: '1.4.0',
    });
  });

  it('records a stalled download as a timeout once its watchdog gives up', async () => {
    vi.useFakeTimers();
    const service = build({
      downloadStallMs: 1000,
      install: () => new Promise<void>(() => {}),
    });
    await service.check();

    void service.install();
    await vi.advanceTimersByTimeAsync(1000);

    expect(service.getState().lastFailure).toMatchObject({
      step: 'download',
      reason: 'timeout',
      toVersion: '1.4.0',
    });
  });

  it('clears the failure once a later install succeeds', async () => {
    let attempts = 0;
    const service = build({
      install: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject(new Error('network down'))
          : Promise.resolve();
      },
    });
    await service.check();
    await service.install();
    expect(service.getState().lastFailure).not.toBeNull();

    expect(await service.install()).toMatchObject({
      phase: 'ready',
      lastFailure: null,
    });
  });

  it('logs a second install press as already running, and changes nothing', async () => {
    let started!: () => void;
    const downloading = new Promise<void>((resolve) => {
      started = resolve;
    });
    let finish!: () => void;
    const service = build({
      install: () => {
        started();
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      },
    });
    await service.check();
    const first = service.install();
    await downloading;
    const pushed = broadcasts.length;

    await service.install();

    expect(broadcasts).toHaveLength(pushed);
    expect(
      logged.find((l) => l.context.kind === 'update-already-running'),
    ).toMatchObject({
      level: 'info',
      message:
        'an update was asked for while one is already in progress (downloading)',
    });
    finish();
    await first;
  });

  it('takes the reason for a bundle that cannot be replaced from the probe that found it', async () => {
    const service = build({
      canWrite: () => Promise.resolve(false),
      writeProblem: () =>
        Promise.resolve(
          new UpdateFailureError(
            'no-permission',
            '/Applications is not writable by this user (EACCES)',
            { code: 'EACCES', path: '/Applications' },
          ),
        ),
    });
    await service.check();

    const state = await service.install();

    expect(state).toMatchObject({
      phase: 'error',
      lastFailure: {
        step: 'download',
        reason: 'no-permission',
        code: 'EACCES',
        path: '/Applications',
        toVersion: '1.4.0',
      },
    });
    expect(state.message).toContain(UPDATE_COMMAND);
  });

  it('writes a put-in-place as applying, then applied', async () => {
    const records = recordStore();
    const service = build({
      record: records.store,
      now: () => new Date('2026-12-04T10:00:00.000Z'),
    });
    await service.check();
    await service.install();

    await service.applyStaged();

    expect(records.writes.map((r) => r.status)).toEqual([
      'applying',
      'applied',
    ]);
    expect(records.writes.at(-1)).toMatchObject({
      fromVersion: '1.0.0',
      toVersion: '1.4.0',
      failure: null,
      at: '2026-12-04T10:00:00.000Z',
    });
  });

  it('writes a put-in-place the system refused as failed, at the apply step', async () => {
    const records = recordStore();
    const service = build({
      record: records.store,
      apply: () =>
        Promise.reject(
          Object.assign(
            new Error(
              "EPERM: operation not permitted, rename '/Applications/Geniro.app'",
            ),
            { code: 'EPERM', path: '/Applications/Geniro.app' },
          ),
        ),
    });
    await service.check();
    await service.install();

    expect(await service.applyStaged()).toBe(false);

    expect(records.writes.at(-1)).toMatchObject({
      status: 'failed',
      failure: {
        step: 'apply',
        reason: 'no-permission',
        code: 'EPERM',
        path: '/Applications/Geniro.app',
        fromVersion: '1.0.0',
        toVersion: '1.4.0',
      },
    });
  });

  it('shows a failed put-in-place from the last launch as the last attempt', () => {
    const failure: UpdateFailure = {
      step: 'apply',
      reason: 'no-permission',
      error:
        "EPERM: operation not permitted, rename '/Applications/Geniro.app'",
      code: 'EPERM',
      path: '/Applications/Geniro.app',
      at: '2026-12-04T10:00:00.000Z',
      fromVersion: '1.0.0',
      toVersion: '1.4.0',
      neededBytes: null,
      freeBytes: null,
    };
    const records = recordStore({
      status: 'failed',
      fromVersion: '1.0.0',
      toVersion: '1.4.0',
      at: '2026-12-04T10:00:00.000Z',
      failure,
    });
    const service = build({ record: records.store });

    service.restoreLastAttempt();

    expect(service.getState().lastFailure).toEqual(failure);
    expect(broadcasts.at(-1)?.lastFailure).toEqual(failure);
    expect(
      logged.find((l) => l.context.kind === 'update-apply-failed'),
    ).toMatchObject({ level: 'error' });
  });

  it('counts a record still at applying as a put-in-place that never finished', () => {
    const records = recordStore({
      status: 'applying',
      fromVersion: '1.0.0',
      toVersion: '1.4.0',
      at: '2026-12-04T10:00:00.000Z',
      failure: null,
    });
    const service = build({ record: records.store });

    service.restoreLastAttempt();

    expect(records.writes.at(-1)).toMatchObject({
      status: 'failed',
      failure: {
        step: 'apply',
        error: 'Geniro quit before 1.4.0 was put in place',
      },
    });
    expect(service.getState().lastFailure).toMatchObject({
      step: 'apply',
      fromVersion: '1.0.0',
      toVersion: '1.4.0',
    });
  });

  it('clears the record of an update that is already running', () => {
    const records = recordStore({
      status: 'applied',
      fromVersion: '0.9.0',
      toVersion: '1.0.0',
      at: '2026-12-04T10:00:00.000Z',
      failure: null,
    });
    const service = build({ record: records.store });

    service.restoreLastAttempt();

    expect(records.cleared()).toBe(1);
    expect(service.getState().lastFailure).toBeNull();
  });

  it('pins a migration failure on the update that has just run', () => {
    const records = recordStore({
      status: 'applied',
      fromVersion: '0.9.0',
      toVersion: '1.0.0',
      at: '2026-12-04T10:00:00.000Z',
      failure: null,
    });
    const service = build({ record: records.store });
    service.restoreLastAttempt();

    service.noteMigrationFailure('the database could not be upgraded to v12');

    expect(service.getState().lastFailure).toMatchObject({
      step: 'relaunch',
      reason: 'migration-failed',
      error: 'the database could not be upgraded to v12',
      toVersion: '1.0.0',
    });
  });

  it.each(['0.9.5', '1.0.0'])(
    'clears a failed record of %s, which is not newer than the running app, without a failure',
    (toVersion) => {
      const records = recordStore({
        status: 'failed',
        fromVersion: '0.9.0',
        toVersion,
        at: '2026-12-04T10:00:00.000Z',
        failure: null,
      });
      const service = build({ record: records.store });

      service.restoreLastAttempt();

      expect(records.cleared()).toBe(1);
      expect(service.getState().lastFailure).toBeNull();
      expect(broadcasts).toHaveLength(0);
    },
  );

  it('treats an applied record for a version newer than the running app as a failure, and rewrites it', () => {
    const records = recordStore({
      status: 'applied',
      fromVersion: '1.0.0',
      toVersion: '1.1.0',
      at: '2026-12-04T10:00:00.000Z',
      failure: null,
    });
    const service = build({ record: records.store });

    service.restoreLastAttempt();

    expect(records.writes.at(-1)).toMatchObject({
      status: 'failed',
      failure: { step: 'apply', fromVersion: '1.0.0', toVersion: '1.1.0' },
    });
    expect(service.getState().lastFailure).toMatchObject({
      step: 'apply',
      toVersion: '1.1.0',
    });
  });

  it('ignores a migration failure when no update has just been applied', () => {
    const service = build();

    service.noteMigrationFailure('the database could not be upgraded');

    expect(service.getState().lastFailure).toBeNull();
    expect(broadcasts).toHaveLength(0);
  });

  it('writes each step with its start, and its duration when it ends', async () => {
    let clock = Date.parse('2026-12-04T10:00:00.000Z');
    const service = build({
      now: () => new Date(clock),
      install: async ({ onStage }) => {
        clock += 2000;
        onStage?.('unpacking');
        clock += 1500;
      },
    });
    await service.check();

    await service.install();

    expect(
      logged.map((l) => l.message).filter((m) => /^(download|unpack):/.test(m)),
    ).toEqual([
      'download: started (Geniro 1.4.0)',
      'download: done in 2.0s',
      'unpack: started (Geniro 1.4.0)',
      'unpack: done in 1.5s',
    ]);
    expect(
      logged.find((l) => l.message === 'download: done in 2.0s')?.context,
    ).toMatchObject({ step: 'download', durationMs: '2000', version: '1.4.0' });
  });
});
