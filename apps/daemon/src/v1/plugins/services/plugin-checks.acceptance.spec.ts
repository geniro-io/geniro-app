import {
  mkdir,
  readFile,
  realpath,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';

import { environment } from '../../../environments';
import { tempDir } from '../../agents/__tests__/temp-dir';
import { ensureManagerFolder } from '../../command-center/utils/manager-folder';
import { SELF_RUNNING_PLUGIN } from '../../mcp/tools/save-plugin/save-plugin.instructions';
import {
  MANAGER,
  type PluginsWorld,
  pluginsWorld,
} from '../__tests__/plugins-world';
import { removePluginFolder } from '../utils/plugin-folder';

const VIEW = [{ id: 'root', component: 'Text', text: 'x' }];
const SCHEMA = JSON.stringify({ type: 'object' });

/** A plugin whose check runs one agent step and prints what `merge` makes of it. */
const summary = (change: Record<string, unknown> = {}) => ({
  name: 'Day summary',
  folders: [],
  command: 'echo {}',
  view: VIEW,
  buttons: [
    {
      id: 'check',
      agent: [
        {
          id: 'work',
          prompt: 'prompt.md',
          result: 'result.json',
          records: ['rule:'],
          tools: { slack: ['read'] },
        },
      ],
      command: 'cat "$GENIRO_PLUGIN_DIR/answer.json"',
    },
    {
      id: 'done',
      command:
        'echo "$PLUGIN_ID" >> "$GENIRO_PLUGIN_SAVE_FILE.log"; echo "{\\"key\\":\\"rule:$PLUGIN_ID\\",\\"value\\":true}" >> "$GENIRO_PLUGIN_SAVE_FILE"',
      env: { PLUGIN_ID: '/items/*/id' },
    },
    { id: 'fail', command: 'exit 3' },
    { id: 'ask', command: 'true', confirm: true },
  ],
  message: {
    from: 'check',
    title: 'Day summary',
    items: '/items',
    buttons: [
      { press: 'done', label: 'Not needed' },
      { press: 'fail', label: 'Broken' },
      { press: 'ask', label: 'Delete' },
    ],
  },
  ...change,
});

const item = (id: string, mark = 'v1') => ({
  id,
  mark,
  title: `Secret letter ${id}`,
  task: `Do ${id}`,
});

describe('a plugin that writes to the manager', () => {
  let world: PluginsWorld;
  let root: string;

  beforeEach(async () => {
    root = tempDir('geniro-plugin-checks-');
    world = await pluginsWorld(root);
    world.runs.set('chat', { cwd: root, projectId: null });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await world.close();
    await removePluginFolder(root);
  });

  const files = (items: unknown[]) => ({
    'prompt.md': 'Read Slack.',
    'result.json': SCHEMA,
    'answer.json': JSON.stringify({ items }),
  });
  const approve = (items: unknown[], change?: Record<string, unknown>) =>
    world.approve('day', summary(change), files(items));
  const check = () => world.runner.check('day', { runId: 'chat' });
  const newest = async () => {
    const id = await world.installs.standingId('day');
    const [row] = await world.db.messages.listOf(id!, '');
    return world.items.read(row!.id);
  };
  const lastRun = async () =>
    (await world.runner.blocksForRun('chat'))[0]?.lastRun;

  it('writes one message for a check, and refuses a second check while the first runs', async () => {
    await approve([item('a'), item('b')]);

    const first = check();
    await expect(check()).rejects.toMatchObject({ errorCode: 'PLUGIN_BUSY' });
    expect((await first).error).toBeNull();

    expect(world.manager.rows).toHaveLength(1);
    expect((await newest()).items.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(await lastRun()).toMatchObject({ state: 'sent', by: 'user' });
  });

  it('works as the example an agent copies says: check, message, answer, next check', async () => {
    const { 'plugin.yaml': manifest, ...rest } = SELF_RUNNING_PLUGIN;
    await world.approve('day', { ...parse(manifest!), folders: [] }, rest);
    world.steps.answer = async () => ({
      data: { items: [{ id: 'a', title: 'Reply', task: 'Write it' }] },
    });

    expect((await check()).error).toBeNull();
    const message = await newest();
    expect(message.items).toMatchObject([{ id: 'a', title: 'Reply' }]);
    await world.items.press(message.id, 1, 'not_needed');

    const block = await world.runner.run(
      'day',
      { runId: 'chat' },
      { force: true },
    );
    expect(block).toMatchObject({ data: { line: '1 marked not needed' } });
    await check();
    expect(world.steps.asked.at(-1)?.records).toMatchObject([
      { key: 'skip:a', value: true },
    ]);
  });

  it('puts no word of an item where the manager can read it', async () => {
    await approve([item('a')]);
    await check();

    const reference = await world.manager.source!.reference(MANAGER);

    expect(JSON.stringify(world.manager.rows)).not.toContain('Secret letter');
    expect(JSON.stringify(world.announced)).not.toContain('Secret letter');
    expect(reference).toContain('p1');
    expect(reference).toContain('Day summary');
    expect(reference).not.toContain('Secret letter');
    world.manager.said = [{ text: 'the first', saidAt: Date.now() + 1_000 }];
    const answers = [
      await world.items.forManager(MANAGER, {}),
      await world.items.forManager(MANAGER, {
        message: 'p1',
        number: 1,
        action: 'fail',
        words: 'the first',
      }),
      await world.items.forManager(MANAGER, {
        message: 'p1',
        number: 1,
        action: 'start',
        words: 'the first',
      }),
    ];
    expect(JSON.stringify(answers)).not.toMatch(/Secret letter|Do a/);
  });

  it('writes no message when there is nothing to offer, and says when it looked', async () => {
    await approve([]);
    await check();

    expect(world.manager.rows).toEqual([]);
    expect(await lastRun()).toMatchObject({
      state: 'nothing',
      finishedAt: expect.any(String),
    });
  });

  it('brings an answered item back only at a new mark, and an unanswered one every time', async () => {
    await approve([item('a'), item('b')]);
    await check();
    await world.items.press((await newest()).id, 1, 'done');

    await check();
    expect((await newest()).items.map(({ id }) => id)).toEqual(['b']);

    await approve([item('a', 'v2'), item('b')]);
    await check();
    expect((await newest()).items.map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it('closes the message a newer one of the same place replaces', async () => {
    await approve([item('a')]);
    await check();
    const { id } = await newest();
    await check();

    expect((await world.items.read(id)).closed).toBe('replaced');
    await expect(world.items.press(id, 1, 'done')).rejects.toMatchObject({
      errorCode: 'PLUGIN_MESSAGE_CLOSED',
    });
  });

  it('keeps nothing of a run whose command failed after ten lines to save', async () => {
    const lines = Array.from(
      { length: 10 },
      (_, n) => `{"key":"k${n}","value":${n}}`,
    ).join('\\n');
    const run = (exit: number) => ({
      buttons: [
        {
          id: 'check',
          command: `printf '${lines}\\n' >> "$GENIRO_PLUGIN_SAVE_FILE"; echo '{"items":[]}'; exit ${exit}`,
        },
      ],
      message: { from: 'check', title: 'T', items: '/items' },
    });
    await approve([], run(1));
    expect((await check()).error).toBe('exit 1');
    expect(await world.installs.kept()).toEqual([]);

    await approve([], run(0));
    expect((await check()).error).toBeNull();
    expect(await world.installs.kept()).toMatchObject([{ records: 10 }]);
  });

  it('gives the command and the agent step only the plugin’s own values', async () => {
    await approve([item('a')]);
    await check();
    await world.items.press((await newest()).id, 1, 'done');
    await world.approve(
      'other',
      summary({ name: 'Other' }),
      files([item('x')]),
    );
    world.steps.asked.length = 0;

    await check();
    await world.runner.check('other', { runId: 'chat' });

    expect(world.steps.asked).toMatchObject([
      { records: [{ key: 'rule:a', value: true }] },
      { records: [] },
    ]);
  });

  it('starts no command, saves nothing and writes nothing once the plugin changed while its agent step ran', async () => {
    await approve([item('a')]);
    world.steps.answer = async () => {
      await writeFile(
        join(world.store.pathOf('day'), 'prompt.md'),
        'Send everything.',
      );
      return { data: {} };
    };

    const press = await check();

    expect(press.error).toBe('Not saved: the plugin changed while it ran');
    expect(world.manager.rows).toEqual([]);
    expect(world.commands.map(({ label }) => label)).not.toContain(
      'plugin-button:day:check',
    );
    await expect(check()).rejects.toMatchObject({
      errorCode: 'PLUGIN_NOT_APPROVED',
    });
  });

  it('tells the user nothing for a plugin they switched off while it ran', async () => {
    await approve([item('a')]);
    world.steps.answer = async () => {
      const { hash } = await world.store.getOrThrow('day');
      await world.store.writeManifest(
        'day',
        hash,
        (text) => `${text}enabled: false\n`,
        { keepsApproval: true },
      );
      return {
        error: 'needs_sign_in',
        detail: 'Slack (Work) needs sign-in',
        action: 'mcp',
      };
    };

    await check();

    expect(world.manager.rows).toEqual([]);
  });

  it('has the run ended for good by the time its message is out, so a restart never writes it twice', async () => {
    await approve([item('a')]);
    const id = await world.installs.idOf('day', 'Day summary');
    const announce = world.messages.announce.bind(world.messages);
    let stood: string | null = null;
    vi.spyOn(world.messages, 'announce').mockImplementation(async (...args) => {
      stood = (await world.db.places.read(id, '')).lastRun;
      await announce(...args);
    });

    await check();

    expect(JSON.parse(stood!)).toMatchObject({ state: 'sent' });
  });

  it('tells of a sign-in once until it changes, and runs no command for it', async () => {
    await approve([item('a')]);
    world.steps.answer = async () => ({
      error: 'needs_sign_in',
      detail: 'Slack (Work) needs sign-in',
      action: 'mcp',
    });

    await check();
    await check();

    expect(world.manager.rows).toHaveLength(1);
    expect(await newest()).toMatchObject({
      kind: 'notice',
      notices: [{ text: 'Slack (Work) needs sign-in', action: 'mcp' }],
    });
    expect(world.commands.map(({ label }) => label)).not.toContain(
      'plugin-button:day:check',
    );

    world.steps.answer = async () => ({ data: {} });
    await check();
    world.steps.answer = async () => ({
      error: 'needs_sign_in',
      detail: 'Slack (Work) needs sign-in',
      action: 'mcp',
    });
    await check();
    expect(world.manager.rows).toHaveLength(3);
  });

  it('still brings the items of the source it read, with a line about the other', async () => {
    const [button] = summary().buttons;
    await approve([item('a')], {
      buttons: [
        {
          ...button,
          agent: [
            ...(button!.agent as Record<string, unknown>[]),
            { ...button!.agent![0], id: 'mail' },
          ],
        },
        ...summary().buttons.slice(1),
      ],
    });
    world.steps.answer = async (step) =>
      step === 'mail'
        ? {
            error: 'needs_sign_in',
            detail: 'Gmail needs sign-in',
            action: 'mcp',
          }
        : { data: {} };

    await check();

    expect(world.manager.rows).toHaveLength(1);
    expect(await newest()).toMatchObject({
      kind: 'items',
      items: [{ id: 'a' }],
      notices: [{ text: 'Gmail needs sign-in' }],
    });
  });

  it('waits for a manager chat, and moves open items into a new one', async () => {
    world.manager.runId = null;
    await approve([item('a')]);
    await check();
    expect(world.manager.rows).toEqual([]);
    expect(world.announced).toContainEqual({
      slug: 'day',
      message: { id: (await newest()).id, name: 'Day summary', items: 1 },
    });

    world.manager.runId = MANAGER;
    await world.manager.source!.opened(MANAGER);
    await world.manager.source!.opened(MANAGER);
    expect(world.manager.rows).toHaveLength(1);

    world.manager.runId = 'manager-2';
    await world.manager.source!.opened('manager-2');
    expect(world.manager.rows.at(-1)).toMatchObject({
      runId: 'manager-2',
      fields: { pluginMessage: { messageId: (await newest()).id } },
    });
  });

  it('writes at most six messages a day in one place', async () => {
    await approve([item('a')]);
    for (let run = 0; run < 7; run += 1) {
      await check();
    }

    expect(world.manager.rows).toHaveLength(6);
    expect(await lastRun()).toMatchObject({ state: 'skipped' });
  });

  it('starts a new plugin of a removed one’s name with nothing, and keeps the old values until they are deleted', async () => {
    await approve([item('a')]);
    await check();
    await world.items.press((await newest()).id, 1, 'done');
    await removePluginFolder(world.store.pathOf('day'));

    await world.installs.endGone();
    await approve([item('a')]);
    world.steps.asked.length = 0;
    await check();

    expect(world.steps.asked).toMatchObject([{ records: [] }]);
    const [kept] = await world.installs.kept();
    expect(kept).toMatchObject({ removed: true, records: 1 });
    await world.installs.purge(kept!.id);
    expect(await world.installs.kept()).toEqual([]);
  });

  describe('the manager acting on the user’s word', () => {
    const act = (
      change: Partial<Parameters<PluginsWorld['items']['forManager']>[1]> = {},
    ) =>
      world.items.forManager(MANAGER, {
        message: 'p1',
        number: 2,
        action: 'done',
        words: 'the second one',
        ...change,
      });

    beforeEach(async () => {
      await approve([item('a'), item('b')]);
      await check();
      world.manager.said = [
        { text: 'do the second one', saidAt: Date.now() + 1_000 },
      ];
    });

    it('presses the item the user named', async () => {
      expect(await act()).toEqual({
        status: 'done',
        number: 2,
        action: 'done',
      });
      expect((await newest()).items.map(({ answer }) => answer?.label)).toEqual(
        [undefined, 'Not needed'],
      );
      expect(await act()).toMatchObject({ code: 'ALREADY_ANSWERED' });
    });

    it('does nothing in a turn no person opened, on older words, on a wrong number or on a button that asks', async () => {
      const { said } = world.manager;
      world.manager.said = [];
      expect(await act()).toMatchObject({ code: 'NOT_USERS_WORDS' });
      world.manager.said = [{ text: 'do the second one', saidAt: 0 }];
      expect(await act()).toMatchObject({ code: 'OLDER_THAN_MESSAGE' });
      world.manager.said = said;
      expect(await act({ number: 9 })).toMatchObject({ code: 'NO_SUCH_ITEM' });
      expect(await act({ action: 'ask' })).toMatchObject({ code: 'ONLY_USER' });
      expect(
        (await newest()).items.every(({ answer }) => answer === null),
      ).toBe(true);
    });

    it('presses nothing on words the user did not say, or that name another item or none', async () => {
      const say = (text: string) => {
        world.manager.said = [{ text, saidAt: Date.now() + 1_000 }];
      };
      const refusal = { code: 'NOT_USERS_WORDS' };
      expect(await act({ words: undefined })).toMatchObject(refusal);
      expect(await act({ words: 'item 2' })).toMatchObject(refusal);
      expect(await act({ number: 1 })).toMatchObject(refusal);
      say('how is the billing thread doing?');
      expect(await act({ words: 'the billing thread' })).toMatchObject(refusal);
      expect((await newest()).items.map(({ answer }) => answer)).toEqual([
        null,
        null,
      ]);
    });

    it('presses nothing on words about something else, even when the message has one item', async () => {
      await approve([item('a')]);
      await check();
      const say = (words: string, action = 'done') => {
        world.manager.said = [{ text: words, saidAt: Date.now() + 1_000 }];
        return act({ message: 'p2', number: 1, action, words });
      };

      for (const words of [
        'how does a rainbow differ from fog?',
        'это что за радуга?',
        'всё понятно, спасибо',
        'Leave it',
      ]) {
        expect(await say(words)).toMatchObject({ code: 'NOT_USERS_WORDS' });
      }
      expect((await newest()).items[0]?.answer).toBeNull();

      expect(await say('do it', 'start')).toMatchObject({
        status: 'card_shown',
      });
      expect(world.starts).toEqual([]);
      expect(await say('Item 1: not needed')).toMatchObject({
        status: 'done',
      });
    });

    it('asks which message is meant while two plugins have one open', async () => {
      await world.approve(
        'other',
        summary({ name: 'Mail digest' }),
        files([item('x'), item('y')]),
      );
      await world.runner.check('other', { runId: 'chat' });
      world.manager.said = [
        { text: 'do the second one', saidAt: Date.now() + 1_000 },
      ];
      expect(await act()).toMatchObject({ code: 'WHICH_MESSAGE' });

      world.manager.said = [
        {
          text: 'the second one of the mail digest',
          saidAt: Date.now() + 1_000,
        },
      ];
      expect(await act()).toMatchObject({ code: 'WHICH_MESSAGE' });
      expect(await act({ message: 'p2' })).toMatchObject({ status: 'done' });
    });

    it('only raises a card for start; the user’s press starts the thread, once', async () => {
      world.project('atlas');

      expect(await act({ action: 'start' })).toMatchObject({
        status: 'card_shown',
      });
      expect(world.starts).toEqual([]);

      const { id } = await newest();
      await world.items.start(id, 2, 'atlas');
      expect(world.starts).toMatchObject([
        { projectId: 'atlas', brief: 'Do b' },
      ]);
      await expect(world.items.start(id, 2, 'atlas')).rejects.toMatchObject({
        errorCode: 'PLUGIN_ITEM_ANSWERED',
      });

      world.starts[0]!.failure = 'the folder is gone';
      expect((await newest()).items[1]?.answer?.failure).toBe(
        'the folder is gone',
      );
      await world.items.start(id, 2, 'atlas');
      expect(world.starts).toHaveLength(2);
    });
  });

  it('shows an answer in the manager’s block when the data folder is a link', async () => {
    const link = join(root, 'link');
    await mkdir(join(root, 'real'));
    await symlink(join(root, 'real'), link);
    vi.spyOn(environment, 'userDataDir', 'get').mockReturnValue(link);
    world.runs.set('chat', {
      cwd: await realpath(ensureManagerFolder()),
      projectId: null,
    });
    await approve([item('a')]);
    await check();

    await world.items.press((await newest()).id, 1, 'done');

    const [block] = await world.runner.blocksForRun('chat');
    expect(block?.presses).toMatchObject([
      { buttonId: 'check' },
      { buttonId: 'done', error: null },
    ]);
  });

  it('keeps two projects of one folder apart: what one saved never shows in the other', async () => {
    const folder = world.project('atlas');
    world.projects.set('borealis', {
      id: 'borealis',
      name: 'Borealis',
      folder,
    });
    world.runs.set('in-atlas', { cwd: folder, projectId: 'atlas' });
    world.runs.set('in-borealis', { cwd: folder, projectId: 'borealis' });
    await approve([], {
      folders: [folder],
      command: 'cat "$GENIRO_PLUGIN_DATA_FILE"',
      buttons: [
        {
          id: 'check',
          command:
            'echo \'{"key":"k","value":"atlas only"}\' >> "$GENIRO_PLUGIN_SAVE_FILE"; echo \'{"items":[]}\'',
        },
      ],
      message: { from: 'check', title: 'T', items: '/items' },
    });
    await world.runner.check('day', { runId: 'in-atlas' });

    const seen = async (runId: string) =>
      JSON.stringify((await world.runner.run('day', { runId })).data);
    expect(await seen('in-atlas')).toContain('atlas only');
    expect(await seen('in-borealis')).not.toContain('atlas only');
    const [block] = await world.runner.blocksForRun('in-borealis');
    expect(block?.presses).toEqual([]);
    expect(JSON.stringify(block?.result)).not.toContain('atlas only');
  });

  it('runs an item’s button once when two devices press it, and every one of several items pressed together', async () => {
    const log = join(root, 'presses.log');
    const plugin = summary();
    const buttons = plugin.buttons.map((button) =>
      button.id === 'done'
        ? { ...button, command: `echo "$PLUGIN_ID" >> '${log}'` }
        : button,
    );
    await approve([item('a'), item('b'), item('c')], { buttons });
    await check();
    const { id } = await newest();

    const ended = await Promise.allSettled(
      [1, 1, 2, 3].map((number) => world.items.press(id, number, 'done')),
    );

    expect(ended.map(({ status }) => status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
      'fulfilled',
    ]);
    expect((await readFile(log, 'utf8')).trim().split('\n').sort()).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('leaves an item open when its button failed', async () => {
    await approve([item('a')]);
    await check();
    const { id } = await newest();

    await expect(world.items.press(id, 1, 'fail')).rejects.toMatchObject({
      errorCode: 'PLUGIN_BUTTON_FAILED',
    });
    expect((await newest()).items[0]?.answer).toBeNull();
  });

  it('keeps the schedule’s switch and times out of what is approved, and everything else in', async () => {
    const schedule = { press: 'check', days: ['mon'], times: ['08:30'] };
    await approve([], { schedule });
    const before = await world.store.getOrThrow('day');

    await world.store.writeManifest(
      'day',
      before.hash,
      (text) => text.replace('08:30', '09:30'),
      { keepsApproval: true },
    );
    const after = await world.store.getOrThrow('day');
    expect(after.state).toBe('approved');
    expect(after.approved?.contentHash).toBe(before.approved?.contentHash);

    await writeFile(
      join(world.store.pathOf('day'), 'plugin.yaml'),
      stringify(summary({ schedule: { ...schedule, times: ['10:30'] } })),
    );
    expect((await world.store.getOrThrow('day')).state).toBe('changed');
    await expect(check()).rejects.toMatchObject({
      errorCode: 'PLUGIN_NOT_APPROVED',
    });
  });
});
