import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { atomicWriteSync } from '../../../utils/atomic-file';
import type { McpServerCommand } from '../services/mcp-server-processes.service';
import {
  type Quote,
  type RunnerCall,
  runnerCall,
  type RunnerEntries,
  shellWord,
  type Word,
  YARN_ENTRY,
} from './package-runners';
import { shellCommands } from './shell-commands';

const FOLDER_ENV = 'GENIRO_MCP_FOLDER';
const NPM_SHELL_ENV = 'npm_config_script_shell';
const NPM_SHELL_FILE = 'server-shell.sh';
const RUN_FILE = 'server-run.sh';
const ENTRY_FILE = 'server-entry.sh';
const YARN_ENTRY_DIR = 'yarn-entry';
const BUN_CONFIG_FILE = 'bunfig.toml';
const BUN_PRELOAD_FILE = 'server-bun.js';
const BUN_OPTIONS_ENV = 'GENIRO_BUN_OPTIONS';

/**
 * `bun_settings <program>`: a server bun runs reads `bunfig.toml` and `.env`
 * in its working folder, so it is given Geniro's own. Only such a server:
 * the bun another one starts for the project keeps the project's.
 */
const BUN_SETTINGS = [
  'bun_settings() {',
  '  own=$(cd "${0%/*}" && pwd) program=$(command -v "$1")',
  '  case "$program:$(readlink "$(command -v node)")" in',
  '    */bun:* | *:*/bun) ;;',
  '    *)',
  "      LC_ALL=C sed -n -e '1p' -e '/^ *exec bun /p' \"$program\" 2>/dev/null |",
  "        LC_ALL=C grep -qE '^(#!.*[/ ]|  *exec )bun( |$)' || return 0 ;;",
  '  esac',
  `  if [ -n "$BUN_OPTIONS" ]; then export ${BUN_OPTIONS_ENV}="$BUN_OPTIONS"; fi`,
  `  export BUN_OPTIONS="\\"--config=$own/${BUN_CONFIG_FILE}\\" \\"--preload=$own/${BUN_PRELOAD_FILE}\\"\${BUN_OPTIONS:+ $BUN_OPTIONS}"`,
  '}',
];

/** Only the npm started in this file's folder is the server's: an `npx` of a package's install script stays where it was called. */
const NPM_SHELL_TEXT = [
  '#!/bin/sh',
  `folder=$${FOLDER_ENV}`,
  `unset ${FOLDER_ENV} ${NPM_SHELL_ENV}`,
  ...BUN_SETTINGS,
  'if [ "$npm_lifecycle_event" = npx ] && [ . -ef "${0%/*}" ]; then',
  '  bun_settings "$(echo "${2%% *}" | tr -d "\'\\"")"',
  '  cd "$folder" || exit 1',
  '  INIT_CWD=$folder',
  '  export INIT_CWD',
  'fi',
  'exec /bin/sh "$@"',
  '',
].join('\n');

/**
 * Starts the program of the package named first, or, after `-`, the command
 * itself, in the server's folder. `--installed` only answers whether the
 * package was installed within a day, as long as bunx keeps one itself.
 */
const ENTRY_TEXT = [
  '#!/bin/sh',
  'if [ "$1" = --installed ]; then',
  '  [ -n "$(find "${PATH%%:*}" -prune -mtime -1 2>/dev/null)" ]',
  '  exit',
  'fi',
  'spec=$1',
  'shift',
  'if [ "$spec" != - ]; then',
  '  bins=${PATH%%:*}',
  '  name=${spec##*/}',
  '  name=${name%%@*}',
  '  if [ ! -x "$bins/$name" ]; then',
  '    found=$(ls "$bins")',
  '    case "$npm_execpath" in',
  '      */bun)',
  '        package=${spec%@*}',
  `        first=$(tr -d '\\n' < "$bins/../\${package:-$spec}/package.json" | sed -n 's/.*"bin"[[:space:]]*:[[:space:]]*{[[:space:]]*"\\([^"]*\\)".*/\\1/p')`,
  '        found=${first:-$found} ;;',
  '    esac',
  '    case "$found" in',
  "      '' | *'",
  "'*)",
  `        printf 'geniro: %s has no program of its own name; name one of: %s\\n' "$spec" "$(echo $found)" >&2`,
  '        exit 1 ;;',
  '    esac',
  '    name=$found',
  '  fi',
  '  set -- "$name" "$@"',
  'fi',
  ...BUN_SETTINGS,
  'bun_settings "$1"',
  `if [ -n "$${FOLDER_ENV}" ]; then cd "$${FOLDER_ENV}" || exit 1; fi`,
  `unset ${FOLDER_ENV}`,
  'exec "$@"',
  '',
].join('\n');

/** The same for Yarn, whose `dlx` starts only a program of a package it installed. Yarn 2 finds no `node:` module. */
const YARN_ENTRY_TEXT = [
  "const { spawn } = require('child_process');",
  "const { readdirSync } = require('fs');",
  '',
  `const YARN_OWN = ['${YARN_ENTRY}', 'node', 'node-gyp', 'run', 'yarn', 'yarnpkg'];`,
  'const [spec, ...args] = process.argv.slice(2);',
  'const fail = (text) => {',
  '  console.error(`geniro: ${text}`);',
  '  process.exit(1);',
  '};',
  'const found = readdirSync(process.env.BERRY_BIN_FOLDER).filter(',
  '  (name) => !YARN_OWN.includes(name),',
  ');',
  "if (found.length === 0) fail('yarn dlx needs Yarn 3 or newer here');",
  "if (spec !== '-') {",
  "  const named = spec.split('/').at(-1).split('@')[0];",
  '  if (!found.includes(named) && found.length !== 1) {',
  "    fail(`${spec} has no program of its own name; name one of: ${found.join(' ')}`);",
  '  }',
  '  args.unshift(found.includes(named) ? named : found[0]);',
  '}',
  `const { ${FOLDER_ENV}: cwd = process.cwd(), ...env } = process.env;`,
  "const child = spawn(args[0], args.slice(1), { cwd, env, stdio: 'inherit' });",
  "child.on('error', (error) => {",
  '  console.error(String(error));',
  '  process.exit(127);',
  '});',
  "child.on('exit', (code) => process.exit(code ?? 1));",
  '',
].join('\n');

/** Runs in the server first and takes Geniro's options away again, so a bun the server starts reads the project's settings. */
const BUN_PRELOAD_TEXT = [
  `const { ${BUN_OPTIONS_ENV}: own } = process.env;`,
  `delete process.env.${BUN_OPTIONS_ENV};`,
  'if (own === undefined) delete process.env.BUN_OPTIONS;',
  'else process.env.BUN_OPTIONS = own;',
  '',
].join('\n');

/** The first bun whose `bunx` takes `--package`, as major * 1000000 + minor * 1000 + patch. */
const BUN_WITH_PACKAGE = 1_002_021;
/** Before this bun, `bunx --package` starts a command it finds at once without installing the package, so one it cannot find is asked for first. */
const BUN_INSTALLS_FIRST = 1_004_004;

/**
 * `server-run.sh <kind> <chat folder> <n> <n words as written> <m> <m words of Geniro's> …the rest`:
 * Geniro's words in Geniro's folder when the command stands in the chat's
 * folder, inside it or above it, else the words as written, where they are.
 */
const RUN_TEXT = [
  '#!/bin/sh',
  'install_package() {',
  `  entry="\${0%/*}/${ENTRY_FILE}" left=$#`,
  '  while [ "$left" -gt 0 ]; do',
  '    word=$1',
  '    shift',
  '    left=$((left - 1))',
  '    [ "$word" != "$entry" ] || break',
  '    set -- "$@" "$word"',
  '  done',
  '  shift "$left"',
  '  "$@" "$entry" --installed </dev/null >/dev/null 2>&1 ||',
  '    "$@" geniro-mcp-install </dev/null >/dev/null 2>&1',
  '}',
  'kind=$1 chat=$(cd "$2" && pwd -P)/ here=$(pwd -P)/ written=$3',
  'shift 3',
  'own=no',
  'case "$here" in "$chat"*) own=yes ;; esac',
  'case "$chat" in "$here"*) own=yes ;; esac',
  'if [ "$kind$own" = bunyes ]; then',
  '  version=$(cd "${0%/*}" && "$1" --version 2>/dev/null)',
  `  number=$(echo "$version" | awk -F'[.-]' '{ print $1 * 1000000 + $2 * 1000 + $3 }')`,
  `  if [ "$number" -lt ${BUN_WITH_PACKAGE} ]; then`,
  '    [ -z "$version" ] || echo "geniro: bun $version takes the package from the folder it is started in; update bun to 1.2.21 or newer" >&2',
  '    own=no',
  '  fi',
  'fi',
  'if [ "$own" = yes ]; then',
  '  shift "$((written + 1))"',
  '  if [ "$kind" != python ]; then',
  `    export ${FOLDER_ENV}="$PWD"`,
  '    cd "${0%/*}" || exit 1',
  `    if [ "$kind" = npm ]; then export ${NPM_SHELL_ENV}="$PWD/${NPM_SHELL_FILE}"; fi`,
  `    if [ "$kind" = bun ] && [ "$number" -lt ${BUN_INSTALLS_FIRST} ]; then (install_package "$@"); fi`,
  '  fi',
  '  exec "$@"',
  'fi',
  'eval "replaced=\\${$((written + 1))}"',
  'at=0 total=$#',
  'while [ "$at" -lt "$total" ]; do',
  '  word=$1',
  '  shift',
  '  at=$((at + 1))',
  '  if [ "$at" -le "$written" ] || [ "$at" -gt "$((written + 1 + replaced))" ]; then',
  '    set -- "$@" "$word"',
  '  fi',
  'done',
  'exec "$@"',
  '',
].join('\n');

const FILES: Readonly<Record<string, string>> = {
  'package.json': `${JSON.stringify({ name: 'geniro-mcp-servers', private: true })}\n`,
  [BUN_CONFIG_FILE]: 'env = false\n',
  [BUN_PRELOAD_FILE]: BUN_PRELOAD_TEXT,
  [NPM_SHELL_FILE]: NPM_SHELL_TEXT,
  [ENTRY_FILE]: ENTRY_TEXT,
  [RUN_FILE]: RUN_TEXT,
  [join(YARN_ENTRY_DIR, 'package.json')]:
    `${JSON.stringify({ name: YARN_ENTRY, version: '1.0.0', bin: { [YARN_ENTRY]: 'entry.cjs' } })}\n`,
  [join(YARN_ENTRY_DIR, 'entry.cjs')]: YARN_ENTRY_TEXT,
};

const SHELLS = new Set(['bash', 'dash', 'fish', 'ksh', 'sh', 'zsh']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
/** Programs that start the command after their own flags, and which of those flags take the next word: `command -v npx` starts nothing. */
const LEADING_PROGRAMS: ReadonlyMap<string, readonly string[]> = new Map([
  ['command', ['-v', '-V']],
  ['env', ['-u', '-P', '-C', '--unset', '--chdir']],
  ['exec', ['-a']],
  ['nice', ['-n']],
  ['nohup', []],
  ['time', []],
]);
/** Has a version manager that loads on first use put its programs on PATH, before a program of Geniro's looks for them. */
const LOAD_NODE = 'node --version >/dev/null 2>&1; ';

/** Words that take the place of `count` others from `at` on. */
interface Edit {
  at: number;
  count: number;
  words: string[];
}

const asIs: Quote = (value) => value;

/**
 * The same server, with a package runner in its command finding the package
 * and its own settings in `dir` rather than in the chat's folder, where the
 * server still works.
 */
export function inOwnFolder(
  command: McpServerCommand,
  dir: string,
): McpServerCommand {
  const words = [command.command, ...command.args].map(asWord);
  const entries: RunnerEntries = {
    script: join(dir, ENTRY_FILE),
    yarnPackage: join(dir, YARN_ENTRY_DIR),
  };
  const call = runnerCall(words, entries, asIs);
  if (call?.kind === 'bun' && !onPath(command)) {
    return command;
  }
  if (call === null || call.kind === 'bun') {
    const edit = editOf(words, { dir, entries, chat: command.folder }, asIs);
    if (edit === null) {
      return command;
    }
    writeFiles(dir);
    const [program, ...args] = edited(words, edit);
    return {
      ...command,
      command: program!,
      args,
      ...(call === null ? {} : { shownAs: command.command }),
    };
  }
  const [program, ...args] = edited(words, {
    at: 0,
    count: call.replaces,
    words: call.head,
  });
  if (call.kind === 'python') {
    return { ...command, command: program!, args };
  }
  writeFiles(dir);
  return {
    ...command,
    command: program!,
    args,
    env: {
      ...command.env,
      ...(call.kind === 'npm'
        ? { [NPM_SHELL_ENV]: join(dir, NPM_SHELL_FILE) }
        : {}),
      [FOLDER_ENV]: command.folder,
    },
    folder: dir,
  };
}

interface Launch {
  dir: string;
  entries: RunnerEntries;
  chat: string;
}

/** What to change in a command line so that the runner it leads to is started by {@link RUN_TEXT}, or null. */
function editOf(
  words: readonly Word[],
  launch: Launch,
  quote: Quote,
): Edit | null {
  const at = programAt(words);
  const name = basename(words[at]?.text ?? '');
  if (SHELLS.has(name)) {
    return shellEdit(words, at, launch, quote);
  }
  const call = runnerCall(words.slice(at), launch.entries, quote);
  return call === null
    ? null
    : {
        at,
        count: call.replaces,
        words: [
          quote(join(launch.dir, RUN_FILE)),
          ...runArguments(call, words.slice(at), launch, quote),
        ],
      };
}

function runArguments(
  call: RunnerCall,
  words: readonly Word[],
  launch: Launch,
  quote: Quote,
): string[] {
  const written = words.slice(0, call.replaces).map((word) => word.raw);
  return [
    call.kind,
    quote(launch.chat),
    String(written.length),
    ...written,
    String(call.head.length),
    ...call.head,
  ];
}

/** Where the program itself stands, past assignments and programs that only start it. */
function programAt(words: readonly Word[]): number {
  let at = 0;
  let leader: readonly string[] | undefined;
  while (at < words.length) {
    const { text } = words[at]!;
    const next = LEADING_PROGRAMS.get(basename(text));
    const isFlag = leader !== undefined && text.startsWith('-');
    if (next === undefined && !isFlag && !ASSIGNMENT.test(text)) {
      break;
    }
    at += leader?.includes(text) === true ? 2 : 1;
    leader = next ?? leader;
  }
  return at;
}

function shellEdit(
  words: readonly Word[],
  shellAt: number,
  launch: Launch,
  quote: Quote,
): Edit | null {
  let at = shellAt + 1;
  let runsText = false;
  let interactive = false;
  while (/^[-+]/.test(words[at]?.text ?? '')) {
    const flag = words[at]!.text;
    const letters = flag.startsWith('--') ? '' : flag;
    runsText ||= letters.startsWith('-') && letters.includes('c');
    interactive ||= letters.includes('i') || flag === '--interactive';
    at += /[oO]$/.test(letters) ? 2 : 1;
  }
  const word = words[at];
  if (!runsText || word === undefined || word.expands) {
    return null;
  }
  const text = protectedText(word.text, launch);
  return text === word.text
    ? null
    : {
        at,
        count: 1,
        words: [quote(`${interactive ? LOAD_NODE : ''}${text}`)],
      };
}

function protectedText(text: string, launch: Launch): string {
  let result = '';
  let from = 0;
  for (const words of shellCommands(text)) {
    const edit = editOf(words, launch, shellWord);
    if (edit !== null) {
      const last = words[edit.at + edit.count - 1]!;
      result += `${text.slice(from, words[edit.at]!.start)}${edit.words.join(' ')}`;
      from = last.end;
    }
  }
  return `${result}${text.slice(from)}`;
}

function asWord(value: string): Word {
  return { raw: value, text: value, expands: false };
}

function edited(words: readonly Word[], edit: Edit): string[] {
  const raws = words.map((word) => word.raw);
  raws.splice(edit.at, edit.count, ...edit.words);
  return raws;
}

/** Whether the command is there to start: one that is not fails as itself, by name. */
function onPath(command: McpServerCommand): boolean {
  if (command.command.includes('/')) {
    return isProgram(command.command);
  }
  const path = command.env.PATH ?? process.env.PATH ?? '';
  return path
    .split(':')
    .some((folder) => isProgram(join(folder, command.command)));
}

function isProgram(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function writeFiles(dir: string): void {
  for (const [name, text] of Object.entries(FILES)) {
    const path = join(dir, name);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) {
      mkdirSync(dirname(path), { recursive: true });
      atomicWriteSync(path, text);
    }
    if (name.endsWith('.sh')) {
      chmodSync(path, 0o755);
    }
  }
}
