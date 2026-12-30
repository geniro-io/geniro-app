#!/usr/bin/env node
/**
 * One command on a server, one line on the Mac. The server is Ubuntu as it is
 * rented out: root, and nothing Geniro needs. `scripts/install.sh` comes there
 * through a pipe, as from `curl`; only the release it downloads is played. The
 * Mac is the real app on a stand.
 *
 *   node scripts/remote-stand/line-flow.mjs release/server/geniro-server-<version>-linux-<arch>.tar.gz [--keep]
 *
 * `--keep` leaves the server and the Mac stand up, and prints its launch id.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { until, withStands } from './own-stands.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { keep: { type: 'boolean', default: false } },
});
const [archive] = positionals;
if (archive === undefined) {
  throw new Error('use: line-flow.mjs <geniro-server-….tar.gz> [--keep]');
}

const WORKTREE = resolve(import.meta.dirname, '..', '..');
const step = (text) => console.log(`- ${text}`);
const script = (name, ...args) =>
  execFileSync(
    process.execPath,
    [join(WORKTREE, 'scripts', 'stand', name), ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  ).trim();

/** What the release's page and its files answer, for the `curl` of that server alone. */
async function publish(there) {
  const file = basename(archive);
  const tag = `v${/^geniro-server-(.+)-linux-/.exec(file)[1]}`;
  const bytes = readFileSync(archive);
  const url = `https://github.com/geniro-io/geniro-app/releases/download/${tag}/${file}`;
  await there(`mkdir -p /srv/release && cat > /srv/release/${file}`, bytes);
  await there(
    'cat > /srv/release/SHA256SUMS.txt',
    `${createHash('sha256').update(bytes).digest('hex')}  ${file}\n`,
  );
  await there(
    'cat > /srv/release/latest',
    JSON.stringify({ assets: [{ browser_download_url: url }] }),
  );
  await there(
    'cat > /usr/local/bin/curl && chmod 755 /usr/local/bin/curl',
    `#!/bin/bash
for arg; do case "$arg" in https://*) url="$arg" ;; esac; done
out=/dev/stdout
while [ $# -gt 0 ]; do [ "$1" != -o ] || out="$2"; shift; done
exec cat "/srv/release/\${url##*/}" > "$out"
`,
  );
}

/** Publishes the installed Geniro once more as `version`; `isBroken` one never starts. */
async function publishAs(there, version, { isBroken = false } = {}) {
  const name = basename(archive, '.tar.gz').replace(
    /server-.+-linux/,
    `server-${version}-linux`,
  );
  await there(
    `set -e
name=${name}
rm -rf /srv/pack && mkdir -p "/srv/pack/$name"
cp -R /opt/geniro/current/. "/srv/pack/$name"
cd "/srv/pack/$name"
sed -i "s/$(sed 's/[.]/[.]/g' VERSION)/${version}/g" ui/out/server/index.js
grep -q '${version}' ui/out/server/index.js
printf %s '${version}' > VERSION
${isBroken ? "printf '#!/bin/sh\\nexit 1\\n' > bin/geniro" : ':'}
cd /srv/pack && tar -czf "/srv/release/$name.tar.gz" "$name"
cd /srv/release && sha256sum "$name.tar.gz" >> SHA256SUMS.txt
printf '{"assets":[{"browser_download_url":"https://github.com/geniro-io/geniro-app/releases/download/v${version}/%s.tar.gz"}]}' "$name" > 'v${version}'`,
  );
}

function macApp() {
  const { launchId, profile } = JSON.parse(
    script('boot.mjs', WORKTREE, '--built', '--fresh', '--remote-access'),
  );
  const page = (code) => JSON.parse(script('cdp.mjs', launchId, 'eval', code));
  return {
    launchId,
    holds: (keyId) => inKeychain(join(profile, 'home'), keyId),
    add: (line, address = null) =>
      page(`window.geniro.addMachine(${JSON.stringify({ line, address })})`),
    list: () => page('window.geniro.listMachines()'),
    remove: (id) =>
      page(
        `window.geniro.removeMachine(${JSON.stringify(id)}).then(() => true)`,
      ),
  };
}

/** Whether the stand's own keychain, or the one of `home`, holds the key of a machine. */
const inKeychain = (home, id) =>
  spawnSync(
    '/usr/bin/security',
    ['find-generic-password', '-s', 'geniro.machine', '-a', id],
    { env: { HOME: home }, stdio: 'ignore' },
  ).status === 0;

/** The line with one of its parts put another way: `<expiry>.<host key>.<secret>`. */
function altered(line, change) {
  const [, head, tail] = /^(.*\/)([^/]+)$/.exec(line);
  return `${head}${change(tail.split('.')).join('.')}`;
}

let launchId = null;

async function scenario([server]) {
  const { there } = server;
  const keys = () =>
    there('cat /home/geniro/.ssh/authorized_keys 2>/dev/null || true');
  const entered = async () =>
    Number(
      await there(
        "journalctl -u ssh --no-pager | grep -c 'Accepted publickey for geniro' || true",
      ),
    );

  step('one command puts Geniro there and prints the line');
  await there('! command -v git && ! id geniro 2>/dev/null');
  await publish(there);
  const said = await there(
    'bash 2>&1',
    readFileSync(join(WORKTREE, 'scripts', 'install.sh')),
  );
  console.log(
    said.replace(/^/gm, '    ').replace(/\.[\w-]{43}(?=\s|$)/g, '.…'),
  );
  const [printed] = /geniro:\/\/geniro@\S+/.exec(said) ?? [];
  assert.ok(printed, 'no line was printed');
  assert.equal(await there('id -nG geniro'), 'geniro');
  assert.equal(
    await there(
      "ss -Hltn | awk '{print $4}' | grep -v ':22$' | grep -cv '^127\\.' || true",
    ),
    '0',
    'something but sshd listens beyond the loopback',
  );

  step(
    'the line adds the server to the Mac, by the address the Mac knows it under',
  );
  const mac = macApp();
  launchId = mac.launchId;
  if (values.keep) {
    console.log(`the Mac stand: ${launchId}`);
  }
  assert.doesNotMatch(printed, /127\.0\.0\.1/);
  const added = mac.add(printed);
  assert.ok(added.ok, added.problem);
  const { id, address, access } = added.machine;
  assert.match(address, /^geniro@127\.0\.0\.1:/);
  assert.equal(access.by, 'geniro-key');
  assert.ok(mac.holds(access.keyId));
  assert.ok(
    !inKeychain(homedir(), access.keyId),
    'it went into the real Keychain',
  );
  await until('the server to be ready', () => mac.list()[0].status === 'ready');
  const allowed = await keys();
  assert.equal(
    allowed.split('\n').length,
    1,
    'more than the key of the Mac is let in',
  );
  assert.match(
    allowed,
    /^restrict,pty,port-forwarding,permitopen="127\.0\.0\.1:47617",permitopen="localhost:\*",permitlisten="127\.0\.0\.1:1",command="[^\n]*" ssh-ed25519 /,
  );
  assert.match(allowed, new RegExp(`GENIRO_MAC_KEY=${access.keyId} `));
  assert.match(await there('geniro devices'), new RegExp(access.keyId));

  step('the same line a second time lets nobody in');
  const again = mac.add(printed);
  assert.equal(again.ok, false);
  assert.match(again.problem, /not valid any more/);
  assert.equal(await keys(), allowed);

  step('nor does one past its time');
  const late = await server.line();
  await there(
    `sed -i 's/expiry-time="[^"]*"/expiry-time="20200101000000Z"/' /home/geniro/.ssh/authorized_keys`,
  );
  const refusedLate = mac.add(late);
  assert.equal(refusedLate.ok, false);
  console.log(`    ${refusedLate.problem}`);
  const expired = mac.add(
    altered(late, ([, host, secret]) => ['tqtetw', host, secret]),
  );
  assert.equal(expired.ok, false);
  assert.match(expired.problem, /has expired/);
  console.log(`    ${expired.problem}`);
  assert.match(
    await there('geniro devices'),
    new RegExp(`^${access.keyId}[^\n]*$`),
  );

  step('another computer behind the address gets nothing');
  const fresh = await server.line();
  const before = await entered();
  const other = mac.add(
    altered(fresh, ([end, , secret]) => [end, 'A'.repeat(43), secret]),
  );
  assert.equal(other.ok, false);
  assert.match(other.problem, /Another computer answers/);
  assert.equal(await entered(), before);

  step('the same Mac pastes a new line: one entry here, one key there');
  const renewed = mac.add(fresh);
  assert.ok(renewed.ok, renewed.problem);
  assert.equal(renewed.machine.id, id);
  assert.equal(mac.list().length, 1);
  assert.notEqual(renewed.machine.access.keyId, access.keyId);
  await until(
    'the key before to go',
    async () => !(await keys()).includes(access.keyId),
  );
  await until('it to leave the Keychain', () => !mac.holds(access.keyId));

  await until('the Mac to be signed in by the new key', () => {
    const [{ status, problem }] = mac.list();
    return status === 'ready' && problem === null;
  });

  step('where sshd lets no key in, no line is made and the reason is told');
  await there(
    "echo 'AllowUsers root' > /etc/ssh/sshd_config.d/only-root.conf; systemctl reload ssh",
  );
  const refused = await there('geniro connect 2>&1 || true');
  assert.doesNotMatch(refused, /geniro:\/\//);
  assert.match(refused, /AllowUsers root/);
  assert.doesNotMatch(refused, /this Mac/);
  assert.doesNotMatch(await keys(), /geniro-once/);
  console.log(refused.replace(/^/gm, '    '));
  await there('rm /etc/ssh/sshd_config.d/only-root.conf; systemctl reload ssh');

  step(
    'it brings in the version its Mac asks for, with nobody there to type a password',
  );
  const update = async (version) =>
    JSON.parse(
      await there(
        `runuser -l geniro -c 'geniro update ${version} --json --at-once'`,
      ),
    );
  const running = async () =>
    JSON.parse(
      await there(
        "runuser -l geniro -c 'geniro status --json' 2>/dev/null || echo '{}'",
      ),
    );
  assert.equal(
    await there(
      "runuser -l geniro -c 'sudo -n true' 2>/dev/null && echo may || echo may-not",
    ),
    'may-not',
  );
  await publishAs(there, '9.9.8');
  assert.deepEqual(await update('9.9.8'), { state: 'running', problem: null });
  await until(
    'the new version to answer',
    async () => (await running()).identity?.version === '9.9.8',
  );
  await until('the Mac to be back with it', () => {
    const [{ status, version }] = mac.list();
    return status === 'ready' && version === '9.9.8';
  });
  assert.equal((await update('9.9.8')).state, 'current');

  step('one that does not start gives way to the one before, and says so');
  await publishAs(there, '9.9.9', { isBroken: true });
  assert.equal((await update('9.9.9')).state, 'running');
  const failed = await until(
    'the update to fail',
    async () => {
      const said = await update('9.9.9').catch(() => null);
      return said?.state === 'failed' && said;
    },
    6 * 60_000,
  );
  console.log(`    ${failed.problem}`);
  assert.match(failed.problem, /The version before runs again/);
  assert.equal((await running()).identity.version, '9.9.8');

  if (values.keep) {
    return;
  }
  step('removed on the Mac, it is shut out there');
  mac.remove(id);
  await until('the key to go', async () => (await keys()) === '');
  await until(
    'the Keychain to be empty',
    () => !mac.holds(renewed.machine.access.keyId),
  );
  assert.match(await there('geniro devices'), /No Mac is let in/);
}

try {
  step('a machine as it is rented out, and this app on a stand beside it');
  await withStands([{ memory: '3g', bare: true }], values.keep, scenario);
} finally {
  if (launchId !== null && !values.keep) {
    script('stop.mjs', WORKTREE, '--launch', launchId);
  }
}
