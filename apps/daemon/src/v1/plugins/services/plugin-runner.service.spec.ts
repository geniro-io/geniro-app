import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';

import type { RunDao } from '../../agents/dao/run.dao';
import type { ProcessRegistry } from '../../agents/services/process-registry';
import type {
  ManagedCommandOptions,
  ManagedCommandResult,
} from '../../agents/utils/managed-command';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { PluginEventBus } from './plugin-events.bus';
import { PluginRunnerService } from './plugin-runner.service';
import { PluginStoreService } from './plugin-store.service';

const COMMAND = 'echo {"ok":true}';
const VIEW = [
  { id: 'root', component: 'Column', children: ['title'] },
  { id: 'title', component: 'Text', text: { '@path': '/title' } },
];
const ROW_BUTTON_VIEW = [
  {
    id: 'root',
    component: 'List',
    children: { componentId: 'row', path: '/data/items' },
  },
  { id: 'row', component: 'Card', child: 'cells' },
  { id: 'cells', component: 'Row', children: ['rollback'] },
  {
    id: 'rollback',
    component: 'Button',
    child: 'label',
    action: { event: { name: 'rollback' } },
  },
  { id: 'label', component: 'Text', text: 'Rollback' },
];
const TEN_MINUTES_MS = 600_000;

type RunRow = { id: string; cwd: string | null };

function result(
  change: Partial<ManagedCommandResult> = {},
): ManagedCommandResult {
  return {
    code: 0,
    stdout: '{"ok":true}',
    stderr: '',
    timedOut: false,
    output: '',
    ...change,
  };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('PluginRunnerService', () => {
  let root: string;
  let work: string;
  let other: string;
  let worktree: string;
  let store: PluginStoreService;
  let runs: Map<string, RunRow>;
  let rootOf: Map<string, string>;
  let calls: ManagedCommandOptions[];
  let respond: (
    options: ManagedCommandOptions,
  ) => Promise<ManagedCommandResult>;
  let runner: PluginRunnerService;
  let events: PluginEventBus;

  const folder = async (name: string): Promise<string> => {
    await mkdir(join(root, name));
    return realpath(join(root, name));
  };

  const plugin = (change: Record<string, unknown> = {}): string =>
    stringify({
      name: 'Deploys',
      folders: [work],
      command: COMMAND,
      view: VIEW,
      ...change,
    });

  const approvedPlugin = (slug: string, change: Record<string, unknown> = {}) =>
    store.write(slug, plugin(change), { approve: true });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'geniro-plugin-run-'));
    work = await folder('work');
    other = await folder('other');
    worktree = await folder('worktree');
    store = new PluginStoreService({ pluginsDir: join(root, 'plugins') });
    runs = new Map<string, RunRow>([['run-1', { id: 'run-1', cwd: work }]]);
    rootOf = new Map();
    calls = [];
    respond = async () => result();

    const runDao = {
      getById: async (id: string) => runs.get(id) ?? null,
    } as unknown as RunDao;
    const roots = {
      rootsOf: async () => new Map(rootOf),
    } as unknown as ProjectRootsService;
    events = new PluginEventBus();
    runner = new PluginRunnerService(
      store,
      {} as unknown as ProcessRegistry,
      runDao,
      roots,
      events,
    );
    runner.useCommandRunner((options) => {
      calls.push(options);
      return respond(options);
    });
  });

  afterEach(async () => {
    // A press refreshes the data behind it; what that still runs after this
    // test must not reach the next one's calls.
    runner.useCommandRunner(async () => result());
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  });

  describe('running a command', () => {
    it('refuses a run in a folder the plugin is not set to show in', async () => {
      await approvedPlugin('deploys');
      runs.set('run-2', { id: 'run-2', cwd: other });

      await expect(runner.run('deploys', 'run-2')).rejects.toMatchObject({
        errorCode: 'PLUGIN_FOLDER_MISMATCH',
      });
      expect(calls).toEqual([]);
    });

    it('runs the approved command in the run folder', async () => {
      await approvedPlugin('deploys');

      const run = await runner.run('deploys', 'run-1');

      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        label: 'plugin:deploys',
        command: '/bin/sh',
        args: ['-c', COMMAND],
        cwd: work,
      });
      expect(run).toMatchObject({
        data: { ok: true },
        error: null,
        exitCode: 0,
      });
    });

    it('matches every folder when the plugin lists none', async () => {
      await approvedPlugin('deploys', { folders: [] });
      runs.set('run-2', { id: 'run-2', cwd: other });

      await runner.run('deploys', 'run-2');

      expect(calls[0]?.cwd).toBe(other);
    });

    it('matches a card run in a task worktree through its project root', async () => {
      await approvedPlugin('deploys');
      runs.set('card-1', { id: 'card-1', cwd: worktree });
      rootOf.set(worktree, work);

      await runner.run('deploys', 'card-1');

      expect(calls).toHaveLength(1);
      expect(calls[0]?.cwd).toBe(worktree);
      expect(await runner.blocksForRun('card-1')).toMatchObject([
        { folder: worktree, folderName: 'work' },
      ]);
    });

    it('matches a listed folder that differs from the run folder only in case', async () => {
      await approvedPlugin('deploys', { folders: [work.toUpperCase()] });

      await runner.run('deploys', 'run-1');

      expect(calls).toHaveLength(1);
    });

    it('refuses a plugin file edited by hand until it is approved again', async () => {
      await approvedPlugin('deploys');
      await writeFile(
        join(root, 'plugins', 'deploys.plugin.yaml'),
        plugin({ command: 'echo changed' }),
      );

      await expect(runner.run('deploys', 'run-1')).rejects.toMatchObject({
        errorCode: 'PLUGIN_NOT_APPROVED',
      });
      expect(calls).toEqual([]);
    });

    it('refuses a switched-off plugin', async () => {
      await approvedPlugin('deploys', { enabled: false });

      await expect(runner.run('deploys', 'run-1')).rejects.toMatchObject({
        errorCode: 'PLUGIN_DISABLED',
      });
      expect(calls).toEqual([]);
    });

    it('refuses a run that has no folder to run in', async () => {
      await approvedPlugin('deploys');
      runs.set('no-folder', { id: 'no-folder', cwd: null });

      await expect(runner.run('deploys', 'no-folder')).rejects.toMatchObject({
        errorCode: 'PLUGIN_FOLDER_INVALID',
      });
      await expect(runner.run('deploys', 'missing-run')).rejects.toMatchObject({
        errorCode: 'PLUGIN_FOLDER_INVALID',
      });
      expect(calls).toEqual([]);
    });

    it('reports a run that timed out with no data', async () => {
      respond = async () => result({ code: null, stdout: '', timedOut: true });
      await approvedPlugin('deploys');

      const run = await runner.run('deploys', 'run-1');

      expect(run.data).toBeNull();
      expect(run.error).toContain('timed out');
    });

    it('reports output that is not JSON as an error and no data', async () => {
      respond = async () => result({ stdout: 'not json' });
      await approvedPlugin('deploys');

      const run = await runner.run('deploys', 'run-1');

      expect(run.data).toBeNull();
      expect(run.error).toMatch(/^the command did not print JSON/);
    });

    it('reports a non-zero exit as an error and no data', async () => {
      respond = async () => result({ code: 3, stdout: '', stderr: 'boom' });
      await approvedPlugin('deploys');

      const run = await runner.run('deploys', 'run-1');

      expect(run).toMatchObject({ data: null, error: 'exit 3', exitCode: 3 });
    });

    it('runs the command once for two calls at the same time', async () => {
      const started = deferred<void>();
      const gate = deferred<ManagedCommandResult>();
      respond = () => {
        started.resolve();
        return gate.promise;
      };
      await approvedPlugin('deploys');

      const first = runner.run('deploys', 'run-1');
      await started.promise;
      const second = runner.run('deploys', 'run-1');
      gate.resolve(result({ stdout: '{"n":1}' }));

      const [a, b] = await Promise.all([first, second]);
      expect(calls).toHaveLength(1);
      expect(b).toBe(a);
    });
  });

  describe('caching', () => {
    it('serves a second run inside refresh_minutes from the cache, and runs again after it', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
      await approvedPlugin('deploys');
      const first = await runner.run('deploys', 'run-1');

      vi.setSystemTime(new Date('2026-11-25T10:04:00Z'));
      expect(await runner.run('deploys', 'run-1')).toEqual(first);
      expect(calls).toHaveLength(1);

      vi.setSystemTime(new Date('2026-11-25T10:06:00Z'));
      await runner.run('deploys', 'run-1');
      expect(calls).toHaveLength(2);
    });

    it('runs a forced run every time, even seconds after the last one', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
      await approvedPlugin('deploys');
      await runner.run('deploys', 'run-1');

      vi.setSystemTime(new Date('2026-11-25T10:00:05Z'));
      await runner.run('deploys', 'run-1', { force: true });
      vi.setSystemTime(new Date('2026-11-25T10:00:10Z'));
      await runner.run('deploys', 'run-1', { force: true });

      expect(calls).toHaveLength(3);
    });

    it('joins a run already in flight for a forced run instead of starting a second', async () => {
      const gate = deferred<ManagedCommandResult>();
      respond = () => gate.promise;
      await approvedPlugin('deploys');
      const first = runner.run('deploys', 'run-1');
      await vi.waitFor(() => expect(calls).toHaveLength(1));

      const read = vi.spyOn(store, 'getOrThrow');
      const forced = runner.run('deploys', 'run-1', { force: true });
      await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      await read.mock.results[0]?.value;
      gate.resolve(result());

      expect(await forced).toEqual(await first);
      expect(calls).toHaveLength(1);
    });

    it('runs a timer refresh that arrives on the minute although the last run ended later than it started', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-25T10:00:00.000Z'));
      respond = async () => {
        vi.setSystemTime(new Date(Date.now() + 15));
        return result();
      };
      await approvedPlugin('deploys', { refresh_minutes: 1 });
      await runner.run('deploys', 'run-1');

      vi.setSystemTime(new Date('2026-11-25T10:00:30.000Z'));
      await runner.run('deploys', 'run-1');
      expect(calls).toHaveLength(1);

      vi.setSystemTime(new Date('2026-11-25T10:01:00.000Z'));
      await runner.run('deploys', 'run-1');
      expect(calls).toHaveLength(2);
    });

    it('gives the Settings list the newest result in any folder, its error included', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      await approvedPlugin('deploys', { folders: [] });
      runs.set('run-2', { id: 'run-2', cwd: other });
      expect(runner.lastRun('deploys')).toBeNull();

      vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
      await runner.run('deploys', 'run-1');
      vi.setSystemTime(new Date('2026-11-25T10:01:00Z'));
      respond = async () => result({ code: 3, stdout: '' });
      await runner.run('deploys', 'run-2');

      expect(runner.lastRun('deploys')).toMatchObject({
        at: '2026-11-25T10:01:00.000Z',
        error: 'exit 3',
      });
    });
  });

  describe('blocksForRun', () => {
    it('lists only the enabled plugins that match the run folder, with their last result', async () => {
      await approvedPlugin('deploys');
      await approvedPlugin('quiet', { name: 'Quiet' });
      await approvedPlugin('off', { enabled: false });
      await approvedPlugin('elsewhere', { folders: [other] });
      await runner.run('deploys', 'run-1');

      const blocks = await runner.blocksForRun('run-1');

      expect(blocks.map((block) => block.slug)).toEqual(['deploys', 'quiet']);
      expect(blocks[0]).toMatchObject({
        folder: work,
        state: 'approved',
        hash: (await store.getOrThrow('deploys')).hash,
        result: { data: { ok: true } },
      });
      expect(blocks[1]?.result).toBeNull();
    });

    it('lists none for a run with no folder', async () => {
      await approvedPlugin('deploys');
      runs.set('no-folder', { id: 'no-folder', cwd: null });

      expect(await runner.blocksForRun('no-folder')).toEqual([]);
    });
  });

  describe('pressing a button', () => {
    it('hands the button the values the cached data holds at its env pointers', async () => {
      respond = async (options) =>
        options.label.startsWith('plugin-button:')
          ? result({ stdout: '', output: 'pressed\n' })
          : result({
              stdout: JSON.stringify({ title: 'Build 7', stats: { count: 3 } }),
            });
      await approvedPlugin('deploys', {
        buttons: [
          {
            id: 'retry',
            command: 'echo retry',
            env: { PLUGIN_TITLE: '/title', PLUGIN_COUNT: '/stats/count' },
          },
        ],
      });
      const seen = await runner.run('deploys', 'run-1');

      const pressed = await runner.press('deploys', 'retry', 'run-1', seen.at);

      expect(calls.at(-1)).toMatchObject({
        label: 'plugin-button:deploys:retry',
        command: '/bin/sh',
        args: ['-c', 'echo retry'],
        cwd: work,
        timeoutMs: TEN_MINUTES_MS,
        env: { PLUGIN_TITLE: 'Build 7', PLUGIN_COUNT: '3' },
      });
      expect(pressed).toMatchObject({
        exitCode: 0,
        outputTail: 'pressed\n',
        error: null,
      });
    });

    it('refuses a press whose env pointer finds nothing in the data with PLUGIN_NO_DATA', async () => {
      await approvedPlugin('deploys', {
        buttons: [
          {
            id: 'retry',
            command: 'echo retry',
            env: { PLUGIN_TITLE: '/title' },
          },
        ],
      });
      const seen = await runner.run('deploys', 'run-1');

      await expect(
        runner.press('deploys', 'retry', 'run-1', seen.at),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_NO_DATA' });
      expect(calls).toHaveLength(1);
    });

    it('refuses a press once the data has been refreshed past the result the user saw', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
      await approvedPlugin('deploys', {
        buttons: [{ id: 'retry', command: 'echo retry' }],
      });
      const seen = await runner.run('deploys', 'run-1');
      vi.setSystemTime(new Date('2026-11-25T10:02:00Z'));
      const refreshed = await runner.run('deploys', 'run-1', { force: true });
      expect(refreshed.at).not.toBe(seen.at);

      await expect(
        runner.press('deploys', 'retry', 'run-1', seen.at),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_DATA_CHANGED' });
      expect(
        calls.filter((call) => call.label.startsWith('plugin-button')),
      ).toEqual([]);
    });

    it('refuses a second press of a button that is still running with PLUGIN_BUSY', async () => {
      const started = deferred<void>();
      const gate = deferred<ManagedCommandResult>();
      respond = (options) => {
        if (options.label.startsWith('plugin-button:')) {
          started.resolve();
          return gate.promise;
        }
        return Promise.resolve(result());
      };
      await approvedPlugin('deploys', {
        buttons: [{ id: 'retry', command: 'echo retry' }],
      });
      const seen = await runner.run('deploys', 'run-1');

      const first = runner.press('deploys', 'retry', 'run-1', seen.at);
      await started.promise;
      await expect(
        runner.press('deploys', 'retry', 'run-1', seen.at),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_BUSY' });

      gate.resolve(result({ output: 'done\n' }));
      await expect(first).resolves.toMatchObject({
        exitCode: 0,
        outputTail: 'done\n',
      });
    });

    it('keeps a running press and how it ended for every client of the folder, announcing both, so an outcome nobody waited for is still told', async () => {
      const started = deferred<void>();
      const gate = deferred<ManagedCommandResult>();
      respond = (options) => {
        if (options.label.startsWith('plugin-button:')) {
          started.resolve();
          return gate.promise;
        }
        return Promise.resolve(result());
      };
      await approvedPlugin('deploys', {
        folders: [],
        buttons: [{ id: 'deploy', command: 'make deploy' }],
      });
      runs.set('same-folder', { id: 'same-folder', cwd: work });
      runs.set('elsewhere', { id: 'elsewhere', cwd: other });
      const pressesSeenBy = async (runId: string) =>
        (await runner.blocksForRun(runId))[0]?.presses;
      const announced: unknown[] = [];
      events.allChanges().subscribe((event) => announced.push(event));
      const seen = await runner.run('deploys', 'run-1');

      const pressed = runner.press('deploys', 'deploy', 'run-1', seen.at);
      await started.promise;
      expect(announced).toEqual([{ slug: 'deploys' }]);
      expect(await pressesSeenBy('same-folder')).toMatchObject([
        { buttonId: 'deploy', finishedAt: null },
      ]);

      gate.resolve(result({ code: 1, output: 'no space left\n' }));
      const ended = await pressed;

      expect(announced).toEqual([{ slug: 'deploys' }, { slug: 'deploys' }]);
      expect(ended).toMatchObject({
        finishedAt: expect.any(String),
        error: 'exit 1',
        outputTail: 'no space left\n',
      });
      expect(await pressesSeenBy('same-folder')).toEqual([ended]);
      expect(await pressesSeenBy('elsewhere')).toEqual([]);
    });

    it('frees the button and tells the failure when its command could not be run at all', async () => {
      respond = (options) =>
        options.label.startsWith('plugin-button:')
          ? Promise.reject(new Error('no more processes'))
          : Promise.resolve(result());
      await approvedPlugin('deploys', {
        buttons: [{ id: 'deploy', command: 'make deploy' }],
      });
      const seen = await runner.run('deploys', 'run-1');
      const press = () => runner.press('deploys', 'deploy', 'run-1', seen.at);

      await expect(press()).rejects.toThrow('no more processes');
      expect((await runner.blocksForRun('run-1'))[0]?.presses).toMatchObject([
        { finishedAt: expect.any(String), error: expect.any(String) },
      ]);
      await expect(press()).rejects.toThrow('no more processes');
    });

    it('refuses a button repeated in every row of a list, which would act on one fixed row, while its data still shows', async () => {
      respond = async () =>
        result({ stdout: '{"items":[{"id":"a"},{"id":"b"}]}' });
      await approvedPlugin('deploys', {
        view: ROW_BUTTON_VIEW,
        buttons: [
          {
            id: 'rollback',
            command: 'rollback "$PLUGIN_ID"',
            env: { PLUGIN_ID: '/items/0/id' },
          },
        ],
      });
      const seen = await runner.run('deploys', 'run-1');
      expect(seen.error).toBeNull();

      await expect(
        runner.press('deploys', 'rollback', 'run-1', seen.at),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_ROW_BUTTON' });
      expect(
        calls.filter((call) => call.label.startsWith('plugin-button')),
      ).toEqual([]);
    });

    it('returns the end of the button output, cut to its last 4096 characters', async () => {
      const output = `head ${'x'.repeat(5000)} end`;
      respond = async (options) =>
        options.label.startsWith('plugin-button:')
          ? result({ stdout: '', output })
          : result();
      await approvedPlugin('deploys', {
        buttons: [{ id: 'retry', command: 'echo retry' }],
      });
      const seen = await runner.run('deploys', 'run-1');

      const pressed = await runner.press('deploys', 'retry', 'run-1', seen.at);

      expect(pressed.outputTail).toBe(output.slice(-4096));
    });

    it('refuses a press on data an earlier text of the file produced', async () => {
      await approvedPlugin('deploys', {
        buttons: [{ id: 'retry', command: 'echo retry' }],
      });
      const seen = await runner.run('deploys', 'run-1');
      await approvedPlugin('deploys', {
        command: 'echo {"other":true}',
        buttons: [{ id: 'retry', command: 'echo retry' }],
      });

      await expect(
        runner.press('deploys', 'retry', 'run-1', seen.at),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_DATA_CHANGED' });
      expect(
        calls.filter((call) => call.label.startsWith('plugin-button')),
      ).toEqual([]);
    });

    it('refreshes after a press with a run that starts after the press, even with one in flight', async () => {
      const inFlight = deferred<ManagedCommandResult>();
      let dataRuns = 0;
      respond = (options) => {
        if (options.label.startsWith('plugin-button:')) {
          return Promise.resolve(result({ stdout: '', output: 'ok\n' }));
        }
        dataRuns += 1;
        return dataRuns === 2
          ? inFlight.promise
          : Promise.resolve(result({ stdout: `{"run":${dataRuns}}` }));
      };
      await approvedPlugin('deploys', {
        buttons: [{ id: 'retry', command: 'echo retry' }],
      });
      const seen = await runner.run('deploys', 'run-1');
      const timer = runner.run('deploys', 'run-1', { force: true });
      await vi.waitFor(() => expect(dataRuns).toBe(2));

      await runner.press('deploys', 'retry', 'run-1', seen.at);
      inFlight.resolve(result({ stdout: '{"run":2}' }));
      await timer;
      await vi.waitFor(() => expect(dataRuns).toBe(3));
      await vi.waitFor(async () =>
        expect((await runner.blocksForRun('run-1'))[0]?.result?.data).toEqual({
          run: 3,
        }),
      );
    });
  });

  it('never answers a refresh asked after a press with data read before the press ended', async () => {
    const before = deferred<ManagedCommandResult>();
    let dataRuns = 0;
    respond = (options) => {
      if (options.label.startsWith('plugin-button:')) {
        return Promise.resolve(result({ stdout: '', output: 'ok\n' }));
      }
      dataRuns += 1;
      return dataRuns === 2
        ? before.promise
        : Promise.resolve(result({ stdout: `{"run":${dataRuns}}` }));
    };
    await approvedPlugin('deploys', {
      buttons: [{ id: 'retry', command: 'echo retry' }],
    });
    const seen = await runner.run('deploys', 'run-1');
    const tick = runner.run('deploys', 'run-1', { force: true });
    await vi.waitFor(() => expect(dataRuns).toBe(2));

    const reads = vi.spyOn(store, 'getOrThrow');
    await runner.press('deploys', 'retry', 'run-1', seen.at);
    const asked = runner.run('deploys', 'run-1');
    await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(3));
    await Promise.all(
      reads.mock.results.map(({ value }) => value as Promise<unknown>),
    );
    before.resolve(result({ stdout: '{"run":2}' }));
    await tick;

    expect((await asked).data).toEqual({ run: 3 });
  });

  it('waits out one outdated run at most, however often a button is pressed meanwhile', async () => {
    const gates = new Map([
      [2, deferred<ManagedCommandResult>()],
      [3, deferred<ManagedCommandResult>()],
    ]);
    let dataRuns = 0;
    respond = (options) => {
      if (options.label.startsWith('plugin-button:')) {
        return Promise.resolve(result({ stdout: '', output: 'ok\n' }));
      }
      dataRuns += 1;
      return (
        gates.get(dataRuns)?.promise ??
        Promise.resolve(result({ stdout: `{"run":${dataRuns}}` }))
      );
    };
    await approvedPlugin('deploys', {
      buttons: [{ id: 'retry', command: 'echo retry' }],
    });
    const seen = await runner.run('deploys', 'run-1');
    const outdated = runner.run('deploys', 'run-1', { force: true });
    await vi.waitFor(() => expect(dataRuns).toBe(2));
    const read = store.getOrThrow.bind(store);
    const reads = vi.spyOn(store, 'getOrThrow');
    await runner.press('deploys', 'retry', 'run-1', seen.at);
    const asked = [
      runner.run('deploys', 'run-1'),
      runner.run('deploys', 'run-1'),
    ];
    await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(4));
    await Promise.all(
      reads.mock.results.map(({ value }) => value as Promise<unknown>),
    );

    const late = deferred<undefined>();
    let looks = 0;
    reads.mockImplementation(async (slug) => {
      looks += 1;
      if (looks === 2 || looks === 3) {
        await late.promise;
      }
      return read(slug);
    });
    gates.get(2)!.resolve(result({ stdout: '{"run":2}' }));
    const { at } = await outdated;
    await vi.waitFor(() => expect(dataRuns).toBe(3));
    await runner.press('deploys', 'retry', 'run-1', at);
    late.resolve(undefined);
    await vi.waitFor(() => expect(looks).toBe(5));
    await Promise.all(
      reads.mock.results.map(({ value }) => value as Promise<unknown>),
    );
    gates.get(3)!.resolve(result({ stdout: '{"run":3}' }));

    expect((await Promise.all(asked)).map(({ data }) => data)).toEqual([
      { run: 3 },
      { run: 3 },
    ]);
  });

  describe('a run that fails after one that worked', () => {
    const BUTTON = { buttons: [{ id: 'retry', command: 'echo retry' }] };

    const failOnce = async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
      await runner.run('deploys', 'run-1');
      vi.setSystemTime(new Date('2026-11-25T10:02:00Z'));
      respond = async () => result({ code: 3, stdout: '' });
      return runner.run('deploys', 'run-1', { force: true });
    };

    it('keeps the data of the run that worked, and keeps it through a second failure', async () => {
      await approvedPlugin('deploys', BUTTON);

      const failed = await failOnce();
      const again = await runner.run('deploys', 'run-1', { force: true });

      for (const run of [failed, again]) {
        expect(run).toMatchObject({ data: { ok: true }, error: 'exit 3' });
      }
    });

    it('refuses a button over that kept data', async () => {
      await approvedPlugin('deploys', BUTTON);
      const failed = await failOnce();

      await expect(
        runner.press('deploys', 'retry', 'run-1', failed.at),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_DATA_CHANGED' });
      expect(
        calls.filter((call) => call.label.startsWith('plugin-button')),
      ).toEqual([]);
    });

    it('keeps no data another text of the file printed', async () => {
      await approvedPlugin('deploys');
      await runner.run('deploys', 'run-1');
      await approvedPlugin('deploys', { command: 'echo {"other":true}' });
      respond = async () => result({ code: 3, stdout: '' });

      await expect(runner.run('deploys', 'run-1')).resolves.toMatchObject({
        data: null,
        error: 'exit 3',
      });
    });
  });

  describe('a file that no longer reads', () => {
    const breakFile = (slug: string) =>
      writeFile(join(root, 'plugins', `${slug}.plugin.yaml`), 'name: [');

    it('keeps its block, marked invalid, where the approved version showed', async () => {
      await approvedPlugin('deploys');
      await breakFile('deploys');

      expect(await runner.blocksForRun('run-1')).toMatchObject([
        { slug: 'deploys', name: 'Deploys', state: 'invalid', view: VIEW },
      ]);
      await expect(runner.run('deploys', 'run-1')).rejects.toMatchObject({
        errorCode: 'PLUGIN_INVALID',
      });
    });

    it('lists none for a file that was never approved, or in another folder', async () => {
      await store.write('draft', plugin(), { approve: false });
      await breakFile('draft');
      await approvedPlugin('elsewhere', { folders: [other] });
      await breakFile('elsewhere');

      expect(await runner.blocksForRun('run-1')).toEqual([]);
    });
  });

  it('keeps no result from a run that was in flight when its plugin was forgotten', async () => {
    const gate = deferred<ManagedCommandResult>();
    respond = () => gate.promise;
    await approvedPlugin('deploys');
    const pending = runner.run('deploys', 'run-1');
    await vi.waitFor(() => expect(calls).toHaveLength(1));

    runner.forget('deploys');
    gate.resolve(result());
    await pending;

    expect((await runner.blocksForRun('run-1'))[0]?.result).toBeNull();
  });
});
