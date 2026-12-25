import { basename } from 'node:path';

/** One word of a command line: as written there, and read without its quotes. */
export interface Word {
  raw: string;
  text: string;
  /** The shell puts something else in its place, so its text is not known. */
  expands: boolean;
}

/** Geniro's own files that put a server back into the chat's folder. */
export interface RunnerEntries {
  /** A program that starts another one of the package's environment. */
  script: string;
  /** The folder of a package whose one program does the same, for Yarn, which starts nothing else. */
  yarnPackage: string;
}

export type RunnerKind = 'npm' | 'pnpm' | 'yarn' | 'bun' | 'python';

/** A command line that starts a package, and the words that replace its first ones. */
export interface RunnerCall {
  kind: RunnerKind;
  /** How many of the words {@link head} stands for. */
  replaces: number;
  /** As written, ready to stand in the same command line. */
  head: string[];
}

export type Quote = (value: string) => string;

export const YARN_ENTRY = 'geniro-mcp-enter';

/** Marks a command the user named, where a package's own program is picked otherwise. */
const NAMED = '-';

const PNPM_VALUE_FLAGS = new Set([
  '--package',
  '--allow-build',
  '--reporter',
  '--loglevel',
  '--registry',
  '--store-dir',
  '--dir',
  '-C',
  '--cpu',
  '--os',
  '--libc',
]);
const PACKAGE_FLAGS = new Set(['--package', '-p']);
const PYTHON_VALUE_FLAGS = new Set(['-X', '-W', '--check-hash-based-pycs']);
const PYTHON_NAME = /^python(\d+(\.\d+)*)?$/;
const PYTHON_MODULE_FLAG = /^-([bBdEhiIOPqsSuvx]*)m(.*)$/;

/** What `-m` does, less the working folder Python would search for the module first. */
const PYTHON_RUN_MODULE =
  'import sys;sys.path[:1]==[""]and sys.path.pop(0);import runpy;runpy._run_module_as_main(sys.argv.pop(1))';

export function shellWord(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/** Whether npm finds the program: `npx`, or `npm exec` after any flags. */
export function resolvedByNpm(words: readonly string[]): boolean {
  const name = basename(words[0] ?? '');
  return (
    name === 'npx' ||
    (name === 'npm' && verbAt(words, ['exec', 'x'], ['run', 'run-script']) > 0)
  );
}

/**
 * Where one of `verbs` stands as the program's subcommand, or -1. A word right
 * after a flag may be that flag's value, unless it is one of `others`.
 */
function verbAt(
  words: readonly string[],
  verbs: readonly string[],
  others: readonly string[] = [],
): number {
  for (let at = 1; at < words.length; at += 1) {
    const word = words[at]!;
    if (verbs.includes(word)) {
      return at;
    }
    const mayBeValue = words[at - 1]!.startsWith('-');
    if (!word.startsWith('-') && (!mayBeValue || others.includes(word))) {
      return -1;
    }
  }
  return -1;
}

/** The first word from `from` on that is neither a flag nor the value of one. */
function operandAt(
  words: readonly string[],
  from: number,
  valueFlags: ReadonlySet<string>,
): number {
  let at = from;
  while (at < words.length && words[at]!.startsWith('-')) {
    at += valueFlags.has(words[at]!) ? 2 : 1;
  }
  return at < words.length ? at : -1;
}

function namesPackage(flags: readonly string[]): boolean {
  return flags.some(
    (flag) => PACKAGE_FLAGS.has(flag) || flag.startsWith('--package='),
  );
}

/** How `words` starts a package from a folder of Geniro's, or null when it starts none. */
export function runnerCall(
  words: readonly Word[],
  entries: RunnerEntries,
  quote: Quote,
): RunnerCall | null {
  const texts = words.map((word) => word.text);
  const raws = words.map((word) => word.raw);
  const name = basename(texts[0] ?? '');
  if (resolvedByNpm(texts)) {
    return { kind: 'npm', replaces: 1, head: [raws[0]!] };
  }
  if (name === 'pnpm' || name === 'pnpx') {
    return pnpmCall(texts, raws, entries, quote);
  }
  if (name === 'yarn' && texts[1] === 'dlx') {
    return yarnCall(texts, raws, entries, quote);
  }
  if (name === 'bunx' || name === 'bun') {
    return bunCall(texts, raws, entries, quote);
  }
  return PYTHON_NAME.test(name) ? pythonCall(texts, raws, quote) : null;
}

function pnpmCall(
  texts: readonly string[],
  raws: readonly string[],
  entries: RunnerEntries,
  quote: Quote,
): RunnerCall | null {
  const isPnpx = basename(texts[0]!) === 'pnpx';
  const verb = isPnpx ? 0 : verbAt(texts, ['dlx']);
  const at = verb < 0 ? -1 : operandAt(texts, verb + 1, PNPM_VALUE_FLAGS);
  if (at < 0) {
    return null;
  }
  const flags = texts.slice(1, at);
  const named = namesPackage(flags);
  const inShell = flags.includes('-c') || flags.includes('--shell-mode');
  return {
    kind: 'pnpm',
    replaces: named ? at : at + 1,
    head: [
      isPnpx ? raws[0]!.replace(/pnpx(?=["']?$)/, 'pnpm') : raws[0]!,
      ...(named ? [] : [`--package=${raws[at]!}`]),
      ...(isPnpx ? ['dlx'] : []),
      ...raws.slice(1, at),
      quote(inShell ? shellWord(entries.script) : entries.script),
      named ? NAMED : raws[at]!,
    ],
  };
}

function yarnCall(
  texts: readonly string[],
  raws: readonly string[],
  entries: RunnerEntries,
  quote: Quote,
): RunnerCall | null {
  const at = operandAt(texts, 2, PACKAGE_FLAGS);
  if (at < 0) {
    return null;
  }
  const named = namesPackage(texts.slice(2, at));
  return {
    kind: 'yarn',
    replaces: named ? at : at + 1,
    head: [
      ...raws.slice(0, at),
      ...(named ? [] : ['-p', raws[at]!]),
      '-p',
      quote(`${YARN_ENTRY}@portal:${entries.yarnPackage}`),
      YARN_ENTRY,
      named ? NAMED : raws[at]!,
    ],
  };
}

function bunCall(
  texts: readonly string[],
  raws: readonly string[],
  entries: RunnerEntries,
  quote: Quote,
): RunnerCall | null {
  const verb =
    basename(texts[0]!) === 'bunx' ? 0 : operandAt(texts, 1, new Set());
  if (verb < 0 || (verb > 0 && texts[verb] !== 'x')) {
    return null;
  }
  const at = operandAt(texts, verb + 1, PACKAGE_FLAGS);
  if (at < 0) {
    return null;
  }
  const named = namesPackage(texts.slice(verb + 1, at));
  return {
    kind: 'bun',
    replaces: named ? at : at + 1,
    head: [
      ...raws.slice(0, at),
      ...(named ? [] : ['--package', raws[at]!]),
      quote(entries.script),
      named ? NAMED : raws[at]!,
    ],
  };
}

function pythonCall(
  texts: readonly string[],
  raws: readonly string[],
  quote: Quote,
): RunnerCall | null {
  for (let at = 1; at < texts.length; at += 1) {
    const text = texts[at]!;
    const flag = PYTHON_MODULE_FLAG.exec(text);
    if (flag !== null) {
      const [, others, joined] = flag;
      const module = joined === '' ? raws[at + 1] : quote(joined!);
      return module === undefined
        ? null
        : {
            kind: 'python',
            replaces: joined === '' ? at + 2 : at + 1,
            head: [
              ...raws.slice(0, at),
              ...(others === '' ? [] : [`-${others}`]),
              '-c',
              quote(PYTHON_RUN_MODULE),
              module,
            ],
          };
    }
    if (!text.startsWith('-') || text === '-' || /^-[^-]*c/.test(text)) {
      return null;
    }
    at += PYTHON_VALUE_FLAGS.has(text) ? 1 : 0;
  }
  return null;
}
