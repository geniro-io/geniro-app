#!/usr/bin/env node
/**
 * Packs Geniro without a window for a Linux machine: the server build of
 * apps/ui, the renderer it serves, the daemon with its production
 * node_modules, and Node itself, so the machine needs nothing but git and ps.
 *
 *   node scripts/build-server.mjs [--arch arm64|x64] [--no-build]
 *
 * Output: release/server/geniro-server-<version>-linux-<arch>.tar.gz and its .sha256.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { addClient } from './client-package.mjs';

/** The Node the archive carries; the same major the app ships on. */
const NODE_VERSION = '24.16.0';
const ELF_MACHINE = { x64: 0x3e, arm64: 0xb7 };

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({
  options: {
    arch: { type: 'string', default: process.arch },
    'no-build': { type: 'boolean', default: false },
  },
});
const { arch } = values;
if (!(arch in ELF_MACHINE)) {
  throw new Error(`no server build for ${arch}: use arm64 or x64`);
}

const release = join(root, 'release', 'server');
const { version } = JSON.parse(
  readFileSync(join(root, 'apps', 'ui', 'package.json'), 'utf8'),
);
const name = `geniro-server-${version}-linux-${arch}`;
const staging = join(release, name);

function run(command, args) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  execFileSync(command, args, { stdio: 'inherit', cwd: root });
}

/** Packages only the Mac's own features load: search by meaning and dictation. */
const MAC_ONLY_PACKAGES = /^(?:onnxruntime-|transcribe-cpp|sqlite-vec|adm-zip$|global-agent$)/;

function pruneModules(modules) {
  for (const entry of readdirSync(modules)) {
    if (MAC_ONLY_PACKAGES.test(entry)) {
      rmSync(join(modules, entry), { recursive: true, force: true });
    }
  }
  for (const entry of readdirSync(modules, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    if (entry.isFile() && /\.(?:node|so|dylib|dll)$/.test(entry.name) && !isElfFor(path)) {
      rmSync(path);
    }
  }
}

function isElfFor(path) {
  const head = Buffer.alloc(20);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, head, 0, 20, 0);
  } finally {
    closeSync(fd);
  }
  return head.readUInt32BE(0) === 0x7f454c46 && head.readUInt16LE(18) === ELF_MACHINE[arch];
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/** Node's own Linux build, checked against the sums published beside it. */
async function addNode(target) {
  const file = `node-v${NODE_VERSION}-linux-${arch}.tar.gz`;
  const base = `https://nodejs.org/dist/v${NODE_VERSION}`;
  const cached = join(release, 'cache', file);
  const sums = (await download(`${base}/SHASUMS256.txt`)).toString('utf8');
  const expected = sums.split('\n').find((line) => line.endsWith(`  ${file}`))?.split(' ')[0];
  const archive = existsSync(cached) ? readFileSync(cached) : await download(`${base}/${file}`);
  if (createHash('sha256').update(archive).digest('hex') !== expected) {
    rmSync(cached, { force: true });
    throw new Error(`${file} does not match its published checksum`);
  }
  mkdirSync(dirname(cached), { recursive: true });
  writeFileSync(cached, archive);
  const top = file.replace('.tar.gz', '');
  mkdirSync(target, { recursive: true });
  run('tar', ['-xzf', cached, '-C', target, '--strip-components=1', `${top}/bin/node`, `${top}/LICENSE`]);
}

if (!values['no-build']) {
  run(join(root, 'node_modules', '.bin', 'turbo'), ['run', 'build']);
}
rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
try {
  run('pnpm', ['--filter', '@geniro/daemon', '--config.inject-workspace-packages=true',
    'deploy', '--prod', join(staging, 'daemon')]);
} finally {
  // The deploy marks the workspace as a production install; the next pnpm command would purge the dev one.
  run('pnpm', ['install']);
}
for (const entry of ['src', 'tsconfig.json', 'tsconfig.build.json', 'vitest.config.ts', 'eslint.config.mjs']) {
  rmSync(join(staging, 'daemon', entry), { recursive: true, force: true });
}
pruneModules(join(staging, 'daemon', 'node_modules'));
const sqlite = join(staging, 'daemon', 'node_modules', 'better-sqlite3', 'prebuilds', `linux-${arch}.node`);
if (!existsSync(sqlite)) {
  throw new Error(`better-sqlite3 has no Linux ${arch} build in ${relative(root, dirname(sqlite))}`);
}
for (const part of ['server', 'renderer']) {
  cpSync(join(root, 'apps', 'ui', 'out', part), join(staging, 'ui', 'out', part), { recursive: true });
}
addClient(join(staging, 'client'));
mkdirSync(join(staging, 'bin'));
cpSync(join(root, 'scripts', 'server', 'geniro'), join(staging, 'bin', 'geniro'));
for (const file of ['install.sh', 'update.sh', 'geniro.service', 'geniro-update.service', 'geniro-update.path', 'server.env.example']) {
  cpSync(join(root, 'scripts', 'server', file), join(staging, file));
}
cpSync(join(root, 'scripts', 'install.sh'), join(staging, 'install-release.sh'));
cpSync(join(root, 'LICENSE'), join(staging, 'LICENSE'));
for (const file of ['bin/geniro', 'install.sh', 'update.sh']) {
  chmodSync(join(staging, file), 0o755);
}
writeFileSync(join(staging, 'VERSION'), version);
writeFileSync(join(staging, 'ARCH'), arch);
await addNode(join(staging, 'node'));

const archive = join(release, `${name}.tar.gz`);
process.env.COPYFILE_DISABLE = '1';
run('tar', ['--no-xattrs', '-czf', archive, '-C', release, name]);
const sum = createHash('sha256').update(readFileSync(archive)).digest('hex');
writeFileSync(`${archive}.sha256`, `${sum}  ${name}.tar.gz\n`);
console.log(`\nPacked: ${archive}`);
