#!/usr/bin/env node
/**
 * A chat of the Mac on a server of the user's own, with the real app on both
 * ends: it starts there with the code this folder holds, is followed, answered
 * and read here, its agent works with the board, the threads and the browser of
 * the Mac, its work is brought back, is only read while the server is away, catches up, and is put away
 * on both. Only the model is played (`fake-model.mjs`); the Mac's own agent
 * apps are stubs that fail every turn, so an answer can only be the server's.
 *
 *   node scripts/remote-stand/chat-flow.mjs release/server/geniro-server-<version>-linux-arm64.tar.gz [--keep]
 *
 * `--keep` leaves the server and the Mac stand up, and prints its launch id.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';

import {
  askerOf,
  playModel,
  repository,
  until,
  withStands,
} from './own-stands.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { keep: { type: 'boolean', default: false } },
});
const [archive] = positionals;
if (archive === undefined) {
  throw new Error('use: chat-flow.mjs <geniro-server-….tar.gz> [--keep]');
}

const WORKTREE = resolve(import.meta.dirname, '..', '..');
const step = (text) => console.log(`- ${text}`);
const script = (name, ...args) =>
  execFileSync(
    process.execPath,
    [join(WORKTREE, 'scripts', 'stand', name), ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  ).trim();

function macApp() {
  const { launchId, daemonJson } = JSON.parse(
    script('boot.mjs', WORKTREE, '--built', '--fresh', '--remote-access'),
  );
  const page = (code) => JSON.parse(script('cdp.mjs', launchId, 'eval', code));
  const { host, port, token } = page('window.geniro.getDaemonHandle()');
  return {
    launchId,
    page,
    sql: (statement) => {
      const database = new DatabaseSync(join(dirname(daemonJson), 'geniro.db'));
      try {
        return database.prepare(statement).all();
      } finally {
        database.close();
      }
    },
    ask: async (method, path, body) => {
      const response = await fetch(`http://${host}:${port}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/json, text/event-stream',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return {
        status: response.status,
        body: text === '' ? null : JSON.parse(text),
      };
    },
  };
}

let launchId = null;

async function scenario([{ line, there }]) {
  await playModel(there);
  await there(
    'git config --global user.name Server; git config --global user.email server@example.test',
  );
  const { folder, git, serveTo } = repository();
  await serveTo(there);
  /** A chat's rows as the server's own database holds them. */
  const thereRows = async (runId) =>
    JSON.parse(
      (await there(
        `sqlite3 -readonly -json ~/.local/share/geniro/geniro.db "select seq, kind, payload from items where run_id = '${runId}' order by seq"`,
      )) || '[]',
    ).map((row) => ({ ...row, payload: JSON.parse(row.payload) }));
  const exists = async (path) =>
    (await there(`[ -e '${path}' ] && echo yes || echo no`)) === 'yes';

  step('the app adds the server and offers it to the agent app it has');
  const mac = macApp();
  launchId = mac.launchId;
  if (values.keep) {
    console.log(`the Mac stand: ${launchId}, its folder: ${folder}`);
  }
  const added = mac.page(
    `window.geniro.addMachine(${JSON.stringify({ line: await line(), address: null })})`,
  );
  assert.ok(added.ok, added.problem);
  const placeIn = (state) =>
    until(`the server to be ${state}`, async () => {
      const [place] = (await mac.ask('GET', '/v1/machines')).body.machines;
      return place?.state === state && place;
    });
  const place = await until('the server to name its agent apps', async () => {
    const found = await placeIn('ready');
    return found.agents.includes('claude') && found;
  });
  const rowOf = async (runId) =>
    [
      ...(await mac.ask('GET', `/v1/chats?runId=${runId}`)).body,
      ...(await mac.ask('GET', `/v1/teams/runs?runId=${runId}`)).body,
    ][0];
  const rowsHere = async (runId) =>
    (await mac.ask('GET', `/v1/chats/${runId}/items`)).body.items.map(
      ({ seq, kind, payload }) => ({ seq, kind, payload }),
    );
  const settled = (runId) =>
    until('the turn to end', async () => {
      const row = await rowOf(runId);
      return row?.status === 'completed' && row;
    });
  const start = (cwd = folder) =>
    mac.ask('POST', '/v1/chats', {
      runId: randomUUID(),
      agentKind: 'claude',
      cwd,
      approval: 'auto',
      location: place.location,
    });
  const say = (runId, text) =>
    mac.ask('POST', `/v1/chats/${runId}/messages`, {
      text,
      clientMessageId: randomUUID(),
    });

  step('a chat starts there in a copy of its own, cut from a clone it made');
  const started = await start();
  assert.equal(started.status, 201, JSON.stringify(started.body));
  const { id, cwd } = started.body;
  assert.ok(await exists('/home/geniro/Geniro/shelf/README.md'));
  assert.notEqual(cwd, '/home/geniro/Geniro/shelf');
  const ask = `@@ Bash ${JSON.stringify({ command: 'hostname; git branch --show-current; echo mine > note.txt' })}\n@@ say Shelved.`;
  assert.equal((await say(id, ask)).status, 201);
  await settled(id);
  assert.match(
    JSON.stringify(await rowsHere(id)),
    new RegExp(`geniro/chat-${id}`),
  );
  assert.equal(
    await there('git -C ~/Geniro/shelf status --porcelain'),
    '',
    'the chat wrote into the clone itself',
  );

  step('the server and the Mac hold the same rows');
  const same = () =>
    until('the copy to be whole', async () => {
      const [here, away] = [await rowsHere(id), await thereRows(id)];
      return (
        here.length === away.length &&
        JSON.stringify(here) === JSON.stringify(away)
      );
    });
  await same();

  step('git of the chat is asked on the server');
  const call = (method, args) =>
    mac.page(
      `window.geniro.callMachine(${JSON.stringify(place.location.slice('machine:'.length))}, ${JSON.stringify(method)}, ${JSON.stringify(args)})`,
    );
  assert.equal(call('getGitInfo', [cwd]).branch, `geniro/chat-${id}`);

  step('a terminal of the app opens in the chat’s folder there');
  const terminal = randomUUID();
  const screen = () => mac.page('window.__terminal');
  const type = (text) =>
    mac.page(
      `window.geniro.terminalWrite('${terminal}', ${JSON.stringify(`${text}\r`)}).then(() => true)`,
    );
  mac.page(`(() => {
    window.__terminal = '';
    window.geniro.onTerminalData(({ id, data }) => {
      if (id === '${terminal}') window.__terminal += data;
    });
    return window.geniro.terminalCreate(${JSON.stringify({
      id: terminal,
      machine: place.location.slice('machine:'.length),
      cwd,
      cols: 200,
      rows: 40,
    })}).then(() => true);
  })()`);
  type('echo "at:$(hostname):$PWD:$TERM"');
  const name = await there('hostname');
  await until('the shell to answer', () =>
    screen().includes(`at:${name}:${cwd}:xterm-256color`),
  );

  step('and the conversation goes on in it, in the agent’s own app');
  const { body: target } = await mac.ask('GET', `/v1/handoff/runs/${id}`);
  assert.equal(target.display, `geniro continue ${id}`);
  type(target.display);
  await until('the agent’s own app on that conversation', async () =>
    /claude.* --resume /.test(
      await there("pgrep -af -- '--resume' | grep -v pgrep || true"),
    ),
  );
  mac.page(`window.geniro.terminalKill('${terminal}').then(() => true)`);
  await until(
    'it to end with its terminal',
    async () =>
      (await there("pgrep -af -- '--resume' | grep -v pgrep || true")) === '',
  );

  step('a site its agent runs on localhost there opens in the chat’s browser');
  await there(
    `nohup setsid /opt/geniro/current/node/bin/node -e 'require("http").createServer((q, r) => r.end("<title>" + require("os").hostname() + " " + q.url + "</title>")).listen(4321, "::1")' >/dev/null 2>&1 &`,
  );
  mac.page(
    `window.geniro.browserOpenTab('${id}', 'http://localhost:4321/shelf').then(() => true)`,
  );
  const tab = () => mac.page(`window.geniro.browserState('${id}')`).tabs[0];
  await until('the page', () => tab()?.title === `${name} /shelf`);
  assert.equal(tab().leadsElsewhere, true);
  await there("pkill -f 'listen[(]4321'");
  mac.page(
    `window.geniro.browserNavigate('${id}', '${tab().id}', 'http://localhost:4321/gone').then(() => true)`,
  );
  await until('it to say that nothing is there any more', () =>
    /nothing answered/.test(tab()?.error?.description ?? ''),
  );

  step(
    'its agent uses the board, a thread, an agent and the browser of the Mac',
  );
  const shelf = await mac.ask('POST', '/v1/projects', {
    name: 'Shelf',
    folder,
  });
  assert.equal(shelf.status, 201, JSON.stringify(shelf.body));
  const neighbour = await mac.ask('POST', '/v1/chats', {
    runId: randomUUID(),
    agentKind: 'claude',
    cwd: folder,
    approval: 'auto',
  });
  await there(
    `nohup setsid /opt/geniro/current/node/bin/node -e 'require("http").createServer((q, r) => r.end("<title>" + require("os").hostname() + " " + q.url + "</title>")).listen(4322, "::1")' >/dev/null 2>&1 &`,
  );
  const code = `const card = await geniro.create_task({ project: 'Shelf', type: 'task', title: 'Paint the shelf' });
const told = await geniro.message_thread({ thread: '${neighbour.body.id}', message: 'The shelf is painted' });
const page = await geniro.browser_open({ url: 'http://localhost:4322/paint', name: 'Paint' });
return JSON.stringify([card, told, page]);`;
  await say(
    id,
    `@@ execute ${JSON.stringify({ description: 'Use what the Mac has', code })}`,
  );
  await until('the card on the board of the Mac', async () =>
    (await mac.ask('GET', `/v1/tasks?projectId=${shelf.body.id}`)).body.some(
      ({ title }) => title === 'Paint the shelf',
    ),
  );
  await until('the message to wait for the neighbour to begin', async () =>
    (await rowsHere(id)).some(
      ({ payload: { threadMessageSent: sent } }) =>
        sent?.toRunId === neighbour.body.id && sent.outcome === 'waiting',
    ),
  );
  await until('the page it opened', () =>
    mac
      .page(`window.geniro.browserState('${id}')`)
      .tabs.some(({ title }) => title === `${name} /paint`),
  );
  await settled(id);
  await same();
  assert.equal(
    await there(
      'sqlite3 -readonly ~/.local/share/geniro/geniro.db "select count(*) from tasks"',
    ),
    '0',
    'the card is on the board of the server',
  );

  step('a project on the server takes its task and its schedule there');
  const moved = await mac.ask('PATCH', `/v1/projects/${shelf.body.id}`, {
    location: place.location,
  });
  assert.equal(moved.body.location, place.location, JSON.stringify(moved.body));
  const cardOf = async (location) =>
    (
      await mac.ask('POST', '/v1/tasks', {
        projectId: shelf.body.id,
        type: 'task',
        title: 'Saw the planks',
        description: `@@ Bash ${JSON.stringify({ command: 'echo sawn > planks.txt' })}\n@@ say Sawn.`,
        status: 'todo',
        agentKind: 'claude',
        approval: 'auto',
        ...(location === undefined ? {} : { location }),
      })
    ).body;
  const press = ({ id: taskId }) =>
    mac.page(
      `window.geniro.startTaskRun(${JSON.stringify({ taskId, from: 'todo', confirmed: true })})`,
    );
  const taskOf = async (taskId) =>
    (await mac.ask('GET', `/v1/tasks/${taskId}`)).body;
  const planks = await cardOf();
  assert.deepEqual(press(planks), { ok: true });
  const { runId: planksRun } = await taskOf(planks.id);
  const working = await settled(planksRun);
  assert.equal(working.location, place.location);
  assert.equal(await there(`cat '${working.cwd}/planks.txt'`), 'sawn');
  await until(
    'its branch on the card',
    async () => (await taskOf(planks.id)).branch === `geniro/chat-${planksRun}`,
  );
  const schedule = await mac.ask('POST', '/v1/schedules', {
    projectId: shelf.body.id,
    name: 'Dust the shelf',
    prompt: '@@ say Dusted.',
    target: { agentKind: 'claude' },
    repeat: {
      kind: 'manual',
      time: null,
      date: null,
      weekday: null,
      everyHours: null,
    },
  });
  assert.equal(schedule.status, 201, JSON.stringify(schedule.body));
  await mac.ask('POST', `/v1/schedules/${schedule.body.id}/run-now`);
  mac.page('window.geniro.nudgeSchedules().then(() => true)');
  const fire = await until('its run', async () => {
    const { fires } = (
      await mac.ask('GET', `/v1/schedules/${schedule.body.id}/fires`)
    ).body;
    return fires[0]?.runId && fires[0];
  });
  assert.equal((await settled(fire.runId)).location, place.location);

  step('a task that says This Mac stays here');
  const here = await cardOf('mac');
  press(here);
  const stays = await until(
    'its chat',
    async () => (await taskOf(here.id)).runId,
  );
  assert.equal((await rowOf(stays)).location, null);

  step('once its task is done, the folder there goes and the work stays');
  assert.equal(
    (
      await mac.ask('PATCH', `/v1/tasks/${planks.id}/status`, {
        from: (await taskOf(planks.id)).status,
        to: 'done',
      })
    ).status,
    200,
  );
  await until('the folder to go', async () => !(await exists(working.cwd)));
  assert.equal(
    await there(
      `git -C ~/Geniro/shelf show 'geniro/chat-${planksRun}:planks.txt'`,
    ),
    'sawn',
  );

  step('a chat begun in the window of the server is in the list here too');
  const onServer = askerOf(there);
  const own = await onServer({
    method: 'POST',
    path: '/v1/chats',
    body: {
      runId: randomUUID(),
      agentKind: 'claude',
      cwd: '/home/geniro/work',
      approval: 'auto',
    },
  });
  await onServer({
    method: 'POST',
    path: `/v1/chats/${own.id}/messages`,
    body: { text: '@@ say Begun there.', clientMessageId: randomUUID() },
  });
  await until('it to be listed with its rows', async () =>
    JSON.stringify(await rowsHere(own.id).catch(() => null)).includes(
      'Begun there.',
    ),
  );
  assert.equal((await rowOf(own.id)).location, place.location);
  assert.equal((await say(own.id, '@@ say And here.')).status, 201);
  await until('the answer to what was said here', async () =>
    JSON.stringify(await thereRows(own.id)).includes('And here.'),
  );

  step('the server goes away: the chat is read, and nothing is taken');
  await there('sudo systemctl stop geniro');
  await placeIn('no-answer');
  const before = await rowsHere(id);
  assert.ok(before.length > 0);
  const refused = await say(id, 'Are you there?');
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, 'MACHINE_UNREACHABLE');
  assert.deepEqual(await rowsHere(id), before);

  step('it comes back, and the chat goes on');
  await there('sudo systemctl start geniro');
  await placeIn('ready');
  await until('the message to be taken', async () => {
    const said = await say(id, '@@ say Back again.');
    return said.status === 201;
  });
  await until('the answer', async () =>
    JSON.stringify(await rowsHere(id)).includes('Back again.'),
  );
  await settled(id);
  await same();

  step('work not pushed and not committed goes along; .env only once allowed');
  git('commit', '-q', '--allow-empty', '-m', 'feat: not pushed');
  writeFileSync(join(folder, 'draft.txt'), 'draft\n');
  writeFileSync(join(folder, '.env'), 'KEY=synthetic\n');
  const head = git('rev-parse', 'HEAD');
  const files = () =>
    mac.page(`window.geniro.getMachineFiles(${JSON.stringify(folder)})`);
  assert.deepEqual(files().files, ['.env']);
  const without = await start();
  assert.equal(without.status, 201, JSON.stringify(without.body));
  assert.equal(
    await there(`git -C '${without.body.cwd}' rev-parse HEAD`),
    head,
  );
  assert.equal(await there(`cat '${without.body.cwd}/draft.txt'`), 'draft');
  assert.equal(await exists(`${without.body.cwd}/.env`), false);
  mac.page(
    `window.geniro.allowMachineFiles(${JSON.stringify(folder)}, true).then(() => true)`,
  );
  const whole = await start();
  assert.equal(whole.status, 201, JSON.stringify(whole.body));
  assert.equal(await there(`cat '${whole.body.cwd}/.env'`), 'KEY=synthetic');
  assert.doesNotMatch(
    await there(`git -C '${whole.body.cwd}' status --porcelain`),
    /\.env/,
  );

  step('the work comes back into the folder and onto a branch, and out again');
  const work = whole.body.id;
  await say(
    work,
    `@@ Bash ${JSON.stringify({ command: 'echo agent > agent.txt; git add agent.txt; git commit -qm "feat: agent"; echo more >> draft.txt; echo both > README.md' })}\n@@ say Done.`,
  );
  await settled(work);
  writeFileSync(join(folder, 'README.md'), 'mine\n');
  const status = git('status', '--porcelain');
  const bring = (path = '') =>
    mac.ask('POST', `/v1/machines/chats/${work}/bring${path}`);
  const brought = await bring();
  assert.equal(brought.status, 200, JSON.stringify(brought.body));
  assert.deepEqual(brought.body.left, ['README.md']);
  assert.equal(readFileSync(join(folder, 'agent.txt'), 'utf8'), 'agent\n');
  assert.equal(
    readFileSync(join(folder, 'draft.txt'), 'utf8'),
    'draft\nmore\n',
  );
  assert.equal(readFileSync(join(folder, 'README.md'), 'utf8'), 'mine\n');
  assert.equal(git('rev-parse', 'HEAD'), head);
  assert.equal(git('show', `${brought.body.branch}:README.md`), 'both');
  assert.equal((await bring('/undo')).body.undone, true);
  assert.equal(git('status', '--porcelain'), status);

  step('a folder that is no repository works there too');
  const notes = join(mkdtempSync(join(tmpdir(), 'geniro-notes-')), 'notes');
  mkdirSync(notes);
  writeFileSync(join(notes, 'plan.md'), 'plan\n');
  const plain = await start(notes);
  assert.equal(plain.status, 201, JSON.stringify(plain.body));
  assert.equal(await there(`cat '${plain.body.cwd}/plan.md'`), 'plan');

  step(
    'a task whose agent works there starts from the commit here, without what is not committed',
  );
  const agent = await mac.ask('POST', '/v1/agent-library', {
    location: place.location,
    agent: { name: 'Grace · Reviewer', agent: 'claude', approval: 'auto' },
  });
  assert.equal(agent.status, 201, JSON.stringify(agent.body));
  const task = await mac.ask('POST', '/v1/tasks', {
    projectId: shelf.body.id,
    title: 'Write the guide',
    description: '@@ say The guide is written.',
    agentId: agent.body.id,
    status: 'todo',
  });
  assert.equal(task.status, 201, JSON.stringify(task.body));
  const pressed = mac.page(
    `window.geniro.startTaskRun(${JSON.stringify({ taskId: task.body.id, from: 'todo' })})`,
  );
  assert.ok(pressed.ok, pressed.error);
  const card = (await mac.ask('GET', `/v1/tasks/${task.body.id}`)).body;
  assert.equal(card.status, 'in_progress');
  const run = await settled(card.runId);
  assert.equal(run.location, place.location);
  assert.equal(await there(`git -C '${run.cwd}' rev-parse HEAD`), head);
  assert.equal(await exists(`${run.cwd}/draft.txt`), false);
  assert.match(
    JSON.stringify(await rowsHere(card.runId)),
    /The guide is written/u,
  );

  step('archived, its folder there goes and its work stays on its branch');
  const archived = await mac.ask('POST', `/v1/chats/${id}/archive`);
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  await until('the folder to go', async () => !(await exists(cwd)));
  assert.equal(
    await there(`git -C ~/Geniro/shelf show 'geniro/chat-${id}:note.txt'`),
    'mine',
  );

  step('deleted, it is gone on both');
  assert.equal((await mac.ask('DELETE', `/v1/chats/${id}`)).status, 200);
  assert.deepEqual(await thereRows(id), []);
  assert.equal(await rowOf(id), undefined);

  const manager = await mac.ask('POST', '/v1/command-center/chat', {
    agentKind: 'claude',
  });
  assert.equal(manager.status, 201, JSON.stringify(manager.body));
  /** The user lets a new chat there go on without them, through the manager. */
  const allowed = async (words, location, forMs) => {
    const { body: chat } = await mac.ask('POST', '/v1/chats', {
      runId: randomUUID(),
      agentKind: 'claude',
      cwd: folder,
      approval: 'auto',
      location,
    });
    assert.equal((await say(chat.id, '@@ say Ready.')).status, 201);
    await settled(chat.id);
    await say(manager.body.id, words);
    await until(
      'the manager to hear it',
      async () =>
        JSON.stringify(await rowsHere(manager.body.id)).includes(words) &&
        mac.sql(`select status from runs where id = '${manager.body.id}'`)[0]
          .status === 'failed',
    );
    // Its agent app here fails at once, and words are passed on in an open turn alone.
    mac.sql(
      `delete from items where run_id = '${manager.body.id}' and kind in ('turn_complete', 'turn_cancelled', 'error')`,
    );
    const told = await mac.ask('POST', `/v1/mcp/${manager.body.id}/agent`, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'tell_threads',
        arguments: {
          to: [chat.id],
          message: '@@ say Going on.',
          expect_reply: false,
          permission: {
            give: true,
            ...(forMs === undefined
              ? {}
              : { until: new Date(Date.now() + forMs).toISOString() }),
          },
        },
      },
    });
    assert.match(
      JSON.stringify(told.body),
      /may go on without the user/,
      JSON.stringify(told.body),
    );
    await settled(chat.id);
    assert.deepEqual(await marksThere(chat.id), [null]);
    return chat.id;
  };
  /** How each permission of the chat ended, as the server's own database holds it: null for one that stands. */
  const marksThere = async (runId) =>
    JSON.parse(
      (await there(
        `sqlite3 -readonly -json ~/.local/share/geniro/geniro.db "select permission_ended from thread_messages where to_run_id = '${runId}' and permission is not null"`,
      )) || '[]',
    ).map((row) => row.permission_ended);
  const standsHere = async (runId) =>
    (await mac.ask('GET', '/v1/command-center/permissions')).body.permissions
      .flatMap(({ threads }) => threads)
      .filter((thread) => thread.runId === runId)
      .map(({ state }) => state);
  const permissionOf = async (runId) =>
    (
      await mac.ask('GET', '/v1/command-center/permissions')
    ).body.permissions.find(({ threads }) =>
      threads.some((thread) => thread.runId === runId),
    );

  step('what a chat there was allowed ends once the server hears of it');
  const silent = await allowed('The first may merge', place.location);
  await there('sudo systemctl stop geniro');
  await placeIn('no-answer');
  const { id: permissionId } = await permissionOf(silent);
  await mac.ask('POST', `/v1/command-center/permissions/${permissionId}/end`, {
    runId: silent,
  });
  assert.deepEqual(await standsHere(silent), ['ending']);
  assert.deepEqual(await marksThere(silent), [null]);
  await there('sudo systemctl start geniro');
  await placeIn('ready');
  await until(
    'the end to arrive',
    async () => (await standsHere(silent)).length === 0,
  );
  assert.deepEqual(await marksThere(silent), ['user']);

  step('one ended in time stays listed past it, until the server answers');
  const late = await allowed('This one may merge', place.location, 90_000);
  await there('sudo systemctl stop geniro');
  await placeIn('no-answer');
  const { id: lateId, until: lateUntil } = await permissionOf(late);
  const endLate = () =>
    mac.ask('POST', `/v1/command-center/permissions/${lateId}/end`, {
      runId: late,
    });
  await endLate();
  assert.ok(Date.now() < Date.parse(lateUntil), 'its time ran out first');
  await until(
    'its time to run out',
    () => Date.now() > Date.parse(lateUntil) + 1_000,
  );
  await endLate();
  assert.deepEqual(await standsHere(late), ['ending']);
  assert.deepEqual(await marksThere(late), [null]);
  await there('sudo systemctl start geniro');
  await placeIn('ready');
  await until(
    'the end to arrive',
    async () => (await standsHere(late)).length === 0,
  );
  assert.equal((await marksThere(late)).includes(null), false);

  step('and with the server taken out of the app');
  const removed = await allowed('The second may merge', place.location);
  const machineOf = (location) => location.slice('machine:'.length);
  const remove = (location) =>
    mac.page(
      `window.geniro.removeMachine(${JSON.stringify(machineOf(location))})`,
    );
  assert.equal(remove(place.location).accessCommand, null);
  assert.deepEqual(await marksThere(removed), ['user']);
  assert.deepEqual(await standsHere(removed), []);

  const addAgain = async () => {
    const again = mac.page(
      `window.geniro.addMachine(${JSON.stringify({ line: await line(), address: null })})`,
    );
    assert.ok(again.ok, again.problem);
    return until('the server to name its agent apps again', async () => {
      const [found] = (await mac.ask('GET', '/v1/machines')).body.machines;
      return (
        found?.state === 'ready' && found.agents.includes('claude') && found
      );
    });
  };

  step('and with the Mac taken out of the server');
  const again = await addAgain();
  const unpaired = await allowed('The third may merge', again.location);
  const devices = await there('geniro devices --json');
  const [, keyId] = /"keyId":\s*"([^"]+)"/.exec(devices) ?? [];
  assert.ok(keyId, devices);
  await there(`geniro devices remove ${keyId} --json`);
  assert.deepEqual(await marksThere(unpaired), ['user']);
  remove(again.location);

  step('one a silent server kept is named until its time, not called over');
  const last = await addAgain();
  const kept = await allowed('The fourth may merge', last.location);
  await there('sudo systemctl stop geniro');
  await placeIn('no-answer');
  assert.notEqual(remove(last.location).accessCommand, null);
  assert.deepEqual(await standsHere(kept), ['out-of-reach']);
  assert.deepEqual(await marksThere(kept), [null]);
}

try {
  step('a machine with Geniro, and this app on a stand beside it');
  await withStands([{ archive, memory: '3g' }], values.keep, scenario);
} finally {
  if (launchId !== null && !values.keep) {
    script('stop.mjs', WORKTREE, '--launch', launchId);
  }
}
