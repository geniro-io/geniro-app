#!/usr/bin/env node
/**
 * A server that works its board with nobody at a window: the autopilot takes
 * cards within its limit, each in a worktree of its own, to a pull request; a
 * person's press merges one; a schedule runs; and what is finished is cleared
 * away. Then what must not be lost: unsaved work git cannot sign, the folder a
 * second Geniro wants, and a turn cut off by a restart or by a kill. GitHub is
 * played by a folder (`fake-gh.mjs`), the model by `fake-model.mjs`.
 *
 *   node scripts/remote-stand/board-flow.mjs release/server/geniro-server-<version>-linux-arm64.tar.gz [--keep]
 */
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';

import { playModel, until, withStands } from './own-stands.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { keep: { type: 'boolean', default: false } },
});
const [archive] = positionals;
if (archive === undefined) {
  throw new Error('use: board-flow.mjs <geniro-server-….tar.gz> [--keep]');
}

const step = (text) => console.log(`- ${text}`);
const DATA = '~/.local/share/geniro';

/** Asks on the machine itself: the daemon as Geniro does, the gateway as an owner's window does. */
const ASK = `
let text = '';
process.stdin.on('data', (chunk) => { text += chunk; }).on('end', async () => {
  const { gateway, session, method, path, body } = JSON.parse(text);
  const daemon = JSON.parse(require('fs').readFileSync(process.env.HOME + '/.local/share/geniro/daemon.json', 'utf8'));
  const response = await fetch('http://127.0.0.1:' + (gateway ? 47617 : daemon.port) + path, {
    method,
    headers: {
      ...(gateway ? { cookie: 'geniro_remote=' + session, 'x-geniro-remote': '1' } : { authorization: 'Bearer ' + daemon.token }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  console.log(JSON.stringify({ status: response.status, text: await response.text() }));
});`;

async function scenario([{ there }]) {
  const ask = async (request) => {
    const { status, text } = JSON.parse(
      await there(
        `node -e '${ASK.replaceAll("'", `'\\''`)}'`,
        JSON.stringify(request),
      ),
    );
    assert.ok(
      status < 300,
      `${request.method} ${request.path} answered ${status}: ${text}`,
    );
    return text === '' ? null : JSON.parse(text);
  };
  const daemon = (method, path, body) => ask({ method, path, body });
  const card = (id) => daemon('GET', `/v1/tasks/${id}`);
  const cardIn = (id, status) =>
    until(`card ${id} in ${status}`, async () => {
      const row = await card(id);
      return row.status === status && row;
    });
  const exists = async (path) =>
    (await there(`[ -e '${path}' ] && echo yes || echo no`)) === 'yes';
  const status = async () => JSON.parse(await there('geniro status --json'));
  const answering = () =>
    until('the service to answer', async () => {
      const said = await status().catch(() => null);
      return said?.identity && said.problem === null && said;
    });

  await playModel(there);
  await answering();
  step('git has no name there, and the machine says so');
  assert.equal((await status()).identity.needsGitIdentity, true);

  await there(
    'set -e; mkdir -p ~/github/acme ~/github/checks; git init -q --bare -b main ~/github/acme/shelf.git; ' +
      'git clone -q ~/github/acme/shelf.git ~/work/shelf 2>/dev/null; cd ~/work/shelf; git checkout -q -b main 2>/dev/null || true; echo shelf > README.md; git add .; ' +
      'git -c user.name=Ada -c user.email=ada@example.com commit -q -m first; git push -q origin main',
  );
  const project = await daemon('POST', '/v1/projects', {
    name: 'Shelf',
    folder: '/home/geniro/work/shelf',
  });
  const newCard = (title, lines, over = {}) =>
    daemon('POST', '/v1/tasks', {
      projectId: project.id,
      title,
      description: lines.join('\n'),
      agentKind: 'claude',
      status: 'todo',
      ...over,
    });
  const bash = (command) => `@@ Bash ${JSON.stringify({ command })}`;
  const report = (to) =>
    `@@ execute ${JSON.stringify({ description: 'Report on the card', code: `return await geniro.update_task(${JSON.stringify({ status: to, report: 'Done.' })})` })}`;
  const working = (name) =>
    `echo ${name} >> ~/began; sleep 5; echo ${name} > ${name}.txt`;
  const opensPullRequest = (name) =>
    `git add -A && git -c user.name=Ada -c user.email=ada@example.com commit -qm ${name} && git push -q origin HEAD && gh pr create --title ${name} --body work`;

  step(
    'the autopilot takes two cards within its limit of one, each in a copy of its own, to a pull request',
  );
  const cards = [];
  for (const name of ['one', 'two']) {
    cards.push(
      await newCard(name, [
        bash(working(name)),
        bash(opensPullRequest(name)),
        report('in_review'),
        '@@ say Ready.',
      ]),
    );
  }
  await daemon('PATCH', `/v1/projects/${project.id}`, {
    autopilotEnabled: true,
    autopilotIntakeStatus: 'todo',
    autopilotMaxConcurrent: 1,
  });
  let most = 0;
  await until('both cards in review', async () => {
    const rows = await Promise.all(cards.map(({ id }) => card(id)));
    most = Math.max(
      most,
      rows.filter((row) => row.status === 'in_progress').length,
    );
    return rows.every((row) => row.status === 'in_review');
  });
  assert.equal(most, 1, 'the autopilot went past its limit');
  const [first, second] = await Promise.all(cards.map(({ id }) => card(id)));
  assert.notEqual(first.worktreePath, second.worktreePath);
  for (const row of [first, second]) {
    assert.ok(
      await exists(row.worktreePath),
      'its copy is gone before its card is finished',
    );
    assert.equal(row.pullRequests.length, 1);
  }

  step(
    'nothing is merged by itself; a press merges it, its card is finished and its copy goes',
  );
  const pulls = async () => JSON.parse(await there('cat ~/github/pulls.json'));
  assert.deepEqual(
    (await pulls()).map(({ state }) => state),
    ['OPEN', 'OPEN'],
  );
  const { sessionToken } = JSON.parse(
    await there(
      `geniro pair --json --device "Board flow" --access ${randomUUID()}`,
    ),
  );
  const press = async (channel, ...args) => {
    const { value, error, refusal } = await ask({
      gateway: true,
      session: sessionToken,
      method: 'POST',
      path: '/__geniro/bridge',
      body: { channel: `geniro:${channel}`, args },
    });
    assert.equal(error ?? refusal, undefined);
    return value;
  };
  const [{ owner, repo, number, url }] = first.pullRequests;
  const ref = { owner, repo, number, url };
  const { headSha, base, method } = await press('readPullRequestMerge', ref);
  assert.deepEqual(
    await press('mergePullRequest', {
      ref,
      runId: first.runId,
      headSha,
      base,
      choice: { method },
      skipReview: false,
    }),
    { status: 'merged' },
  );
  await cardIn(first.id, 'done');
  await until(
    'the copy of the merged card to go',
    async () => !(await exists(first.worktreePath)),
  );

  step('a failed check goes back to the agent that opened the pull request');
  await there(`echo FAILURE > ~/github/checks/geniro-task-${second.id}`);
  await until('the agent to be told and to answer', async () => {
    const { items } = await daemon(
      'GET',
      `/v1/chats/${second.runId}/items?limit=200`,
    );
    const told = items.findIndex(
      ({ payload }) => payload.pullRequestChecks !== undefined,
    );
    return (
      told !== -1 &&
      items.slice(told).some(({ kind }) => kind === 'turn_complete')
    );
  });

  step('a deleted card takes its copy with it');
  await daemon('DELETE', `/v1/tasks/${second.id}`);
  await until(
    'the copy of the deleted card to go',
    async () => !(await exists(second.worktreePath)),
  );

  step(
    'unsaved work git cannot sign stays where it is, and the board can say why',
  );
  const unsaved = await newCard('unsaved', [
    bash('echo work > unsaved.txt'),
    report('done'),
  ]);
  const kept = await cardIn(unsaved.id, 'done');
  const why = await until(
    'the reason it was kept',
    async () => (await press('readKeptWorktrees'))[unsaved.id],
  );
  assert.match(why, /could not be committed/);
  assert.ok(await exists(`${kept.worktreePath}/unsaved.txt`));
  await there(
    'git config --global user.name Ada && git config --global user.email ada@example.com',
  );
  await until(
    'the machine to see the name',
    async () => !(await status()).identity.needsGitIdentity,
  );

  step(
    'a second Geniro on the same folder leaves, and the first is not touched',
  );
  const pid = () => there('systemctl show -p MainPID --value geniro');
  const before = [
    await pid(),
    await there(`cat ${DATA}/settings.json | md5sum`),
  ];
  const refused = await there('geniro serve 2>&1; echo "code $?"');
  assert.match(refused, /already runs on/);
  assert.match(refused, /code 1$/);
  assert.deepEqual(
    [await pid(), await there(`cat ${DATA}/settings.json | md5sum`)],
    before,
  );

  step(
    'a restart goes on with the card it cut off, and clears the copy it could not before',
  );
  const slow = (name) =>
    bash(
      `echo ${name} >> ~/began; while [ ! -e ~/go-${name} ]; do sleep 1; done`,
    );
  const began = (name) =>
    until(
      `${name} to begin`,
      async () => (await there(`grep -c '^${name}$' ~/began || true`)) !== '0',
    );
  const restarted = await newCard('restarted', [
    slow('restarted'),
    report('in_review'),
  ]);
  await began('restarted');
  await there('sudo systemctl restart geniro');
  await there('touch ~/go-restarted');
  await answering();
  await cardIn(restarted.id, 'in_review');
  await until(
    'the kept copy to go',
    async () => !(await exists(kept.worktreePath)),
  );
  assert.equal(
    await there(
      `git -C ~/work/shelf show geniro/task-${unsaved.id}:unsaved.txt`,
    ),
    'work',
  );

  step(
    'after a kill the next one takes the folder over, and starts no cut-off card again by itself',
  );
  const killed = await newCard('killed', [slow('killed'), report('in_review')]);
  await began('killed');
  const cut = await pid();
  await there('sudo systemctl kill -s KILL --kill-whom=main geniro');
  await until(
    'systemd to start it again',
    async () => !['0', cut].includes(await pid()),
  );
  await answering();
  await there('touch ~/go-killed; sleep 45');
  assert.equal(
    await there("grep -c '^killed$' ~/began"),
    '1',
    'the card was worked a second time',
  );
  assert.notEqual((await card(killed.id)).status, 'in_review');

  step('a daemon that dies is started again by itself');
  const daemonPid = () =>
    there(
      `node -p "JSON.parse(require('fs').readFileSync(process.env.HOME + '/.local/share/geniro/daemon.json')).pid"`,
    );
  const died = await daemonPid();
  await there(`kill -9 ${died}`);
  await until(
    'another daemon',
    async () => (await daemonPid().catch(() => died)) !== died,
  );
  await answering();

  step(
    'a schedule runs on time with no window, and one ten minutes late is missed',
  );
  const onTime = await scheduleIn(there, daemon, project.id, 'on time');
  await until(
    'its run to end',
    async () => (await fires(daemon, onTime))[0]?.state === 'done',
  );
  const late = await scheduleIn(there, daemon, project.id, 'late');
  await there('sudo systemctl stop geniro');
  await there(
    `sqlite3 ${DATA}/geniro.db "update schedules set next_fire_at = next_fire_at - 780000 where id = '${late}'"`,
  );
  await there('sudo systemctl start geniro');
  await answering();
  await until(
    'it to be missed',
    async () => (await fires(daemon, late))[0]?.state === 'missed',
  );
}

const fires = async (daemon, id) =>
  (await daemon('GET', `/v1/schedules/${id}/fires`)).fires;

/** A schedule due at the next whole minute of the machine's own clock but one. */
async function scheduleIn(there, daemon, projectId, name) {
  const [date, time] = (
    await there("date -d '+2 minutes' '+%Y-%m-%d %H:%M'")
  ).split(' ');
  const { id } = await daemon('POST', '/v1/schedules', {
    projectId,
    name,
    prompt: '@@ say Looked.',
    target: { agentKind: 'claude' },
    repeat: { kind: 'once', time, date, weekday: null, everyHours: null },
  });
  return id;
}

step(
  'a machine with systemd and sshd, and Geniro installed on it by install.sh',
);
await withStands([{ archive, memory: '3g' }], values.keep, scenario);
