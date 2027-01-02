#!/usr/bin/env node
/**
 * Puts Geniro from this checkout on a Linux server of yours, over your own ssh,
 * and prints the line that adds it to Geniro on this Mac.
 *
 *   node scripts/server-install.mjs you@server [--archive <tar.gz>]
 *
 * `you@server` is whatever you type after `ssh`. A password is asked once.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ARCHS = { x86_64: 'x64', amd64: 'x64', aarch64: 'arm64', arm64: 'arm64' };

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { archive: { type: 'string' } },
});
const [server, ...more] = positionals;

function fail(why) {
  process.stderr.write(`${why}\n`);
  process.exit(1);
}

if (server === undefined || server.startsWith('-') || more.length > 0) {
  fail('use: node scripts/server-install.mjs you@server [--archive <tar.gz>]');
}
if (values.archive !== undefined && !existsSync(values.archive)) {
  fail(`There is no archive at ${values.archive}.`);
}

/** One connection for every step, so a password is typed once. */
const shared = mkdtempSync(join(tmpdir(), 'gn-'));
const SSH = ['-o', 'ControlMaster=auto', '-o', `ControlPath=${join(shared, 's')}`, '-o', 'ControlPersist=60'];

function build(machine) {
  const arch = ARCHS[machine];
  if (arch === undefined) {
    throw new Error(`Geniro is built for x86-64 and arm64; ${server} is ${machine}.`);
  }
  execFileSync(process.execPath, [join(root, 'scripts', 'build-server.mjs'), '--arch', arch], { stdio: 'inherit' });
  const { version } = JSON.parse(readFileSync(join(root, 'apps', 'ui', 'package.json'), 'utf8'));
  return join(root, 'release', 'server', `geniro-server-${version}-linux-${arch}.tar.gz`);
}

function install() {
  const [system, machine] = execFileSync('ssh', [...SSH, server, 'uname -sm'], {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit'],
  }).trim().split(' ');
  if (system !== 'Linux') {
    throw new Error(`Geniro without a window runs on Linux; ${server} is ${system}.`);
  }
  const archive = values.archive ?? build(machine);
  const folder = basename(archive, '.tar.gz');
  if (!/^[A-Za-z0-9._-]+$/.test(folder)) {
    throw new Error(`${archive} is not an archive of scripts/build-server.mjs.`);
  }
  process.stdout.write(`Copying ${folder} to ${server}\n`);
  execFileSync('ssh', [...SSH, server, `rm -rf ~/.geniro-install && mkdir -m 700 ~/.geniro-install && tar -xzf - -C ~/.geniro-install`], {
    stdio: [openSync(archive, 'r'), 'inherit', 'inherit'],
  });
  const { status } = spawnSync('ssh', [...SSH, ...(process.stdin.isTTY ? ['-t'] : []), server,
    `~/.geniro-install/${folder}/install.sh; ended=$?; rm -rf ~/.geniro-install; exit $ended`], { stdio: 'inherit' });
  return status ?? 1;
}

let status = 1;
try {
  status = install();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
} finally {
  spawnSync('ssh', [...SSH, '-O', 'exit', server], { stdio: 'ignore' });
  rmSync(shared, { recursive: true, force: true });
}
process.exit(status);
