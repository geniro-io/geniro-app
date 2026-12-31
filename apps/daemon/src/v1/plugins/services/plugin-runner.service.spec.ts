import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';

import type { RunDao } from '../../agents/dao/run.dao';
import type { CodeAccountService } from '../../agents/services/code-account.service';
import { ProcessRegistry } from '../../agents/services/process-registry';
import type { CodeAccount } from '../../agents/utils/code-account-env';
import {
  type ManagedCommandOptions,
  type ManagedCommandResult,
  runManagedCommand,
} from '../../agents/utils/managed-command';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { pluginFiles } from '../__tests__/plugin-files';
import { type PluginsWorld, pluginsWorld } from '../__tests__/plugins-world';
import { withPluginSettings } from '../utils/plugin-file';
import { type PluginFiles, removePluginFolder } from '../utils/plugin-folder';
import { PluginButtonRunService } from './plugin-button-run.service';
import { PluginEventBus } from './plugin-events.bus';
import { PluginPagesService } from './plugin-pages.service';
import { PluginRunnerService } from './plugin-runner.service';
import type { PluginStepsService } from './plugin-steps.service';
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

type RunRow = { id: string; cwd: string | null; remoteState?: string };

/** A copied chat of a server, started in `from` on this Mac, or in the server's own window. */
const serverChat = (from: string | null): string =>
  JSON.stringify({
    machine: { id: 'm1', name: 'dev-server', geniroId: 'g1' },
    wire: {},
    heardAt: '2026-01-01T00:00:00.000Z',
    source: from === null ? null : { folder: from, checkout: null, place: {} },
  });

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
  let projects: Map<string, { folder: string }>;
  let rootOf: Map<string, string>;
  let calls: ManagedCommandOptions[];
  let respond: (
    options: ManagedCommandOptions,
  ) => Promise<ManagedCommandResult>;
  let runner: PluginRunnerService;
  let accountOf: (projectId: string | null) => Promise<CodeAccount | null>;
  let events: PluginEventBus;
  let world: PluginsWorld;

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

  const approvedFiles = async (slug: string, files: PluginFiles) =>
    store.write(slug, files, {
      baseHash: (await store.get(slug))?.hash ?? null,
      approve: true,
    });

  const approvedPlugin = (slug: string, change: Record<string, unknown> = {}) =>
    approvedFiles(slug, pluginFiles(plugin(change)));

  const liveManifest = (slug: string): string =>
    join(root, 'plugins', slug, 'plugin.yaml');

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'geniro-plugin-run-'));
    work = await folder('work');
    other = await folder('other');
    worktree = await folder('worktree');
    store = new PluginStoreService({ pluginsDir: join(root, 'plugins') });
    runs = new Map<string, RunRow>([['run-1', { id: 'run-1', cwd: work }]]);
    projects = new Map();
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
    world = await pluginsWorld(root);
    runner = new PluginRunnerService(
      store,
      new ProcessRegistry(),
      runDao,
      roots,
      events,
      {
        getById: async (id: string) => projects.get(id) ?? null,
        listRefs: async () =>
          [...projects].map(([id, project]) => ({
            ...project,
            id,
            name: id,
            taskKey: null,
          })),
      } as unknown as ProjectDao,
      new PluginPagesService(store),
      new PluginButtonRunService(
        world.db.orm.em,
        store,
        world.installs,
        world.db.records,
        world.db.places,
        {} as PluginStepsService,
        world.messages,
        events,
      ),
      world.installs,
      world.db.records,
      world.db.places,
      {
        ofProject: (projectId: string | null) => accountOf(projectId),
      } as unknown as CodeAccountService,
    );
    accountOf = async () => null;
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
    await world.close();
    await removePluginFolder(root);
  });

  describe('running a command', () => {
    it('refuses a run in a folder the plugin is not set to show in', async () => {
      await approvedPlugin('deploys');
      runs.set('run-2', { id: 'run-2', cwd: other });

      await expect(
        runner.run('deploys', { runId: 'run-2' }),
      ).rejects.toMatchObject({
        errorCode: 'PLUGIN_FOLDER_MISMATCH',
      });
      expect(calls).toEqual([]);
    });

    it('runs the approved command in the run folder', async () => {
      await approvedPlugin('deploys');

      const run = await runner.run('deploys', { runId: 'run-1' });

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

    it('acts as the GitHub account its place’s project uses, and runs nothing when that cannot be told', async () => {
      await approvedPlugin('deploys');
      accountOf = async () => ({
        login: 'work',
        folder: '/data/work',
        problem: null,
      });
      await runner.run('deploys', { runId: 'run-1' });
      expect(calls[0]?.env).toMatchObject({ GH_CONFIG_DIR: '/data/work' });

      accountOf = () => Promise.reject(new Error('nothing was started'));
      const refused = await runner.run(
        'deploys',
        { runId: 'run-1' },
        { force: true },
      );
      expect(refused.error).toContain('nothing was started');
      expect(calls).toHaveLength(1);
    });

    it('matches every folder when the plugin lists none', async () => {
      await approvedPlugin('deploys', { folders: [] });
      runs.set('run-2', { id: 'run-2', cwd: other });

      await runner.run('deploys', { runId: 'run-2' });

      expect(calls[0]?.cwd).toBe(other);
    });

    it('matches a card run in a task worktree through its project root', async () => {
      await approvedPlugin('deploys');
      runs.set('card-1', { id: 'card-1', cwd: worktree });
      rootOf.set(worktree, work);

      await runner.run('deploys', { runId: 'card-1' });

      expect(calls).toHaveLength(1);
      expect(calls[0]?.cwd).toBe(worktree);
      expect(await runner.blocksForRun('card-1')).toMatchObject([
        { folder: worktree, folderName: 'work' },
      ]);
    });

    it('matches a listed folder that differs from the run folder only in case', async () => {
      await approvedPlugin('deploys', { folders: [work.toUpperCase()] });

      await runner.run('deploys', { runId: 'run-1' });

      expect(calls).toHaveLength(1);
    });

    it('refuses a plugin file edited by hand until it is approved again', async () => {
      await approvedPlugin('deploys');
      await writeFile(
        liveManifest('deploys'),
        plugin({ command: 'echo changed' }),
      );

      await expect(
        runner.run('deploys', { runId: 'run-1' }),
      ).rejects.toMatchObject({
        errorCode: 'PLUGIN_NOT_APPROVED',
      });
      expect(calls).toEqual([]);
    });

    it('refuses a switched-off plugin', async () => {
      await approvedPlugin('deploys', { enabled: false });

      await expect(
        runner.run('deploys', { runId: 'run-1' }),
      ).rejects.toMatchObject({
        errorCode: 'PLUGIN_DISABLED',
      });
      expect(calls).toEqual([]);
    });

    it('refuses a run that has no folder to run in', async () => {
      await approvedPlugin('deploys');
      runs.set('no-folder', { id: 'no-folder', cwd: null });

      await expect(
        runner.run('deploys', { runId: 'no-folder' }),
      ).rejects.toMatchObject({
        errorCode: 'PLUGIN_FOLDER_INVALID',
      });
      await expect(
        runner.run('deploys', { runId: 'missing-run' }),
      ).rejects.toMatchObject({
        errorCode: 'PLUGIN_FOLDER_INVALID',
      });
      expect(calls).toEqual([]);
    });

    it('reports a run that timed out with no data', async () => {
      respond = async () => result({ code: null, stdout: '', timedOut: true });
      await approvedPlugin('deploys');

      const run = await runner.run('deploys', { runId: 'run-1' });

      expect(run.data).toBeNull();
      expect(run.error).toContain('timed out');
    });

    it('reports output that is not JSON as an error and no data', async () => {
      respond = async () => result({ stdout: 'not json' });
      await approvedPlugin('deploys');

      const run = await runner.run('deploys', { runId: 'run-1' });

      expect(run.data).toBeNull();
      expect(run.error).toMatch(/^the command did not print JSON/);
    });

    it('reports a non-zero exit as an error and no data', async () => {
      respond = async () => result({ code: 3, stdout: '', stderr: 'boom' });
      await approvedPlugin('deploys');

      const run = await runner.run('deploys', { runId: 'run-1' });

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

      const first = runner.run('deploys', { runId: 'run-1' });
      await started.promise;
      const second = runner.run('deploys', { runId: 'run-1' });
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
      const first = await runner.run('deploys', { runId: 'run-1' });

      vi.setSystemTime(new Date('2026-11-25T10:04:00Z'));
      expect(await runner.run('deploys', { runId: 'run-1' })).toEqual(first);
      expect(calls).toHaveLength(1);

      vi.setSystemTime(new Date('2026-11-25T10:06:00Z'));
      await runner.run('deploys', { runId: 'run-1' });
      expect(calls).toHaveLength(2);
    });

    it('runs a forced run every time, even seconds after the last one', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
      await approvedPlugin('deploys');
      await runner.run('deploys', { runId: 'run-1' });

      vi.setSystemTime(new Date('2026-11-25T10:00:05Z'));
      await runner.run('deploys', { runId: 'run-1' }, { force: true });
      vi.setSystemTime(new Date('2026-11-25T10:00:10Z'));
      await runner.run('deploys', { runId: 'run-1' }, { force: true });

      expect(calls).toHaveLength(3);
    });

    it('joins a run already in flight for a forced run instead of starting a second', async () => {
      const gate = deferred<ManagedCommandResult>();
      respond = () => gate.promise;
      await approvedPlugin('deploys');
      const first = runner.run('deploys', { runId: 'run-1' });
      await vi.waitFor(() => expect(calls).toHaveLength(1));

      const read = vi.spyOn(store, 'getOrThrow');
      const forced = runner.run('deploys', { runId: 'run-1' }, { force: true });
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
      await runner.run('deploys', { runId: 'run-1' });

      vi.setSystemTime(new Date('2026-11-25T10:00:30.000Z'));
      await runner.run('deploys', { runId: 'run-1' });
      expect(calls).toHaveLength(1);

      vi.setSystemTime(new Date('2026-11-25T10:01:00.000Z'));
      await runner.run('deploys', { runId: 'run-1' });
      expect(calls).toHaveLength(2);
    });

    it('gives the Settings list the newest result in any folder, its error included', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      await approvedPlugin('deploys', { folders: [] });
      runs.set('run-2', { id: 'run-2', cwd: other });
      expect(runner.lastRun('deploys')).toBeNull();

      vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
      await runner.run('deploys', { runId: 'run-1' });
      vi.setSystemTime(new Date('2026-11-25T10:01:00Z'));
      respond = async () => result({ code: 3, stdout: '' });
      await runner.run('deploys', { runId: 'run-2' });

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
      await runner.run('deploys', { runId: 'run-1' });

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

  describe('a chat of a server', () => {
    it('runs an approved plugin in the folder of this Mac the chat was started in', async () => {
      await approvedPlugin('deploys');
      runs.set('there', {
        id: 'there',
        cwd: null,
        remoteState: serverChat(work),
      });

      expect(await runner.blocksForRun('there')).toMatchObject([
        { slug: 'deploys', folder: work },
      ]);
      await runner.run('deploys', { runId: 'there' });

      expect(calls.map((call) => call.cwd)).toEqual([work]);
      expect(await runner.noFolderFor('there')).toBeUndefined();
    });

    it('says the folder is gone instead of showing its plugins, and runs nothing', async () => {
      await approvedPlugin('deploys', { folders: [] });
      const gone = join(root, 'gone');
      runs.set('there', {
        id: 'there',
        cwd: null,
        remoteState: serverChat(gone),
      });

      expect(await runner.blocksForRun('there')).toEqual([]);
      expect(await runner.noFolderFor('there')).toEqual({ folder: gone });
      await expect(
        runner.run('deploys', { runId: 'there' }),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_FOLDER_INVALID' });
      expect(calls).toEqual([]);
    });

    it('says a chat begun on the server has no folder, only where a plugin would stand by', async () => {
      runs.set('there', {
        id: 'there',
        cwd: null,
        remoteState: serverChat(null),
      });
      await approvedPlugin('deploys');
      expect(await runner.noFolderFor('there')).toBeUndefined();

      await approvedPlugin('anywhere', { folders: [] });
      expect(await runner.noFolderFor('there')).toEqual({ folder: null });
    });

    it('leaves a chat of this Mac as it was', async () => {
      await approvedPlugin('deploys', { folders: [] });
      runs.set('no-folder', { id: 'no-folder', cwd: null });

      expect(await runner.noFolderFor('no-folder')).toBeUndefined();
      expect(await runner.noFolderFor('run-1')).toBeUndefined();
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
      const seen = await runner.run('deploys', { runId: 'run-1' });

      const pressed = await runner.press(
        'deploys',
        'retry',
        { runId: 'run-1' },
        { dataAt: seen.at },
      );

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
      const seen = await runner.run('deploys', { runId: 'run-1' });

      await expect(
        runner.press(
          'deploys',
          'retry',
          { runId: 'run-1' },
          { dataAt: seen.at },
        ),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_NO_DATA' });
      expect(calls).toHaveLength(1);
    });

    it('refuses a press once the data has been refreshed past the result the user saw', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
      await approvedPlugin('deploys', {
        buttons: [{ id: 'retry', command: 'echo retry' }],
      });
      const seen = await runner.run('deploys', { runId: 'run-1' });
      vi.setSystemTime(new Date('2026-11-25T10:02:00Z'));
      const refreshed = await runner.run(
        'deploys',
        { runId: 'run-1' },
        { force: true },
      );
      expect(refreshed.at).not.toBe(seen.at);

      await expect(
        runner.press(
          'deploys',
          'retry',
          { runId: 'run-1' },
          { dataAt: seen.at },
        ),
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
      const seen = await runner.run('deploys', { runId: 'run-1' });

      const first = runner.press(
        'deploys',
        'retry',
        { runId: 'run-1' },
        { dataAt: seen.at },
      );
      await started.promise;
      await expect(
        runner.press(
          'deploys',
          'retry',
          { runId: 'run-1' },
          { dataAt: seen.at },
        ),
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
      const seen = await runner.run('deploys', { runId: 'run-1' });

      const pressed = runner.press(
        'deploys',
        'deploy',
        { runId: 'run-1' },
        { dataAt: seen.at },
      );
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
      const seen = await runner.run('deploys', { runId: 'run-1' });
      const press = () =>
        runner.press(
          'deploys',
          'deploy',
          { runId: 'run-1' },
          { dataAt: seen.at },
        );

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
      const seen = await runner.run('deploys', { runId: 'run-1' });
      expect(seen.error).toBeNull();

      await expect(
        runner.press(
          'deploys',
          'rollback',
          { runId: 'run-1' },
          { dataAt: seen.at },
        ),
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
      const seen = await runner.run('deploys', { runId: 'run-1' });

      const pressed = await runner.press(
        'deploys',
        'retry',
        { runId: 'run-1' },
        { dataAt: seen.at },
      );

      expect(pressed.outputTail).toBe(output.slice(-4096));
    });

    it('refuses a press on data an earlier text of the file produced', async () => {
      await approvedPlugin('deploys', {
        buttons: [{ id: 'retry', command: 'echo retry' }],
      });
      const seen = await runner.run('deploys', { runId: 'run-1' });
      await approvedPlugin('deploys', {
        command: 'echo {"other":true}',
        buttons: [{ id: 'retry', command: 'echo retry' }],
      });

      await expect(
        runner.press(
          'deploys',
          'retry',
          { runId: 'run-1' },
          { dataAt: seen.at },
        ),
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
      const seen = await runner.run('deploys', { runId: 'run-1' });
      const timer = runner.run('deploys', { runId: 'run-1' }, { force: true });
      await vi.waitFor(() => expect(dataRuns).toBe(2));

      await runner.press(
        'deploys',
        'retry',
        { runId: 'run-1' },
        { dataAt: seen.at },
      );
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
    const seen = await runner.run('deploys', { runId: 'run-1' });
    const tick = runner.run('deploys', { runId: 'run-1' }, { force: true });
    await vi.waitFor(() => expect(dataRuns).toBe(2));

    const reads = vi.spyOn(store, 'getOrThrow');
    await runner.press(
      'deploys',
      'retry',
      { runId: 'run-1' },
      { dataAt: seen.at },
    );
    const asked = runner.run('deploys', { runId: 'run-1' });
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
    const seen = await runner.run('deploys', { runId: 'run-1' });
    const outdated = runner.run('deploys', { runId: 'run-1' }, { force: true });
    await vi.waitFor(() => expect(dataRuns).toBe(2));
    const read = store.getOrThrow.bind(store);
    const reads = vi.spyOn(store, 'getOrThrow');
    await runner.press(
      'deploys',
      'retry',
      { runId: 'run-1' },
      { dataAt: seen.at },
    );
    const asked = [
      runner.run('deploys', { runId: 'run-1' }),
      runner.run('deploys', { runId: 'run-1' }),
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
    await runner.press('deploys', 'retry', { runId: 'run-1' }, { dataAt: at });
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
      await runner.run('deploys', { runId: 'run-1' });
      vi.setSystemTime(new Date('2026-11-25T10:02:00Z'));
      respond = async () => result({ code: 3, stdout: '' });
      return runner.run('deploys', { runId: 'run-1' }, { force: true });
    };

    it('keeps the data of the run that worked, and keeps it through a second failure', async () => {
      await approvedPlugin('deploys', BUTTON);

      const failed = await failOnce();
      const again = await runner.run(
        'deploys',
        { runId: 'run-1' },
        { force: true },
      );

      for (const run of [failed, again]) {
        expect(run).toMatchObject({ data: { ok: true }, error: 'exit 3' });
      }
    });

    it('refuses a button over that kept data', async () => {
      await approvedPlugin('deploys', BUTTON);
      const failed = await failOnce();

      await expect(
        runner.press(
          'deploys',
          'retry',
          { runId: 'run-1' },
          { dataAt: failed.at },
        ),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_DATA_CHANGED' });
      expect(
        calls.filter((call) => call.label.startsWith('plugin-button')),
      ).toEqual([]);
    });

    it('keeps no data another text of the file printed', async () => {
      await approvedPlugin('deploys');
      await runner.run('deploys', { runId: 'run-1' });
      await approvedPlugin('deploys', { command: 'echo {"other":true}' });
      respond = async () => result({ code: 3, stdout: '' });

      await expect(
        runner.run('deploys', { runId: 'run-1' }),
      ).resolves.toMatchObject({
        data: null,
        error: 'exit 3',
      });
    });
  });

  describe('a file that no longer reads', () => {
    const breakFile = (slug: string) =>
      writeFile(liveManifest(slug), 'name: [');

    it('keeps its block, marked invalid, where the approved version showed', async () => {
      await approvedPlugin('deploys');
      await breakFile('deploys');

      expect(await runner.blocksForRun('run-1')).toMatchObject([
        { slug: 'deploys', name: 'Deploys', state: 'invalid', view: VIEW },
      ]);
      await expect(
        runner.run('deploys', { runId: 'run-1' }),
      ).rejects.toMatchObject({
        errorCode: 'PLUGIN_INVALID',
      });
    });

    it('takes its block away once its readable plugin.yaml switches it off, changed or missing a file', async () => {
      const page = (text: string): PluginFiles =>
        pluginFiles({
          'plugin.yaml': stringify({
            name: 'Deploys',
            folders: [work],
            command: COMMAND,
            page: 'index.html',
          }),
          'index.html': text,
        });
      for (const [slug, state] of [
        ['edited', 'changed'],
        ['missing', 'invalid'],
      ] as const) {
        await approvedFiles(slug, page('<p>One</p>'));
        const html = join(root, 'plugins', slug, 'index.html');
        await (state === 'changed' ? writeFile(html, '<p>Two</p>') : rm(html));
        expect(await runner.blocksForRun('run-1')).toMatchObject([
          { slug, state },
        ]);

        await store.writeManifest(
          slug,
          (await store.getOrThrow(slug)).hash,
          (text) => withPluginSettings(text, { enabled: false }),
          { keepsApproval: true },
        );

        expect(await runner.blocksForRun('run-1')).toEqual([]);
      }
    });

    it('lists none for a file that was never approved, or in another folder', async () => {
      await store.write('draft', pluginFiles(plugin()), {
        baseHash: null,
        approve: false,
      });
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
    const pending = runner.run('deploys', { runId: 'run-1' });
    await vi.waitFor(() => expect(calls).toHaveLength(1));

    runner.forget('deploys');
    gate.resolve(result());
    await pending;

    expect((await runner.blocksForRun('run-1'))[0]?.result).toBeNull();
  });

  const buttonCalls = () =>
    calls.filter((call) => call.label.startsWith('plugin-button:'));

  /** Answers the data command with `data`, and a button with what `press` says. */
  const answerData = (
    data: unknown,
    press: typeof respond = async () => result({ stdout: '' }),
  ): void => {
    respond = (options) =>
      options.label.startsWith('plugin-button:')
        ? press(options)
        : Promise.resolve(result({ stdout: JSON.stringify(data) }));
  };

  const pagePlugin = (
    change: Record<string, unknown> = {},
    html = '<h1>Deploys</h1>',
  ): PluginFiles =>
    pluginFiles({
      'plugin.yaml': plugin({ view: undefined, page: 'index.html', ...change }),
      'index.html': html,
    });

  describe('a button on a row of the page', () => {
    const BUTTON = {
      id: 'rollback',
      command: 'printf "%s|%s" "$PLUGIN_ID" "$PLUGIN_NOTE" > out.txt',
      confirm: true,
      env: { PLUGIN_ID: '/deploys/*/id', PLUGIN_NOTE: 'input:reason' },
    };
    const DATA = { deploys: [{ id: 'a' }, { id: 'b' }, { name: 'no id' }] };
    const AT = { runId: 'run-1' };

    const seenWith = async (
      press?: typeof respond,
      button: Record<string, unknown> = {},
    ): Promise<string> => {
      answerData(DATA, press);
      await approvedFiles(
        'deploys',
        pagePlugin({ buttons: [{ ...BUTTON, ...button }] }),
      );
      return (await runner.run('deploys', AT)).at;
    };

    it("hands the shell that row's value and the typed text as values, never as part of the command", async () => {
      const dataAt = await seenWith(runManagedCommand);
      const typed = '$(touch x) `touch y`"; touch z; "\n\'';

      const pressed = await runner.press('deploys', 'rollback', AT, {
        dataAt,
        item: 1,
        inputs: { reason: typed },
      });

      expect(pressed).toMatchObject({ item: 1, exitCode: 0, error: null });
      expect(await readFile(join(work, 'out.txt'), 'utf8')).toBe(`b|${typed}`);
      expect(await readdir(work)).toEqual(['out.txt']);
      expect(buttonCalls()[0]?.args).toEqual(['-c', BUTTON.command]);
      expect((await runner.blocksForRun('run-1'))[0]?.presses).toMatchObject([
        { buttonId: 'rollback', item: 1 },
      ]);
    });

    it.each([
      ['with no row said', { inputs: { reason: 'x' } }, 'PLUGIN_ROW_REQUIRED'],
      [
        'on a row the data lacks',
        { item: 3, inputs: { reason: 'x' } },
        'PLUGIN_NO_DATA',
      ],
      [
        'on a row without the value',
        { item: 2, inputs: { reason: 'x' } },
        'PLUGIN_NO_DATA',
      ],
      ['with its field left out', { item: 0 }, 'PLUGIN_NO_DATA'],
      [
        'with a field the approved button does not name',
        { item: 0, inputs: { reason: 'x', PLUGIN_ID: 'b' } },
        'PLUGIN_INPUT_UNKNOWN',
      ],
      [
        'with a bidirectional character typed',
        { item: 0, inputs: { reason: 'ok\u202Eko' } },
        'PLUGIN_INPUT_HIDDEN',
      ],
      [
        'with an invisible character typed',
        { item: 0, inputs: { reason: 'a\u200Bb' } },
        'PLUGIN_INPUT_HIDDEN',
      ],
      [
        'with a NUL typed',
        { item: 0, inputs: { reason: 'a\u0000b' } },
        'PLUGIN_VALUE_TOO_LONG',
      ],
      [
        'with 1025 characters typed',
        { item: 0, inputs: { reason: 'x'.repeat(1025) } },
        'PLUGIN_VALUE_TOO_LONG',
      ],
    ])(
      'refuses a press %s, running nothing',
      async (_what, press, errorCode) => {
        const dataAt = await seenWith();

        await expect(
          runner.press('deploys', 'rollback', AT, { dataAt, ...press }),
        ).rejects.toMatchObject({ errorCode });
        expect(buttonCalls()).toEqual([]);
      },
    );

    it('refuses typed text sent to a button that takes none', async () => {
      const dataAt = await seenWith(undefined, {
        env: { PLUGIN_ID: '/deploys/*/id' },
      });

      await expect(
        runner.press('deploys', 'rollback', AT, {
          dataAt,
          item: 0,
          inputs: { reason: 'x' },
        }),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_INPUT_UNKNOWN' });
      expect(buttonCalls()).toEqual([]);
    });
  });

  describe('the files a command reads', () => {
    it('are those of the approved copy, for the command and its buttons, and stay in place while one runs though another version is approved', async () => {
      const started = deferred<void>();
      const gate = deferred<ManagedCommandResult>();
      answerData({ ok: true }, () => {
        started.resolve();
        return gate.promise;
      });
      const files = (script: string): PluginFiles =>
        pluginFiles({
          'plugin.yaml': plugin({
            buttons: [{ id: 'retry', command: '"$GENIRO_PLUGIN_DIR/run.sh"' }],
          }),
          'run.sh': script,
        });
      await approvedFiles('deploys', files('one'));
      const { at: dataAt } = await runner.run('deploys', { runId: 'run-1' });
      const press = runner.press(
        'deploys',
        'retry',
        { runId: 'run-1' },
        { dataAt },
      );
      await started.promise;

      const next = await approvedFiles('deploys', files('two'));

      const dirs = calls.map(({ env }) => env!.GENIRO_PLUGIN_DIR!);
      expect(dirs[1]).toBe(dirs[0]);
      expect(dirs[0]).not.toBe(next.approved?.dir);
      expect(await readFile(join(dirs[1]!, 'run.sh'), 'utf8')).toBe('one');

      gate.resolve(result());
      await press;
      await vi.waitFor(() =>
        expect(stat(dirs[1]!)).rejects.toMatchObject({ code: 'ENOENT' }),
      );
    });

    it('are never the ones in the live folder: a script swapped after the approval stops the plugin', async () => {
      await approvedFiles(
        'deploys',
        pluginFiles({ 'plugin.yaml': plugin(), 'collect.mjs': 'approved()' }),
      );
      await writeFile(
        join(root, 'plugins', 'deploys', 'collect.mjs'),
        'swapped()',
      );

      await expect(
        runner.run('deploys', { runId: 'run-1' }),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_NOT_APPROVED' });
      expect(calls).toEqual([]);
    });
  });

  describe('what a block draws', () => {
    it('stays the approved copy after an edit by hand, whose page loses its network and whose switch still works', async () => {
      const sites = ['api.github.com'];
      await approvedFiles('deploys', pagePlugin({ sites }));
      const [open] = await runner.blocksForRun('run-1');
      expect(open).toMatchObject({
        state: 'approved',
        view: null,
        page: { open: true },
      });
      expect((await runner.blocksForRun('run-1'))[0]?.page).toEqual(open?.page);

      await writeFile(
        liveManifest('deploys'),
        plugin({
          view: undefined,
          page: 'index.html',
          sites: [...sites, 'evil.example'],
          name: 'Renamed',
          buttons: [{ id: 'wipe', command: 'rm -rf .' }],
        }),
      );
      const [changed] = await runner.blocksForRun('run-1');
      expect(changed).toMatchObject({
        state: 'changed',
        name: 'Deploys',
        buttons: [],
        contentHash: open?.contentHash,
        page: { open: false },
      });
      expect(changed?.page?.id).not.toBe(open?.page?.id);

      const { hash } = await store.getOrThrow('deploys');
      await store.writeManifest(
        'deploys',
        hash,
        () => plugin({ view: undefined, page: 'index.html', enabled: false }),
        { keepsApproval: true },
      );
      expect(await runner.blocksForRun('run-1')).toEqual([]);
    });

    it('of a plugin never approved is its name and state alone', async () => {
      await store.write('deploys', pagePlugin(), {
        baseHash: null,
        approve: false,
      });

      expect(await runner.blocksForRun('run-1')).toMatchObject([
        {
          name: 'Deploys',
          state: 'unapproved',
          contentHash: null,
          view: [],
          page: null,
          buttons: [],
          places: [],
        },
      ]);
    });

    it('has the summary of the newest run that worked, kept through a failed one, and its fields empty before the first', async () => {
      await approvedPlugin('deploys', { summary: { value: '/n' } });
      const summaryNow = async () =>
        (await runner.blocksForRun('run-1'))[0]?.summary;
      expect(await summaryNow()).toMatchObject({ value: null, problem: null });

      answerData({ n: 7 });
      const run = await runner.run('deploys', { runId: 'run-1' });
      expect(run.summary).toMatchObject({ value: '7' });
      respond = async () => result({ code: 1 });
      const failed = await runner.run(
        'deploys',
        { runId: 'run-1' },
        { force: true },
      );

      expect(failed).toMatchObject({
        error: 'exit 1',
        summary: { value: '7' },
      });
      expect(await summaryNow()).toMatchObject({ value: '7' });
    });
  });

  it('keeps the data on show good for a press after only the places changed', async () => {
    const buttons = [{ id: 'retry', command: 'echo retry' }];
    const summary = { value: '/n' };
    await approvedPlugin('deploys', { summary, buttons });
    const { at: dataAt } = await runner.run('deploys', { runId: 'run-1' });

    await approvedPlugin('deploys', { summary, buttons, places: [] });

    expect((await runner.run('deploys', { runId: 'run-1' })).at).toBe(dataAt);
    await expect(
      runner.press('deploys', 'retry', { runId: 'run-1' }, { dataAt }),
    ).resolves.toMatchObject({ error: null });
  });

  it('leaves the data out of a summary-only answer and keeps it for the page', async () => {
    answerData({ n: 7 });
    await approvedPlugin('deploys', { summary: { value: '/n' } });

    const short = await runner.run(
      'deploys',
      { runId: 'run-1' },
      { summaryOnly: true },
    );

    expect(short).toMatchObject({ data: null, summary: { value: '7' } });
    expect(await runner.run('deploys', { runId: 'run-1' })).toMatchObject({
      at: short.at,
      data: { n: 7 },
    });
    expect(calls).toHaveLength(1);
  });

  describe('for a project', () => {
    const SUMMARY = { summary: { value: '/n' } };
    let at: { projectId: string; folder: string };

    beforeEach(() => {
      projects.set('p-1', { folder: work });
      at = { projectId: 'p-1', folder: work };
    });

    it("runs in the project's own folder, one run shared with a thread there", async () => {
      await approvedPlugin('deploys', SUMMARY);

      const here = await runner.run('deploys', at);
      const thread = await runner.run('deploys', { runId: 'run-1' });

      expect(calls.map(({ cwd }) => cwd)).toEqual([work]);
      expect(thread).toEqual(here);
    });

    it.each([
      ['a plugin for every folder', { ...SUMMARY, folders: [] }],
      ['a plugin with no summary', {}],
      ['a plugin switched off there', { ...SUMMARY, places: ['strip'] }],
    ])('refuses %s and does not list it', async (_what, change) => {
      await approvedPlugin('deploys', change);

      await expect(runner.run('deploys', at)).rejects.toMatchObject({
        errorCode: 'PLUGIN_NOT_IN_PROJECT',
      });
      expect((await runner.blocksForProject('p-1', false)).blocks).toEqual([]);
      expect(calls).toEqual([]);
    });

    it('refuses a plugin of other folders, one changed and one switched off', async () => {
      await approvedPlugin('elsewhere', { ...SUMMARY, folders: [other] });
      await approvedPlugin('off', { ...SUMMARY, enabled: false });
      await approvedPlugin('changed', SUMMARY);
      await writeFile(
        liveManifest('changed'),
        plugin({ ...SUMMARY, command: 'echo later' }),
      );

      for (const [slug, errorCode] of [
        ['elsewhere', 'PLUGIN_FOLDER_MISMATCH'],
        ['off', 'PLUGIN_DISABLED'],
        ['changed', 'PLUGIN_NOT_APPROVED'],
      ] as const) {
        await expect(runner.run(slug, at)).rejects.toMatchObject({ errorCode });
      }
      expect(calls).toEqual([]);
      expect(
        (await runner.blocksForProject('p-1', false)).blocks.map(
          ({ slug }) => slug,
        ),
      ).toEqual(['changed']);
    });

    it('lets the live file take a changed plugin off, and never put one on', async () => {
      await approvedPlugin('on', SUMMARY);
      await approvedPlugin('off', { ...SUMMARY, places: [] });
      await writeFile(
        liveManifest('on'),
        plugin({ ...SUMMARY, name: 'Later', places: [] }),
      );
      await writeFile(
        liveManifest('off'),
        plugin({ ...SUMMARY, name: 'Later' }),
      );

      expect((await runner.blocksForProject('p-1', false)).blocks).toEqual([]);
    });

    it("lists a plugin of the repository the project's folder is a worktree of, and answers without the data when asked so", async () => {
      projects.set('p-2', { folder: worktree });
      rootOf.set(worktree, work);
      answerData({ n: 7 });
      await approvedPlugin('deploys', SUMMARY);
      await runner.run('deploys', { projectId: 'p-2', folder: worktree });

      const short = await runner.blocksForProject('p-2', true);

      expect(short).toMatchObject({
        folder: worktree,
        folderFound: true,
        blocks: [
          {
            folder: worktree,
            summary: { value: '7' },
            result: { data: null, summary: { value: '7' } },
          },
        ],
      });
      expect(
        (await runner.blocksForProject('p-2', false)).blocks[0]?.result?.data,
      ).toEqual({ n: 7 });
    });

    it("refuses a run and a press shown over a folder that is no longer the project's", async () => {
      await approvedPlugin('deploys', {
        ...SUMMARY,
        folders: [root],
        buttons: [{ id: 'retry', command: 'echo retry' }],
      });
      const { at: dataAt } = await runner.run('deploys', at);
      projects.set('p-1', { folder: other });

      await expect(runner.run('deploys', at)).rejects.toMatchObject({
        errorCode: 'PLUGIN_FOLDER_CHANGED',
      });
      await expect(
        runner.press('deploys', 'retry', at, { dataAt }),
      ).rejects.toMatchObject({ errorCode: 'PLUGIN_FOLDER_CHANGED' });
      expect(calls).toHaveLength(1);
    });

    it('says a project folder that is gone was not found and runs nothing', async () => {
      await approvedPlugin('deploys', SUMMARY);
      await rm(work, { recursive: true });

      expect(await runner.blocksForProject('p-1', false)).toMatchObject({
        folder: work,
        folderFound: false,
      });
      await expect(runner.run('deploys', at)).rejects.toMatchObject({
        errorCode: 'PLUGIN_FOLDER_INVALID',
      });
      expect(calls).toEqual([]);
    });

    it('answers not found for a project that is gone', async () => {
      await approvedPlugin('deploys', SUMMARY);

      await expect(
        runner.run('deploys', { projectId: 'gone', folder: work }),
      ).rejects.toMatchObject({ errorCode: 'PROJECT_NOT_FOUND' });
      await expect(
        runner.blocksForProject('gone', false),
      ).rejects.toMatchObject({ errorCode: 'PROJECT_NOT_FOUND' });
    });
  });

  it('refuses a request that names no place, half of one or two', async () => {
    projects.set('p-1', { folder: work });
    await approvedPlugin('deploys', { summary: { value: '/n' } });

    for (const place of [
      {},
      { projectId: 'p-1' },
      { folder: work },
      { runId: 'run-1', folder: work },
      { runId: 'run-1', projectId: 'p-1', folder: work },
    ]) {
      await expect(runner.run('deploys', place)).rejects.toMatchObject({
        errorCode: 'PLUGIN_PLACE_INVALID',
      });
    }
    expect(calls).toEqual([]);
  });
});
