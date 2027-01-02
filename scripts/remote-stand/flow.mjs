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
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import { playModel, until, withStands } from './own-stands.mjs';
import { playDownloads, publishAs } from './played-release.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { keep: { type: 'boolean', default: false } },
});
const [archive] = positionals;
if (archive === undefined) {
  throw new Error('use: flow.mjs <geniro-server-….tar.gz> [--keep]');
}

const UI = join(import.meta.dirname, '..', '..', 'apps', 'ui');
const COMMAND =
  'echo ran >> ~/began; while [ ! -e ~/go ]; do sleep 1; done; echo finished';
const ASKED = `@@ Bash ${JSON.stringify({ command: COMMAND })}\n@@ say All of it is done.`;

const step = (text) => console.log(`- ${text}`);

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
const { machineProviders } = await app('main/machines/machine-providers.ts');
const { SshWay } = await app('main/machines/own-server/ssh-way.ts');
const { REMOTE_ROUTE_SESSION, REMOTE_SESSION_COOKIE } =
  await app('shared/remote.ts');

/** This way in is the user's own ssh; the one by a line of the server is `line-flow.mjs`. */
const noKey = () => assert.fail('a key of Geniro was asked for');
const keyring = { create: noKey, load: noKey, delete: noKey };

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
    machines: () => kept.machines,
    places: async () => [],
    save: (machines) => {
      kept.machines = machines;
    },
    providers: machineProviders({
      way: (door) => new SshWay(door, keyring),
      keyring,
      knownAddresses: async () => [],
      resolvedAddress: async () => null,
      deviceLabel: 'Geniro on a test Mac',
      // Lines alone leave a key unfinished, and this way in is none.
      unfinished: { all: () => [], put: noKey, drop: () => undefined },
    }),
    relay: openRelay,
    identity: machineIdentity,
    session: {
      held: async (id, localPort) => {
        port = localPort;
        const token = kept.sessions.get(id);
        return token === undefined
          ? null
          : {
              token,
              accepted: (
                await (
                  await ask(REMOTE_ROUTE_SESSION, { session: token })
                ).json()
              ).paired,
            };
      },
      keep: async (id, _port, token) => {
        kept.pairings += 1;
        kept.sessions.set(id, token);
      },
      signOut: async () => undefined,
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
    linked: () => undefined,
    log: () => undefined,
  });
  service.start();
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

let mac = null;

async function scenario([{ address, there }]) {
  await playModel(there);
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
    const added = await mac.service.add({ line: address, address: null });
    return added.ok || console.log(`  ${added.problem}`);
  });
  const { id, geniroId } = kept.machines[0];
  await mac.service.open(id);
  assert.equal(kept.pairings, 1);

  step('a turn starts there, in the middle of a command the Mac goes away');
  const chat = await beginTurn(there);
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
  await finishedOnce(there, chat);

  const asRoot = (script, input) =>
    there(`sudo bash -c '${script.replaceAll("'", `'\\''`)}'`, input);
  const update = async (version, ...options) =>
    JSON.parse(
      await there(`geniro update ${version} --json ${options.join(' ')}`),
    );
  const versionThere = async () =>
    JSON.parse(await there("geniro status --json 2>/dev/null || echo '{}'"))
      .identity?.version;
  await playDownloads(asRoot);

  step('an update waits for the turn that began while it was on its way');
  await publishAs(asRoot, archive, '9.9.8');
  await asRoot('touch /srv/release/hold');
  assert.equal((await update('9.9.8')).state, 'running');
  const second = await beginTurn(there);
  await asRoot('rm /srv/release/hold');
  await until('the new version to be unpacked and to wait', async () =>
    (await there('ls /opt/geniro')).includes('9.9.8-'),
  );
  await sleep(10_000);
  assert.notEqual(await versionThere(), '9.9.8', 'the turn was cut off');
  assert.equal(await there('cat ~/began'), 'ran');
  await there('touch ~/go');
  await until(
    'the new version to answer',
    async () => (await versionThere()) === '9.9.8',
  );
  await finishedOnce(there, second);

  step('one the Mac cannot do without cuts a turn off, and it goes on');
  await publishAs(asRoot, archive, '9.9.9');
  const third = await beginTurn(there);
  assert.equal((await update('9.9.9')).state, 'busy');
  assert.equal((await update('9.9.9', '--at-once')).state, 'running');
  await until(
    'the new version to answer',
    async () => (await versionThere()) === '9.9.9',
  );
  await there('touch ~/go');
  await finishedOnce(there, third);
}

/** A chat in the middle of the command its message asks for. */
async function beginTurn(there) {
  await there('rm -f ~/began ~/go');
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
  return chat;
}

async function finishedOnce(there, chat) {
  await until('the turn to end', async () =>
    (await mac.call('/v1/chats').catch(() => [])).some(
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
}

try {
  step(
    'a machine with systemd and sshd, and Geniro installed on it by install.sh',
  );
  await withStands([{ archive, memory: '3g' }], values.keep, scenario);
} finally {
  mac?.service.stop();
}
