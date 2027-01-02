#!/usr/bin/env node
/**
 * macOS packaging pipeline (M4): assemble two self-contained `pnpm deploy`
 * stagings (the Electron shell app + the daemon it spawns), prune their native
 * modules to what macOS arm64 loads, then run electron-builder over the staging.
 *
 * Why staging at all: the workspace uses hoisted node_modules at the REPO
 * root, so apps/ui has no local node_modules for electron-builder to collect,
 * and the daemon's runtime tree (NestJS + @packages/* + native addons) lives
 * outside the app dir entirely. `pnpm deploy --prod` materializes each package
 * with real (non-symlinked) production node_modules — exactly the npm-shaped
 * layout electron-builder and asar expect.
 *
 * NOT `--legacy`, which is what this used to pass. The legacy deploy refuses
 * the lockfile outright — it prints `A pnpm-lock.yaml file exists. The current
 * configuration prohibits to read or write a lockfile` and then RE-RESOLVES
 * every `^`/`~` range against the registry, so the release shipped dependency
 * versions no build, test or CI run had ever executed. That is not theoretical:
 * 1.60.0 went out with nestjs-zod floated 5.4.0 -> 5.5.0, whose stricter
 * duplicate-component check turned a latent OpenAPI mistake into a fatal
 * `[cleanupOpenApiDoc]` throw, and the daemon never finished booting — every
 * install of that build showed "Not connected to the local engine". The modern
 * deploy copies from the workspace's OWN installed tree instead (`resolved 0`
 * in its output), so what ships is exactly what `pnpm install` + `pnpm
 * full-check` ran against. It needs `inject-workspace-packages`, which is why
 * that config is passed per-invocation below rather than left to the workspace.
 *
 * Output: release/dist/Geniro-<version>-arm64.dmg (+ .zip for the updater).
 */
import { execFileSync, fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { betterSqliteUnderElectron } from './check-native.mjs';
import { addClient } from './client-package.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const release = join(root, 'release');
const appDir = join(release, 'app');
const daemonDir = join(release, 'daemon');
const cliDir = join(release, 'cli');
const icnsPath = join(root, 'apps', 'ui', 'build', 'icon.icns');
const iconPng = join(root, 'apps', 'ui', 'resources', 'icon.png');

// The `pnpm deploy --prod` stagings rewrite the workspace-state marker to a
// production/filtered install; pnpm's verify-deps-before-run would then try to
// "reconcile" the root node_modules by PURGING dev deps on the next `pnpm
// run/exec`. Every tool step therefore calls a node_modules/.bin binary
// directly (no pnpm wrapper), and the finally-block `pnpm install` restores
// the marker even when a step fails mid-pipeline.
const bin = (name) => join(root, 'node_modules', '.bin', name);

function run(cmd, args, opts = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });
}

function packagedApp() {
  const distDir = join(release, 'dist');
  const appDirName = readdirSync(distDir).find((entry) => entry.startsWith('mac'));
  if (appDirName === undefined) {
    throw new Error(`no mac* bundle directory under ${distDir}`);
  }
  return join(distDir, appDirName, 'Geniro.app');
}

const THIN_MACH_O_MAGICS = new Set([0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe]);
const FAT_MACH_O_MAGICS = new Set([0xcafebabe, 0xcafebabf]);

function isMachO(path) {
  const head = Buffer.alloc(8);
  const fd = openSync(path, 'r');
  try {
    if (readSync(fd, head, 0, 8, 0) < 8) {
      return false;
    }
  } finally {
    closeSync(fd);
  }
  const magic = head.readUInt32BE(0);
  // A Java class file shares the fat magic; its class-format version (>= 45)
  // sits where a fat binary counts its slices, and lipo crashes on it.
  return THIN_MACH_O_MAGICS.has(magic) || (FAT_MACH_O_MAGICS.has(magic) && head.readUInt32BE(4) < 20);
}

/**
 * Every Mach-O file under `dir` that carries no arm64 slice: macOS warns that an
 * app holding even one "will not open in macOS 28", though nothing loads it on
 * Apple Silicon.
 */
function machOWithoutArm64(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) {
      continue;
    }
    const path = join(entry.parentPath, entry.name);
    if (!isMachO(path)) {
      continue;
    }
    let archs;
    try {
      archs = execFileSync('/usr/bin/lipo', ['-archs', path], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim().split(/\s+/);
    } catch (error) {
      throw new Error(`lipo could not read ${path}: ${error.stderr || error.message}`);
    }
    if (!archs.some((arch) => arch.startsWith('arm64'))) {
      found.push({ path, archs });
    }
  }
  return found;
}

/**
 * The search model's runtime ships every platform's binaries, a second copy of
 * its library under its versioned name, and two packages only its installer
 * reads; the app runs on darwin-arm64 and loads `@rpath/libonnxruntime.1.dylib`.
 */
function pruneSearchRuntime(modules) {
  const onnx = join(modules, 'onnxruntime-node', 'bin', 'napi-v6');
  if (!existsSync(join(onnx, 'darwin', 'arm64', 'libonnxruntime.1.dylib'))) {
    throw new Error(`onnxruntime-node's darwin-arm64 library is missing from ${onnx}`);
  }
  for (const platform of ['linux', 'win32']) {
    rmSync(join(onnx, platform), { recursive: true, force: true });
  }
  rmSync(join(onnx, 'darwin', 'arm64', 'libonnxruntime.1.31.1.dylib'));
  for (const name of ['adm-zip', 'global-agent']) {
    rmSync(join(modules, name), { recursive: true, force: true });
  }
  for (const name of readdirSync(modules)) {
    if (name.startsWith('sqlite-vec-') && name !== 'sqlite-vec-darwin-arm64') {
      rmSync(join(modules, name), { recursive: true, force: true });
    }
  }
  if (!existsSync(join(modules, 'sqlite-vec-darwin-arm64', 'vec0.dylib'))) {
    throw new Error(`sqlite-vec's darwin-arm64 extension is missing from ${modules}`);
  }
}

const FOREIGN_NATIVE_EXTENSIONS = new Set(['.node', '.so', '.dll']);

function isElfOrPe(path) {
  const head = Buffer.alloc(4);
  const fd = openSync(path, 'r');
  try {
    if (readSync(fd, head, 0, 4, 0) < 4) {
      return false;
    }
  } finally {
    closeSync(fd);
  }
  return head.readUInt32BE(0) === 0x7f454c46 || head.readUInt16BE(0) === 0x4d5a;
}

/** Linux and Windows native addons the packages ship as prebuilds; nothing on macOS loads them. */
function foreignNativeBinaries(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && FOREIGN_NATIVE_EXTENSIONS.has(extname(entry.name)))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter(isElfOrPe);
}

function assertEveryMachOHasArm64(app) {
  const intelOnly = machOWithoutArm64(app);
  if (intelOnly.length > 0) {
    throw new Error(
      `${app} holds Mach-O files with no arm64 slice, which macOS flags as ` +
        `needing Rosetta:\n${intelOnly.map(({ path, archs }) => `  ${archs.join(' ')}  ${path}`).join('\n')}`,
    );
  }
  console.log('\nEvery Mach-O in the bundle carries an arm64 slice.');
}

/**
 * Fail the build unless the packaged bundle's designated requirement matches
 * the signing arm that was taken.
 *
 * macOS records every privacy grant against this expression and re-asks the
 * moment a build stops satisfying the one the grant was recorded under, so a
 * requirement naming a certificate is what carries permissions across a
 * reinstall — and a requirement that is a bare `cdhash` cannot, by
 * construction, since it is the hash of that build's own bytes.
 *
 * Checked rather than trusted because the failure is silent both ways: an
 * identity electron-builder cannot find degrades to an unsigned artifact that
 * packages and installs perfectly, and the ad-hoc arm would just as quietly
 * stop being ad-hoc if a stray CSC_* variable were exported in the shell.
 */
function assertDesignatedRequirement(signIdentity) {
  const app = packagedApp();
  // codesign prints `Executable=…` on stderr and the requirement on stdout;
  // both are wanted in the message when this fails, so both are captured.
  const out = execFileSync('/usr/bin/codesign', ['-d', '-r-', app], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const requirement = out
    .split('\n')
    .map((line) => line.replace(/^#\s*/, '').trim())
    .find((line) => line.startsWith('designated =>'));
  if (requirement === undefined) {
    throw new Error(`${app} carries no designated requirement:\n${out}`);
  }
  console.log(`\nDesignated requirement: ${requirement}`);

  const namesCertificate = requirement.includes('certificate');
  if (signIdentity === '' && namesCertificate) {
    throw new Error(
      'an ad-hoc build was asked for but the bundle is signed with a ' +
        `certificate:\n  ${requirement}`,
    );
  }
  if (signIdentity !== '' && !namesCertificate) {
    throw new Error(
      `signing with "${signIdentity}" was asked for, but the bundle's ` +
        `requirement names no certificate:\n  ${requirement}\n\n` +
        'Every installed copy would re-ask for all of its permissions. Check ' +
        '`security find-identity -v -p codesigning` on this machine.',
    );
  }
  if (signIdentity === '') {
    console.log(
      'AD-HOC BUILD: this requirement is the hash of these exact bytes, so\n' +
        'installing it re-asks for every permission the user has granted.\n' +
        'Set GENIRO_SIGN_IDENTITY for a release (scripts/make-signing-identity.mjs).',
    );
  }
}

/** Opens a database the way the packaged daemon does: its own better-sqlite3, under the app's own binary as Node. */
function assertDaemonSqliteLoads(app) {
  const result = betterSqliteUnderElectron({
    moduleDir: join(app, 'Contents', 'Resources', 'daemon'),
    electron: join(app, 'Contents', 'MacOS', 'Geniro'),
  });
  if (!result.ok) {
    throw new Error(`the packaged daemon cannot load better-sqlite3: ${result.reason}`);
  }
  console.log(
    `\nThe packaged daemon loads better-sqlite3 under Electron ${result.electron} ` +
      `(SQLite ${result.sqlite}) from ${relative(app, result.binary)}.`,
  );
}

/** Starts the packaged speech worker as the daemon does and asks for a model that is not there: only a worker whose native library loaded can say the file is missing. JSON messages, not the daemon's 'advanced' ones: this Node cannot read what Electron's writes. */
async function assertSpeechWorkerLoads(app) {
  const modelDir = mkdtempSync(join(tmpdir(), 'not-a-model-'));
  writeFileSync(join(modelDir, 'vad.gguf'), 'not a model');
  writeFileSync(join(modelDir, 'words.gguf'), 'not a model');
  const worker = fork(
    join(app, 'Contents', 'Resources', 'daemon', 'dist', 'v1', 'speech', 'worker', 'speech-worker.js'),
    [],
    {
      execPath: join(app, 'Contents', 'MacOS', 'Geniro'),
      execArgv: [],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    },
  );
  const answer = await new Promise((resolve) => {
    const limit = setTimeout(() => resolve('no answer within 60 s'), 60_000);
    worker.once('message', ({ error }) => {
      clearTimeout(limit);
      resolve(String(error));
    });
    worker.once('exit', (code) => {
      clearTimeout(limit);
      resolve(`the worker exited with code ${code}`);
    });
    worker.send({ id: 1, op: 'load', modelDir });
  });
  worker.kill();
  rmSync(modelDir, { recursive: true, force: true });
  if (!answer.includes('gguf load error')) {
    throw new Error(`the packaged speech worker cannot load its library: ${answer}`);
  }
  console.log('\nThe packaged speech worker loads its library.');
}

function assertCommandRuns(app) {
  const said = execFileSync(join(app, 'Contents', 'Resources', 'cli', 'bin', 'geniro'), ['--help'], {
    encoding: 'utf8',
  });
  if (!said.includes('geniro login')) {
    throw new Error(`the packaged geniro command does not run: ${said}`);
  }
  console.log('\nThe packaged geniro command runs.');
}

/** macOS gives the microphone to no app that lacks either of these, and asks nobody. */
function assertMicrophoneDeclared(app) {
  const entitlements = execFileSync('/usr/bin/codesign', ['-d', '--entitlements', '-', '--xml', app], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (!entitlements.includes('com.apple.security.device.audio-input')) {
    throw new Error(`${app} is signed without the microphone entitlement`);
  }
  execFileSync('/usr/bin/plutil', ['-extract', 'NSMicrophoneUsageDescription', 'raw', join(app, 'Contents', 'Info.plist')], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

try {
  // 1. Fresh build of every workspace target (swc dists + electron-vite out).
  run(bin('turbo'), ['run', 'build']);

  // 2. Generate build/icon.icns from the mascot PNG (macOS-native tooling).
  if (!existsSync(icnsPath)) {
    const iconset = join(tmpdir(), `geniro-icon-${process.pid}.iconset`);
    mkdirSync(iconset, { recursive: true });
    for (const size of [16, 32, 128, 256, 512]) {
      run('sips', ['-z', String(size), String(size), iconPng, '--out',
        join(iconset, `icon_${size}x${size}.png`)]);
      run('sips', ['-z', String(size * 2), String(size * 2), iconPng, '--out',
        join(iconset, `icon_${size}x${size}@2x.png`)]);
    }
    mkdirSync(dirname(icnsPath), { recursive: true });
    run('iconutil', ['-c', 'icns', '-o', icnsPath, iconset]);
    rmSync(iconset, { recursive: true, force: true });
  }

  // 3. Stage the shell app and the daemon as self-contained trees.
  rmSync(release, { recursive: true, force: true });
  const deploy = (pkg, dir) =>
    run('pnpm', ['--filter', pkg, '--config.inject-workspace-packages=true',
      'deploy', '--prod', dir]);
  deploy('@geniro/ui', appDir);
  deploy('@geniro/daemon', daemonDir);
  addClient(cliDir);
  mkdirSync(join(cliDir, 'bin'));
  cpSync(join(root, 'scripts', 'mac', 'geniro'), join(cliDir, 'bin', 'geniro'));
  chmodSync(join(cliDir, 'bin', 'geniro'), 0o755);

  // 4. Prune what the artifact must not carry: sources/config scaffolding, and
  // the app's @geniro/daemon workspace-dep copy (the real daemon ships under
  // Resources/daemon from its own staging).
  for (const p of ['src', 'electron.vite.config.ts', 'eslint.config.mjs',
    'tsconfig.json', 'tsconfig.node.json', 'tsconfig.web.json',
    'node_modules/@geniro']) {
    rmSync(join(appDir, p), { recursive: true, force: true });
  }
  for (const p of ['src', 'tsconfig.json', 'tsconfig.build.json',
    'vitest.config.ts', 'eslint.config.mjs']) {
    rmSync(join(daemonDir, p), { recursive: true, force: true });
  }

  // 5. The daemon's better-sqlite3 and the shell app's node-pty (the terminal
  // panel) both load their N-API prebuilds under Electron as deployed, so
  // nothing is rebuilt; the packaged daemon's load is checked after packaging.
  // node-pty only needs its spawn-helper exec bit back (pnpm drops it on
  // extraction) — set HERE, since the signed bundle is read-only at runtime.
  const prebuilds = join(appDir, 'node_modules', 'node-pty', 'prebuilds');
  if (!existsSync(prebuilds)) {
    throw new Error(`node-pty prebuilds are missing from the app staging: ${prebuilds}`);
  }
  for (const platformDir of readdirSync(prebuilds)) {
    const helper = join(prebuilds, platformDir, 'spawn-helper');
    if (existsSync(helper)) {
      chmodSync(helper, 0o755);
    }
  }
  // node-pty loads its N-API prebuild; a from-source build tree (a gyp fallback)
  // is dead weight and its Mach-O object files break
  // codesign --deep. Same for gyp intermediates anywhere in either staging.
  rmSync(join(appDir, 'node_modules', 'node-pty', 'build'), {
    recursive: true,
    force: true,
  });
  pruneSearchRuntime(join(daemonDir, 'node_modules'));
  for (const modules of [
    join(daemonDir, 'node_modules'),
    join(appDir, 'node_modules'),
  ]) {
    run('find', [modules, '-type', 'd', '-name', 'obj.target',
      '-prune', '-exec', 'rm', '-rf', '{}', '+']);
    run('find', [modules, '-type', 'd', '-name', '.deps',
      '-prune', '-exec', 'rm', '-rf', '{}', '+']);
    run('find', [modules, '(', '-name', '*.o', '-o', '-name', '*.a', ')',
      '-type', 'f', '-delete']);
    // The packages ship prebuilds for every platform, darwin-x64 among them.
    for (const { path, archs } of machOWithoutArm64(modules)) {
      console.log(`removing ${archs.join(' ')}-only ${path}`);
      rmSync(path);
    }
    for (const path of foreignNativeBinaries(modules)) {
      console.log(`removing non-macOS ${path}`);
      rmSync(path);
    }
  }

  // 6. Package. electronVersion is injected because the --prod staging carries
  // no electron devDep; electronDist is injected only when a local dist exists
  // (below) to skip a re-download, else electron-builder fetches it by version.
  const electronVersion = JSON.parse(
    readFileSync(join(root, 'node_modules', 'electron', 'package.json'), 'utf8'),
  ).version;
  // Entitlements are passed absolute: electron-builder hands the yml's
  // relative path verbatim to some nested codesign invocations, whose cwd is
  // not the project dir ("cannot read entitlement data").
  const entitlements = join(root, 'apps', 'ui', 'build', 'entitlements.mac.plist');
  // Reuse the locally-downloaded Electron dist when it exists (skips a
  // re-download); on a fresh CI runner where electron's postinstall left no
  // dist/ (a pnpm store-cache side-effect — the binary download isn't kept in
  // the content-addressable store, so a cache hit skips it), omit the override
  // so electron-builder fetches Electron itself by version. Passing a
  // non-existent electronDist aborts the build ("electronDist does not exist").
  const electronDist = join(root, 'node_modules', 'electron', 'dist');
  const electronDistArgs = existsSync(electronDist)
    ? [`-c.electronDist=${electronDist}`]
    : [];
  // WHICH IDENTITY SIGNS THIS BUILD — the one branch, injected here rather
  // than pinned in electron-builder.yml, because a value in the config file
  // shadows the signal inside electron-builder's own resolution and decouples
  // the branch from what actually ships (.claude/rules/packaging-config.md).
  //
  // GENIRO_SIGN_IDENTITY names the certificate `scripts/make-signing-identity.mjs`
  // put in the keychain. It is what keeps the app's DESIGNATED REQUIREMENT —
  // macOS's answer to "which code is this app", and what every privacy grant is
  // recorded against — the same from one release to the next. Without it the
  // build is ad-hoc, whose requirement is the hash of its own bytes, so no two
  // builds are the same app and every install re-asks for every permission.
  //
  // `forceCodeSigning` rides along on that arm and is the whole point of the
  // pairing: asked for an identity it cannot find, electron-builder otherwise
  // WARNS and ships an unsigned artifact, which is the one failure that looks
  // like a success and silently resets every user's permissions again.
  const signIdentity = (process.env.GENIRO_SIGN_IDENTITY ?? '').trim();
  const signingArgs =
    signIdentity === ''
      ? ['-c.mac.identity=-']
      : [`-c.mac.identity=${signIdentity}`, '-c.forceCodeSigning=true'];
  // Notarization stays off on BOTH arms and so is left in the yml: a
  // self-signed certificate is not an Apple Developer ID, so there is nothing
  // to submit. Geniro is still distributed via Homebrew + the install script,
  // which strip quarantine, and still never silently self-updates — it polls
  // GitHub Releases and points at `brew upgrade` (apps/ui/src/main/updater.ts),
  // so there is no publish feed / app-update.yml either.
  run(bin('electron-builder'), ['--mac',
    '--config', join(root, 'apps', 'ui', 'electron-builder.yml'),
    '--projectDir', appDir,
    '--publish', 'never',
    `-c.electronVersion=${electronVersion}`,
    ...electronDistArgs,
    `-c.mac.entitlements=${entitlements}`,
    `-c.mac.entitlementsInherit=${entitlements}`,
    ...signingArgs,
  ]);

  // Read back what the bundle actually claims to be. The requirement is the
  // only observable that decides whether users keep their permissions across
  // this release, and it is produced several layers down (electron-builder →
  // @electron/osx-sign → codesign), so it is asserted rather than assumed.
  assertDesignatedRequirement(signIdentity);
  assertEveryMachOHasArm64(packagedApp());
  assertDaemonSqliteLoads(packagedApp());
  await assertSpeechWorkerLoads(packagedApp());
  assertMicrophoneDeclared(packagedApp());
  assertCommandRuns(packagedApp());

  // 7. Checksums. The app is ad-hoc signed (no notarization ticket), so
  // Gatekeeper provides zero integrity between the GitHub release and an
  // executing app — SHA256SUMS.txt, published as a release asset, is the one
  // integrity check install.sh can verify before it strips quarantine.
  const distDir = join(release, 'dist');
  const sums = readdirSync(distDir)
    .filter((f) => f.endsWith('.dmg') || f.endsWith('.zip'))
    .sort()
    .map(
      (f) =>
        `${createHash('sha256').update(readFileSync(join(distDir, f))).digest('hex')}  ${f}\n`,
    )
    .join('');
  writeFileSync(join(distDir, 'SHA256SUMS.txt'), sums);

  console.log(`\nPackaged: ${join(release, 'dist')}`);
} finally {
  // Restore the dev workspace-state marker the --prod deploys overwrote —
  // also on failure, or the NEXT pnpm command purges the dev node_modules.
  run('pnpm', ['install']);
}
