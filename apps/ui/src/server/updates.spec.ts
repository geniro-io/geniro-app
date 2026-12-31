import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, expect, it } from 'vitest';

import { ServerUpdates } from './updates';

const BY_ITSELF = { atOnce: false, again: false };
let dir: string;
let now: number;
let isBusy: boolean;
let left: number;
/** What the root service does the moment it is asked; null when it is off. */
let root: (() => void) | null;
/** The id of the ask the root service took last. */
let askedId: string;

const asked = () => join(dir, 'ask', 'version');
const says = (version: string, state: string, problem = '', id = '') =>
  writeFileSync(
    join(dir, 'update.json'),
    JSON.stringify({
      version,
      id,
      state,
      problem,
      at: new Date(now).toISOString(),
    }),
  );
const takeAsk = (): { version: string; id: string } => {
  const [version, id] = readFileSync(asked(), 'utf8').split(' ');
  rmSync(asked());
  askedId = id!;
  return { version: version!, id: id! };
};
/** The root service takes the ask and says at once how it stands. */
const answers = (state: string) => () => {
  const { version, id } = takeAsk();
  says(version, state, '', id);
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'geniro-updates-'));
  mkdirSync(join(dir, 'ask'));
  now = Date.parse('2026-12-30T10:00:00Z');
  isBusy = false;
  left = 0;
  root = answers('running');
});

const updates = () =>
  new ServerUpdates({
    version: '1.0.0',
    dir,
    isBusy: async () => isBusy,
    leave: async () => {
      left += 1;
    },
    now: () => now,
    wait: async (ms) => {
      now += ms;
      root?.();
    },
  });

it('hands a newer version over once, however often the Mac asks while it comes in', async () => {
  expect(await updates().follow('2.0.0', BY_ITSELF)).toMatchObject({
    state: 'running',
  });
  root = null;
  expect(await updates().follow('2.0.0', BY_ITSELF)).toMatchObject({
    state: 'running',
  });
  expect(existsSync(asked())).toBe(false);
});

it('waits for an agent at work, unless the Mac cannot go on without the update', async () => {
  isBusy = true;
  expect((await updates().follow('2.0.0', BY_ITSELF)).state).toBe('busy');
  expect(existsSync(join(dir, 'update.json'))).toBe(false);
  expect(
    (await updates().follow('2.0.0', { atOnce: true, again: false })).state,
  ).toBe('running');
});

it('makes way for the new version only once the turn begun while it came in has ended', async () => {
  const service = updates();
  await service.follow('2.0.0', BY_ITSELF);
  isBusy = true;
  expect(await service.giveWay(askedId)).toEqual({ state: 'busy' });
  expect(left).toBe(0);
  isBusy = false;
  expect(await service.giveWay(askedId)).toEqual({ state: 'gone' });
  expect(left).toBe(1);
});

it('makes way over an agent at work only for the very ask its Mac cannot go on without', async () => {
  const service = updates();
  isBusy = true;
  await service.follow('2.0.0', { atOnce: true, again: false });
  for (const another of ['', randomUUID()]) {
    expect(await service.giveWay(another)).toEqual({ state: 'busy' });
  }
  expect(left).toBe(0);
  expect(await service.giveWay(askedId)).toEqual({ state: 'gone' });
  expect(left).toBe(1);
});

it('takes no word said in the same second on an earlier ask for the one just handed over', async () => {
  const service = updates();
  root = answers('busy');
  await service.follow('2.0.0', BY_ITSELF);
  root = () => void takeAsk();
  await service.follow('2.0.0', BY_ITSELF);
  root = null;
  expect((await service.follow('2.0.0', BY_ITSELF)).state).toBe('running');
  expect(existsSync(asked())).toBe(false);
});

it('keeps to how the update coming in was asked for, whatever another Mac asks meanwhile', async () => {
  const urgent = { atOnce: true, again: false };
  const quiet = updates();
  await quiet.follow('2.0.0', BY_ITSELF);
  isBusy = true;
  expect((await quiet.follow('2.0.1', urgent)).state).toBe('running');
  expect(await quiet.giveWay(askedId)).toEqual({ state: 'busy' });
  expect(left).toBe(0);

  isBusy = false;
  now += 60_000;
  says('2.0.0', 'failed');
  const pressing = updates();
  await pressing.follow('2.0.1', urgent);
  isBusy = true;
  await pressing.follow('2.0.2', BY_ITSELF);
  expect(await pressing.giveWay(askedId)).toEqual({ state: 'gone' });
});

it('hands over the first of two asked at one moment, also before the root service says a word', async () => {
  root = () => void takeAsk();
  const service = updates();
  const states = await Promise.all([
    service.follow('2.0.0', BY_ITSELF),
    service.follow('2.0.1', { atOnce: true, again: false }),
  ]);
  expect(states.map(({ state }) => state)).toEqual(['running', 'running']);
  isBusy = true;
  expect(await service.giveWay(askedId)).toEqual({ state: 'busy' });
});

it('asks again for a version that found an agent at work', async () => {
  says('2.0.0', 'busy');
  isBusy = true;
  expect((await updates().follow('2.0.0', BY_ITSELF)).state).toBe('busy');
  isBusy = false;
  expect((await updates().follow('2.0.0', BY_ITSELF)).state).toBe('running');
});

it('tries a version that failed no second time by itself, a newer one or a press does', async () => {
  says('2.0.0', 'failed', 'It did not start.');
  expect(await updates().follow('2.0.0', BY_ITSELF)).toEqual({
    state: 'failed',
    problem: 'It did not start.',
  });
  expect((await updates().follow('2.0.1', BY_ITSELF)).state).toBe('running');

  says('2.0.0', 'failed');
  expect(
    (await updates().follow('2.0.0', { atOnce: false, again: true })).state,
  ).toBe('running');
});

it('calls an update that never ended a failure', async () => {
  says('2.0.0', 'running');
  now += 60 * 60_000;
  expect((await updates().follow('2.0.0', BY_ITSELF)).state).toBe('failed');
});

it('goes to no version but a newer one, and leaves no wish behind where updates are off', async () => {
  expect((await updates().follow('1.0.0', BY_ITSELF)).state).toBe('current');
  expect((await updates().follow('0.9.0', BY_ITSELF)).state).toBe('current');
  await expect(updates().follow('2.0.0; reboot', BY_ITSELF)).rejects.toThrow(
    'Not a version',
  );
  root = null;
  expect((await updates().follow('2.0.0', BY_ITSELF)).state).toBe('off');
  expect(existsSync(asked())).toBe(false);
  rmSync(join(dir, 'ask'), { recursive: true });
  expect((await updates().follow('2.0.0', BY_ITSELF)).state).toBe('off');
});
