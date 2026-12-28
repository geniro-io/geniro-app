import { realpathSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Environments from '../../../environments';
import { tempDir } from '../../agents/__tests__/temp-dir';
import { ensureManagerFolder } from '../../command-center/utils/manager-folder';
import { type PluginsWorld, pluginsWorld } from '../__tests__/plugins-world';
import { removePluginFolder } from '../utils/plugin-folder';

const stand = vi.hoisted(() => ({ on: false }));
vi.mock('../../../environments', async (importOriginal) => {
  const actual = await importOriginal<typeof Environments>();
  return {
    ...actual,
    environment: {
      ...actual.environment,
      get standMode() {
        return stand.on;
      },
    },
  };
});

const at = (day: number, hour: number, minute = 0): Date =>
  new Date(2027, 0, day, hour, minute);

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'];
const plugin = (change: Record<string, unknown> = {}) => ({
  name: 'Day summary',
  folders: [],
  command: 'echo {}',
  view: [{ id: 'root', component: 'Text', text: 'x' }],
  buttons: [{ id: 'check', command: 'true' }],
  schedule: { press: 'check', days: WEEKDAYS, times: ['08:30'] },
  ...change,
});

describe('PluginScheduleService', () => {
  let world: PluginsWorld;
  let root: string;
  let schedule: ReturnType<PluginsWorld['schedule']>;
  let exit: number;

  beforeEach(async () => {
    root = tempDir('geniro-plugin-schedule-');
    world = await pluginsWorld(root);
    schedule = world.schedule();
    exit = 0;
    world.respondWith(async () => ({
      code: exit,
      stdout: '{}',
      stderr: '',
      timedOut: false,
      output: '',
    }));
  });

  afterEach(async () => {
    stand.on = false;
    await schedule.idle();
    await world.close();
    await removePluginFolder(root);
  });

  const presses = (): number =>
    world.commands.filter(({ label }) => label.startsWith('plugin-button:'))
      .length;
  /** Look at each of these moments, letting what each started end. */
  const pass = async (...moments: Date[]): Promise<void> => {
    for (const moment of moments) {
      await schedule.tick(moment);
      await schedule.idle();
    }
  };
  const minutesOf = (day: number): Date[] =>
    Array.from({ length: 24 * 4 }, (_, quarter) => at(day, 0, quarter * 15));

  it('runs once at its time with no chat or window, and again after a restart only the next day', async () => {
    await world.approve('day', plugin());

    await pass(at(4, 8), at(4, 8, 29));
    expect(presses()).toBe(0);
    await pass(at(4, 8, 30), at(4, 8, 31));
    expect(presses()).toBe(1);

    schedule = world.schedule();
    await pass(at(4, 8, 40), at(5, 8, 29));
    expect(presses()).toBe(1);
    await pass(at(5, 8, 30));
    expect(presses()).toBe(2);
  });

  it('leaves the command that draws the plugin to a press, since nobody may be looking', async () => {
    await world.approve('day', plugin());
    world.runs.set('chat', {
      cwd: realpathSync(ensureManagerFolder()),
      projectId: null,
    });
    await pass(at(4, 8), at(4, 8, 30));

    await world.runner.check('day', { runId: 'chat' });
    await world.runner.run('day', { runId: 'chat' });

    const drawn = world.commands.filter(({ label }) => label === 'plugin:day');
    expect(presses()).toBe(2);
    expect(drawn).toHaveLength(1);
  });

  it('makes up a run Geniro was closed at the very start of', async () => {
    await world.approve('day', plugin());
    await pass(at(4, 8));
    vi.spyOn(world.runner, 'runScheduled').mockImplementationOnce(
      () => Promise.withResolvers<never>().promise,
    );
    await schedule.tick(at(4, 8, 30));
    expect(presses()).toBe(0);

    schedule = world.schedule();
    await pass(at(4, 8, 50));

    expect(presses()).toBe(1);
  });

  it('says in the block that it was skipped when the user’s own check was still running', async () => {
    await world.approve('day', plugin());
    await pass(at(4, 8));
    world.runs.set('chat', { cwd: root, projectId: null });
    const { promise: held, resolve: finish } = Promise.withResolvers<void>();
    world.respondWith(async () => {
      await held;
      return { code: 0, stdout: '{}', stderr: '', timedOut: false, output: '' };
    });
    const mine = world.runner.check('day', { runId: 'chat' });
    await vi.waitFor(() => expect(presses()).toBe(1));

    await pass(at(4, 8, 30));

    expect((await world.runner.blocksForRun('chat'))[0]?.lastRun).toMatchObject(
      {
        by: 'schedule',
        state: 'skipped',
        reason: 'It was already running',
      },
    );
    finish();
    await mine;
    expect(presses()).toBe(1);
  });

  it('does not start a run whose schedule was switched off since it came due', async () => {
    await world.approve(
      'day',
      plugin({ schedule: { ...plugin().schedule, on: false } }),
    );

    await expect(world.runner.runScheduled('day', '')).rejects.toMatchObject({
      errorCode: 'PLUGIN_SCHEDULE_OFF',
    });
    expect(world.commands).toEqual([]);
  });

  it('starts nothing all day while switched off, and nothing on a stand', async () => {
    await world.approve(
      'off',
      plugin({
        schedule: {
          press: 'check',
          on: false,
          days: WEEKDAYS,
          times: ['08:30'],
        },
      }),
    );
    await pass(...minutesOf(4));
    expect(world.commands).toEqual([]);
    expect(await schedule.waits()).toBe(false);

    await world.approve('day', plugin());
    expect(await schedule.waits()).toBe(true);
    stand.on = true;
    await pass(...minutesOf(5));
    expect(world.commands).toEqual([]);
    expect(await schedule.waits()).toBe(false);
  });

  it('makes a morning the Mac slept through up once the same day, never the next', async () => {
    await world.approve(
      'day',
      plugin({
        schedule: { press: 'check', days: WEEKDAYS, times: ['07:00', '08:30'] },
      }),
    );
    await pass(at(4, 6));
    await pass(at(4, 9, 10), at(4, 9, 11));
    expect(presses()).toBe(1);

    await pass(at(6, 6, 30));
    expect(presses()).toBe(1);
    await pass(at(6, 7));
    expect(presses()).toBe(2);
  });

  it('does not run a plugin that changed since it was approved', async () => {
    await world.approve('day', plugin());
    await pass(at(4, 8));
    const { hash } = await world.store.getOrThrow('day');
    await world.store.writeManifest(
      'day',
      hash,
      (text) => text.replace('08:30', '08:45'),
      { keepsApproval: false },
    );

    await pass(...minutesOf(4));

    expect(world.commands).toEqual([]);
  });

  it('runs once for each project in its folders, and stops only the one that fails three times in a row', async () => {
    const good = world.project('good');
    const bad = world.project('bad');
    world.project('elsewhere');
    await world.approve('day', plugin({ folders: [good, bad] }));
    world.respondWith(async ({ cwd }) => ({
      code: cwd === bad ? 1 : 0,
      stdout: '{}',
      stderr: '',
      timedOut: false,
      output: '',
    }));

    await pass(...[4, 5, 6, 7].flatMap((day) => [at(day, 8), at(day, 8, 30)]));

    const runsIn = (folder: string): number =>
      world.commands.filter(
        ({ label, cwd }) =>
          label.startsWith('plugin-button:') && cwd === folder,
      ).length;
    expect(runsIn(good)).toBe(4);
    expect(runsIn(bad)).toBe(3);
    const [block] = (await world.runner.blocksForProject('bad', false)).blocks;
    expect(block ?? null).toBeNull();
    world.runs.set('chat', { cwd: bad, projectId: 'bad' });
    expect(
      (await world.runner.blocksForRun('chat'))[0]?.schedule,
    ).toMatchObject({ paused: true, nextRunAt: null });
  });

  it('runs a paused schedule again once the user’s own check works', async () => {
    await world.approve('day', plugin());
    exit = 1;
    await pass(...[4, 5, 6].flatMap((day) => [at(day, 8), at(day, 8, 30)]));
    exit = 0;
    await pass(at(7, 8, 30));
    expect(presses()).toBe(3);

    world.runs.set('chat', { cwd: root, projectId: null });
    await world.runner.check('day', { runId: 'chat' });
    await pass(at(8, 8), at(8, 8, 30));
    expect(presses()).toBe(5);
  });

  it('does not count waiting for a sign-in as a failure', async () => {
    await world.approve(
      'day',
      plugin({
        buttons: [
          {
            id: 'check',
            agent: {
              id: 'work',
              prompt: 'prompt.md',
              result: 'result.json',
              tools: { slack: ['read'] },
            },
          },
        ],
      }),
      { 'prompt.md': 'Read.', 'result.json': '{"type":"object"}' },
    );
    world.steps.answer = async () => ({
      error: 'needs_sign_in',
      detail: 'Slack needs sign-in',
      action: 'mcp',
    });

    await pass(...[4, 5, 6, 7].flatMap((day) => [at(day, 8), at(day, 8, 30)]));

    expect(world.steps.asked).toHaveLength(4);
  });

  it('takes a run the last launch left open for failed, and makes it up the same day', async () => {
    await world.approve('day', plugin());
    await pass(at(4, 8));
    const id = (await world.installs.standingId('day'))!;
    await world.db.places.write(id, '', {
      nextRunAt: at(5, 8, 30),
      lastRun: JSON.stringify({
        startedAt: at(4, 8, 30).toISOString(),
        finishedAt: null,
        by: 'schedule',
        state: 'running',
        reason: null,
      }),
    });

    schedule = world.schedule();
    await pass(at(4, 8, 50));

    expect(presses()).toBe(1);
    expect((await world.db.places.read(id, '')).failures).toBe(0);
  });
});
