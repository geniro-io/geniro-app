#!/usr/bin/env node
/**
 * A server of your own from the installer to a turn that outlives a restart,
 * each part the real one: systemd, sshd, `ssh`, install.sh and the code the
 * app opens a machine with. Only the model is played (`fake-model.mjs`).
 *
 *   node scripts/build-server.mjs --arch arm64
 *   node scripts/remote-stand/flow.mjs release/server/geniro-server-<version>-linux-arm64.tar.gz [--keep]
 *
 * It puts up a stand of its own and takes it down, unless told to keep it.
 */
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { delimiter, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs, promisify } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { keep: { type: 'boolean', default: false } },
});
const [archive] = positionals;
if (archive === undefined) {
  throw new Error('use: flow.mjs <geniro-server-….tar.gz> [--keep]');
}

const STAND = join(import.meta.dirname, 'remote-stand.mjs');
const UI = join(import.meta.dirname, '..', '..', 'apps', 'ui');
const NAME = `flow-${randomBytes(6).toString('hex')}`;
const WAIT_MS = 180_000;
const COMMAND =
  'echo ran >> ~/began; while [ ! -e ~/go ]; do sleep 1; done; echo finished';
const ASKED = `@@ Bash ${JSON.stringify({ command: COMMAND })}\n@@ say All of it is done.`;

const step = (text) => console.log(`- ${text}`);

async function until(what, read) {
  for (const end = Date.now() + WAIT_MS; ;) {
    const answer = await read();
    if (answer) {
      return answer;
    }
    if (Date.now() > end) {
      throw new Error(`never came: ${what}`);
    }
    await sleep(500);
  }
}

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

const { runnerImport } = await import(
  createRequire(join(UI, 'package.json')).resolve('vite')
);
const app = async (file) =>
  (
    await runnerImport(join(UI, 'src', file), {
      root: UI,
      configFile: false,
      logLevel: 'error',
    })
  ).module;
const { MachinesService } = await app('main/machines/machines.service.ts');
const { machineIdentity, openRelay } = await app(
  'main/machines/machine-relay.ts',
);
const { userSsh } = await app('main/machines/ssh.ts');
const { REMOTE_ROUTE_SESSION, REMOTE_SESSION_COOKIE } =
  await app('shared/remote.ts');

/** What the app keeps between two launches. */
const kept = { machines: [], sessions: new Map(), pairings: 0 };

/** The app on the Mac, from its launch to its quit. */
function launch() {
  let port = null;
  const ask = (
    path,
    { body, session = kept.sessions.get(kept.machines[0].id) } = {},
  ) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        cookie: `${REMOTE_SESSION_COOKIE}=${session}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const service = new MachinesService({
    enabled: () => true,
    machines: () => kept.machines,
    save: (machines) => {
      kept.machines = machines;
    },
    ssh: userSsh,
    relay: openRelay,
    identity: machineIdentity,
    session: {
      holds: async (id, localPort) => {
        port = localPort;
        const session = kept.sessions.get(id);
        return (
          session !== undefined &&
          (await (await ask(REMOTE_ROUTE_SESSION, { session })).json()).paired
        );
      },
      keep: async (id, _port, token) => {
        kept.pairings += 1;
        kept.sessions.set(id, token);
      },
      takeBack: async () => undefined,
      forget: async () => undefined,
    },
    windows: {
      open: async () => {
        const page = await ask('/');
        assert.equal(page.status, 200);
        assert.match(await page.text(), /name="geniro-owner"/);
      },
      close: () => undefined,
    },
    deviceLabel: 'Geniro on a test Mac',
    appVersion: '0.0.0',
    changed: () => undefined,
    log: () => undefined,
  });
  service.sync();
  return {
    service,
    call: async (path, body) => {
      const response = await ask(path, { body });
      const text = await response.text();
      assert.ok(response.ok, `${path} answered ${response.status}: ${text}`);
      return JSON.parse(text);
    },
  };
}

const port = await freePort();
let mac = null;
let ours = false;
try {
  step(
    'a machine with systemd and sshd, and Geniro installed on it by install.sh',
  );
  const { address, path } = JSON.parse(
    execFileSync(
      process.execPath,
      [
        STAND,
        'up',
        NAME,
        '--port',
        String(port),
        '--memory',
        '3g',
        '--archive',
        resolve(archive),
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
    ),
  );
  ours = true;
  process.env.PATH = `${path}${delimiter}${process.env.PATH}`;
  const run = promisify(execFile);
  const there = async (script) =>
    (await run(join(path, 'ssh'), [address, script])).stdout.trim();
  await there(
    'printf "ANTHROPIC_BASE_URL=http://127.0.0.1:8099\\nCLAUDE_CODE_OAUTH_TOKEN=any-words\\n" >> ~/.config/geniro/server.env; mkdir -p ~/work; sudo systemctl restart geniro',
  );
  assert.equal(
    await there(
      "ss -Hltn | awk '{print $4}' | grep -v ':22$' | grep -cv '^127\\.' || true",
    ),
    '0',
    'something but sshd listens beyond the loopback',
  );
  const pid = () => there('systemctl show -p MainPID --value geniro');

  step('the app adds it by its SSH address, and opens it without a code');
  mac = launch();
  await until('the machine to be added', async () => {
    const added = await mac.service.add({ name: 'Flow', address });
    return added.ok || console.log(`  ${added.problem}`);
  });
  const { id, geniroId } = kept.machines[0];
  await mac.service.open(id);
  assert.equal(kept.pairings, 1);

  step('a turn starts there, in the middle of a command the Mac goes away');
  const chat = await mac.call('/v1/chats', {
    agentKind: 'claude',
    cwd: '/home/geniro/work',
    approval: 'auto',
  });
  await mac.call(`/v1/chats/${chat.id}/messages`, { text: ASKED });
  await until(
    'the command to begin',
    async () => (await there('cat ~/began 2>/dev/null || true')) === 'ran',
  );
  mac.service.stop();

  step('the service is restarted under the turn');
  const before = await pid();
  await there('sudo systemctl restart geniro');
  assert.notEqual(await pid(), before);
  await there('touch ~/go');

  step('the app comes back with the session it kept, to the same Geniro');
  mac = launch();
  await until(
    'the machine to be ready',
    () => mac.service.list()[0].status === 'ready',
  );
  await mac.service.open(id);
  assert.equal(kept.pairings, 1, 'it paired a second time');
  assert.equal(kept.machines[0].geniroId, geniroId);

  step('the turn is finished, with nothing said or done twice');
  await until('the turn to end', async () =>
    (await mac.call('/v1/chats')).some(
      (row) => row.id === chat.id && row.status === 'completed',
    ),
  );
  const { items } = await mac.call(`/v1/chats/${chat.id}/items`);
  const said = (role) =>
    items
      .filter((item) => item.kind === 'message' && item.role === role)
      .map(({ payload }) => payload.text);
  assert.deepEqual(said('user'), [ASKED]);
  assert.equal(said('assistant').at(-1), 'All of it is done.');
  assert.equal(await there('cat ~/began'), 'ran');
  const seqs = items.map(({ seq }) => seq);
  assert.deepEqual(
    seqs,
    [...new Set(seqs)].sort((a, b) => a - b),
  );
  console.log('ok');
} finally {
  mac?.service.stop();
  if (!ours) {
    console.log('no stand was put up');
  } else if (values.keep) {
    console.log(`kept: ${NAME} on port ${port}`);
  } else {
    execFileSync(process.execPath, [STAND, 'down', NAME], { stdio: 'inherit' });
  }
}
