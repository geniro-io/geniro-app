#!/usr/bin/env node
/**
 * A chat of the Mac on a server of the user's own, with the real app on both
 * ends: it starts there from the folder's branch, is followed, answered and
 * read here, is only read while the server is away, catches up, and is put away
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
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { playModel, until, withStands } from './own-stands.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { keep: { type: 'boolean', default: false } },
});
const [archive] = positionals;
if (archive === undefined) {
  throw new Error('use: chat-flow.mjs <geniro-server-….tar.gz> [--keep]');
}

const WORKTREE = resolve(import.meta.dirname, '..', '..');
const ORIGIN = 'git://127.0.0.1/shelf.git';
const step = (text) => console.log(`- ${text}`);
const script = (name, ...args) =>
  execFileSync(
    process.execPath,
    [join(WORKTREE, 'scripts', 'stand', name), ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  ).trim();

/** The folder of the Mac's own copy, on a branch `origin` has. */
async function repository(there) {
  const folder = join(
    realpathSync(mkdtempSync(join(tmpdir(), 'geniro-shelf-'))),
    'shelf',
  );
  const git = (...args) =>
    execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-q', '-b', 'main', folder]);
  git('config', 'user.name', 'Shelf');
  git('config', 'user.email', 'shelf@example.test');
  writeFileSync(join(folder, 'README.md'), '# Shelf\n');
  git('add', '-A');
  git('commit', '-qm', 'feat: a shelf');
  git('remote', 'add', 'origin', ORIGIN);
  const bundle = `${folder}.bundle`;
  git('bundle', 'create', '-q', bundle, 'main');
  await there('cat > ~/shelf.bundle.b64', readFileSync(bundle, 'base64'));
  await there(
    'git config --global user.name Server; git config --global user.email server@example.test; mkdir -p ~/git; base64 -d ~/shelf.bundle.b64 > ~/shelf.bundle; git clone -q --bare -b main ~/shelf.bundle ~/git/shelf.git; sudo systemd-run --quiet --unit shelf-git --uid geniro git daemon --export-all --listen=127.0.0.1 --base-path=/home/geniro/git',
  );
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return { folder, git };
}

function macApp() {
  const { launchId } = JSON.parse(
    script('boot.mjs', WORKTREE, '--built', '--fresh', '--remote-access'),
  );
  const page = (code) => JSON.parse(script('cdp.mjs', launchId, 'eval', code));
  const { host, port, token } = page(
    'window.geniro.getDaemonHandle()',
  );
  return {
    launchId,
    page,
    ask: async (method, path, body) => {
      const response = await fetch(`http://${host}:${port}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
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

async function scenario([{ address, there }]) {
  await playModel(there);
  const { folder, git } = await repository(there);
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
    `window.geniro.addMachine(${JSON.stringify({ name: 'Dev server', address })})`,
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
  const source = () =>
    mac.page(
      `window.geniro.getRepositorySource(${JSON.stringify(folder)})`,
    );
  const start = () =>
    mac.ask('POST', '/v1/chats', {
      runId: randomUUID(),
      agentKind: 'claude',
      cwd: folder,
      approval: 'auto',
      location: place.location,
      repositorySource: source(),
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

  step('a branch origin does not have is refused before anything is made');
  git('commit', '-q', '--allow-empty', '-m', 'feat: not pushed');
  const unpushed = await start();
  assert.equal(unpushed.body.code, 'MACHINE_BRANCH_NOT_PUSHED');
  git('reset', '-q', '--hard', 'HEAD~1');

  step('a task whose agent works there starts from main at origin');
  const project = await mac.ask('POST', '/v1/projects', {
    name: 'Shelf',
    folder,
  });
  const agent = await mac.ask('POST', '/v1/agent-library', {
    location: place.location,
    agent: { name: 'Grace · Reviewer', agent: 'claude', approval: 'auto' },
  });
  assert.equal(agent.status, 201, JSON.stringify(agent.body));
  const task = await mac.ask('POST', '/v1/tasks', {
    projectId: project.body.id,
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
  assert.match(
    JSON.stringify(await rowsHere(card.runId)),
    /The guide is written/u,
  );

  step('archived, its folder there goes and its work stays on its branch');
  const archived = await mac.ask('POST', `/v1/chats/${id}/archive`);
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  await until('the folder to go', async () => !(await exists(cwd)));
  assert.equal(
    await there(
      `git -C ~/Geniro/shelf show 'geniro/chat-${id}:note.txt'`,
    ),
    'mine',
  );

  step('deleted, it is gone on both');
  assert.equal((await mac.ask('DELETE', `/v1/chats/${id}`)).status, 200);
  assert.deepEqual(await thereRows(id), []);
  assert.equal(await rowOf(id), undefined);
}

try {
  step('a machine with Geniro, and this app on a stand beside it');
  await withStands([{ archive, memory: '3g' }], values.keep, scenario);
} finally {
  if (launchId !== null && !values.keep) {
    script('stop.mjs', WORKTREE, '--launch', launchId);
  }
}
