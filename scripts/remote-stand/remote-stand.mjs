#!/usr/bin/env node
/**
 * Plays a machine of your own in a container of this Mac's shared Docker.
 * README.md beside this file says how to use it and what it may never touch.
 *
 *   node scripts/remote-stand/remote-stand.mjs up <name> [--archive <tar.gz>] [--bare] [--memory 4g] [--port 2222]
 *   node scripts/remote-stand/remote-stand.mjs down <name>
 *   node scripts/remote-stand/remote-stand.mjs list
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const LABEL = 'geniro.remote-stand';
/** Tells what this very `up` made from a stand of the same name that someone else keeps. */
const MADE_BY = `${LABEL}.made-by=${randomUUID()}`;
const IMAGE = 'geniro-remote-stand:2';
/** What the Dockerfile starts from, so asking it about the machine costs nothing the build would not. */
const BASE_IMAGE = 'ubuntu:24.04';
/** Left free for every other project on the shared Docker machine. */
const SPARE_MEMORY_MB = 4096;
const SPARE_DISK_MB = 10_240;

const here = dirname(fileURLToPath(import.meta.url));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    archive: { type: 'string' },
    bare: { type: 'boolean', default: false },
    memory: { type: 'string', default: '4g' },
    port: { type: 'string', default: '2222' },
  },
});
const [command, name] = positionals;

const docker = (args, options = {}) =>
  (execFileSync('docker', args, { encoding: 'utf8', ...options }) ?? '').trim();
const containerOf = (stand) => `geniro-stand-${stand}`;
const kind = () => (values.bare ? 'bare' : 'full');
const image = () => `${IMAGE}-${kind()}`;
/** One throwaway key and one `ssh` for every stand, so an app started with BIN first on PATH reaches them all. */
const STATE = join(homedir(), '.geniro-stands', 'remote');
const BIN = join(STATE, 'bin');
const KEY = join(STATE, 'id_ed25519');
const CONFIG = join(STATE, 'config');
const KNOWN_HOSTS = join(STATE, 'known_hosts');

function ownContainer(stand) {
  if (!/^[a-z0-9-]{1,30}$/.test(stand ?? '')) {
    throw new Error('name the stand: letters, digits and dashes');
  }
  const found = docker([
    'ps',
    '-a',
    '--filter',
    `label=${LABEL}=${stand}`,
    '--format',
    '{{.Names}}',
  ]);
  return found === containerOf(stand) ? found : null;
}

function requireRoom(memory) {
  const wanted =
    Number.parseInt(memory, 10) * (memory.endsWith('g') ? 1024 : 1);
  const [free, disk] = docker([
    'run',
    '--rm',
    '--label',
    `${LABEL}=probe`,
    '--memory',
    '64m',
    '--network',
    'none',
    BASE_IMAGE,
    'sh',
    '-c',
    "awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo; df -Pm / | awk 'NR==2 {print $4}'",
  ])
    .split('\n')
    .map(Number);
  if (free < wanted + SPARE_MEMORY_MB) {
    throw new Error(
      `not started: ${free} MB of memory free on the Docker machine, ${wanted + SPARE_MEMORY_MB} needed`,
    );
  }
  if (disk < SPARE_DISK_MB) {
    throw new Error(
      `not started: ${disk} MB of disk free on the Docker machine, ${SPARE_DISK_MB} needed`,
    );
  }
}

function up(stand) {
  if (ownContainer(stand) !== null) {
    throw new Error(`${stand} is up already; take it down first`);
  }
  if (values.archive !== undefined && !existsSync(values.archive)) {
    throw new Error(`no archive at ${values.archive}`);
  }
  requireRoom(values.memory);
  docker(
    [
      'build',
      '-q',
      '--label',
      `${LABEL}=image`,
      '--target',
      kind(),
      '-t',
      image(),
      here,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  try {
    prepare(stand);
  } catch (error) {
    for (const id of docker(['ps', '-aq', '--filter', `label=${MADE_BY}`])
      .split('\n')
      .filter(Boolean)) {
      docker(['rm', '-f', '-v', id]);
    }
    throw error;
  }
}

function prepare(stand) {
  const container = containerOf(stand);
  docker([
    'run',
    '-d',
    '--name',
    container,
    '--hostname',
    stand,
    '--label',
    `${LABEL}=${stand}`,
    '--label',
    MADE_BY,
    '--memory',
    values.memory,
    '--cpus',
    '2',
    '--pids-limit',
    '2000',
    '--cgroupns',
    'private',
    '--security-opt',
    'writable-cgroups=true',
    '--tmpfs',
    '/run',
    '--tmpfs',
    '/run/lock',
    '-p',
    `127.0.0.1:${values.port}:22`,
    image(),
  ]);

  prepareSsh();
  const user = values.bare ? 'root' : 'geniro';
  docker(
    [
      'exec',
      '-i',
      '-u',
      user,
      container,
      'sh',
      '-c',
      'umask 077; mkdir -p ~/.ssh; cat > ~/.ssh/authorized_keys',
    ],
    { input: readFileSync(`${KEY}.pub`) },
  );
  if (existsSync(KNOWN_HOSTS)) {
    execFileSync(
      'ssh-keygen',
      ['-q', '-R', `[127.0.0.1]:${values.port}`, '-f', KNOWN_HOSTS],
      { stdio: 'ignore' },
    );
  }
  const address = `ssh://${user}@127.0.0.1:${values.port}`;
  const ssh = (script) =>
    execFileSync(
      join(BIN, 'ssh'),
      ['-o', 'ConnectTimeout=5', address, script],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
    );
  let line = null;
  waitFor(() => ssh('true'), 'sshd');

  if (values.archive !== undefined) {
    execFileSync(
      process.execPath,
      [
        join(here, '..', 'server-install.mjs'),
        address,
        '--archive',
        resolve(values.archive),
      ],
      {
        env: { ...process.env, PATH: `${BIN}${delimiter}${process.env.PATH}` },
        stdio: ['ignore', process.stderr, 'inherit'],
      },
    );
    ({ line } = JSON.parse(
      ssh(`geniro connect --json --address 127.0.0.1:${values.port}`),
    ));
  }
  process.stdout.write(
    `${JSON.stringify({ container, address, path: BIN, line })}\n`,
  );
}

/** The user's own ~/.ssh is never read or written: this `ssh` first on PATH brings the stands' own. */
function prepareSsh() {
  mkdirSync(BIN, { recursive: true, mode: 0o700 });
  if (!existsSync(KEY)) {
    execFileSync('ssh-keygen', [
      '-q',
      '-t',
      'ed25519',
      '-N',
      '',
      '-C',
      'geniro-remote-stand',
      '-f',
      KEY,
    ]);
  }
  writeFileSync(
    CONFIG,
    `Host *\n  IdentityFile "${KEY}"\n  IdentitiesOnly yes\n  UserKnownHostsFile "${KNOWN_HOSTS}"\n  StrictHostKeyChecking accept-new\n  LogLevel ERROR\n`,
  );
  writeFileSync(
    join(BIN, 'ssh'),
    `#!/bin/sh\nexec /usr/bin/ssh -F '${CONFIG}' "$@"\n`,
    { mode: 0o755 },
  );
}

function waitFor(attempt, what) {
  for (let tries = 0; ; tries += 1) {
    try {
      attempt();
      return;
    } catch (error) {
      if (tries === 20) {
        throw new Error(`${what} did not come up`, { cause: error });
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
    }
  }
}

function down(stand) {
  const container = ownContainer(stand);
  if (container !== null) {
    docker(['rm', '-f', '-v', container]);
  }
}

switch (command) {
  case 'up':
    up(name);
    break;
  case 'down':
    down(name);
    break;
  case 'list':
    process.stdout.write(
      `${docker(['ps', '-a', '--filter', `label=${LABEL}`, '--format', '{{.Names}}\t{{.Status}}\t{{.Ports}}'])}\n`,
    );
    break;
  default:
    throw new Error(
      'use: up <name> [--archive <tar.gz>] [--bare] | down <name> | list',
    );
}
