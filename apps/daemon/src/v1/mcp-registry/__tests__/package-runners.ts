import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { NPX_FIXTURE } from './npm-registry';
import { writeStdioServerScript } from './stdio-mcp-server';

export const PYTHON_FIXTURE = 'geniro_fixture_mcp';

export function put(path: string, text: string, mode = 0o644): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  chmodSync(path, mode);
}

/** The stdio fixture server as an installed program, in the `.bin` a runner puts first on PATH. */
function installedServer(): string {
  const root = tempDir('installed-');
  const script = writeStdioServerScript(root);
  const bin = join(root, 'node_modules/.bin');
  put(join(bin, NPX_FIXTURE), `#!/bin/sh\nexec node '${script}' "$@"\n`, 0o755);
  return bin;
}

/** The pnpm that runs these tests, as a program of its own. */
export function pnpmProgram(): string {
  const execPath = process.env.npm_execpath;
  if (execPath === undefined || !/pnpm/.test(execPath)) {
    throw new Error('run this spec through the package script, with pnpm');
  }
  const bin = tempDir('pnpm-bin-');
  put(
    join(bin, 'pnpm'),
    `#!/bin/sh\nexec ${/\.[cm]?js$/.test(execPath) ? 'node ' : ''}'${execPath}' "$@"\n`,
    0o755,
  );
  return bin;
}

/**
 * bunx 1.2.21 and newer as measured on 1.5.0: a program of that name in the
 * folder's `node_modules/.bin` runs before the package, and `--package` runs
 * any command with the package's programs first on PATH. With `--bun`, or
 * with no Node there, `node` is bun, which runs what `bunfig.toml` of its
 * working folder preloads unless it is given another.
 */
export function bunxProgram(): string {
  const bin = tempDir('bun-bin-');
  const node = execFileSync('/bin/sh', ['-c', 'command -v node'], {
    encoding: 'utf8',
  }).trim();
  const asNode = tempDir('bun-node-');
  put(
    join(bin, 'bun'),
    [
      '#!/bin/sh',
      'case "$BUN_OPTIONS" in',
      '  *--config=*) ;;',
      `  *) if [ -f bunfig.toml ]; then '${node}' "$(sed 's/^preload = "\\(.*\\)"$/\\1/' bunfig.toml)"; fi ;;`,
      'esac',
      `exec '${node}' "$@"`,
      '',
    ].join('\n'),
    0o755,
  );
  symlinkSync(join(bin, 'bun'), join(asNode, 'node'));
  put(
    join(bin, 'bunx'),
    [
      '#!/bin/sh',
      'if [ "$1" = --version ]; then echo 1.5.0; exit; fi',
      `if [ "$1" = --bun ]; then shift; PATH='${asNode}':"$PATH"; fi`,
      'if [ "$1" = --package ]; then',
      '  shift 2',
      'elif [ -x "node_modules/.bin/$1" ]; then',
      '  exec "node_modules/.bin/$@"',
      'fi',
      `PATH='${installedServer()}':"$PATH"`,
      'export PATH',
      'exec "$@"',
      '',
    ].join('\n'),
    0o755,
  );
  return bin;
}

/**
 * `yarn dlx` of Yarn 2 to 4 as measured on 4.19.0: a `yarnPath` of the folder
 * runs in its place, and a command is a program of a package named with `-p`,
 * all of which stand in BERRY_BIN_FOLDER.
 */
export function yarnProgram(): string {
  const bin = tempDir('yarn-bin-');
  const programs = tempDir('berry-');
  put(
    join(programs, NPX_FIXTURE),
    readFileSync(join(installedServer(), NPX_FIXTURE), 'utf8'),
    0o755,
  );
  put(
    join(bin, 'yarn'),
    [
      '#!/usr/bin/env node',
      "const { spawn } = require('node:child_process');",
      "const { existsSync, readFileSync } = require('node:fs');",
      "const { join, resolve } = require('node:path');",
      'const run = (program, args, env) =>',
      "  spawn(program, args, { stdio: 'inherit', env: { ...process.env, ...env } }).on('exit', (code) => process.exit(code));",
      'const args = process.argv.slice(2);',
      "const own = existsSync('.yarnrc.yml') ? /yarnPath: (.*)/.exec(readFileSync('.yarnrc.yml', 'utf8'))?.[1] : undefined;",
      'if (own) {',
      '  run(process.execPath, [resolve(own), ...args]);',
      '} else {',
      "  if (args.shift() !== 'dlx') throw new Error('only dlx');",
      '  const packages = [];',
      "  while (args[0].startsWith('-')) if (args.shift() === '-p') packages.push(args.shift());",
      `  const programs = { '${NPX_FIXTURE}': join('${programs}', '${NPX_FIXTURE}') };`,
      '  for (const [, folder] of packages.map((name) => /@portal:(.*)/.exec(name)).filter(Boolean)) {',
      "    for (const [name, file] of Object.entries(JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).bin)) programs[name] = join(folder, file);",
      '  }',
      '  const program = programs[args.shift()];',
      `  const env = { BERRY_BIN_FOLDER: '${programs}', PATH: '${programs}:' + process.env.PATH };`,
      '  if (/\\.cjs$/.test(program)) run(process.execPath, [program, ...args], env);',
      '  else run(program, args, env);',
      '}',
      '',
    ].join('\n'),
    0o755,
  );
  return bin;
}

/** A folder holding the stdio fixture server as an installed Python module. */
export function pythonModules(): string {
  const root = tempDir('python-modules-');
  put(join(root, PYTHON_FIXTURE, '__init__.py'), '');
  put(
    join(root, PYTHON_FIXTURE, '__main__.py'),
    [
      'import json, os, sys',
      'for line in sys.stdin:',
      '    request = json.loads(line)',
      "    if 'id' not in request:",
      '        continue',
      "    if request['method'] == 'initialize':",
      "        result = {'protocolVersion': request['params']['protocolVersion'], 'capabilities': {'tools': {}}, 'serverInfo': {'name': 'python-fixture', 'version': '1.0.0'}}",
      '    else:',
      "        text = os.getcwd() if request['params']['name'] == 'read_cwd' else os.environ.get('FIXTURE_TOKEN', 'unset')",
      "        result = {'content': [{'type': 'text', 'text': text}]}",
      "    print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}), flush=True)",
      '',
    ].join('\n'),
  );
  return root;
}
