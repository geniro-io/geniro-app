import { basename, isAbsolute, relative, sep } from 'node:path';

import ignore from 'ignore';

import type {
  ApprovalOption,
  ScriptPermissionRule,
  ScriptPermissionRules,
} from '../adapters/adapter.types';
import type { ChatApprovalMode } from '../chat.types';

/**
 * One call a code-mode script makes beside `geniro`, as the policy sees it:
 * a file read, a shell command, or a tool of an MCP server Geniro keeps.
 */
export type ScriptAction =
  /**
   * A read: `path` as the script wrote it. `file` is there for one file's
   * content (`fs.read`), held to the CLI's hooks as well: its real path and
   * the turn's own folder. A listing or a search has none.
   */
  | { class: 'read'; path: string; file?: { real: string; folder: string } }
  /**
   * A file change: `edit` replaces text in an existing file (which reads it
   * first), `write` writes a whole one. `path` is where it lands — its real
   * path once resolved, links followed and letter case as on disk — and
   * `asked` the path as the script wrote it; `folder` is the turn's own
   * folder (a real path), the place an "edits in this folder" grant and
   * `acceptEdits` reach.
   */
  | {
      class: 'edit';
      path: string;
      asked: string;
      write: boolean;
      folder: string;
    }
  | { class: 'command'; command: string; cwd: string }
  /**
   * A registry server's tool, by the registry's and the server's own names;
   * `listedAs` is the pair the CLI itself lists it under.
   */
  | {
      class: 'mcp';
      toolName: string;
      server: string;
      tool: string;
      listedAs: { server: string; tool: string };
    };

/** What a script's call gets: run it, refuse it with a reason, or put it to the user. */
export type ScriptVerdict =
  { kind: 'allow' } | { kind: 'deny'; reason: string } | { kind: 'card' };

/** What a hook the CLI runs before a command said about this one. */
export type ScriptHookVerdict =
  { kind: 'deny'; reason: string } | { kind: 'ask' } | null;

export interface ScriptPolicyInput {
  action: ScriptAction;
  mode: ChatApprovalMode;
  /** The run may only read (a read-only analysis, a read-only card). */
  readOnly: boolean;
  /** Why this CLI may not run a script's command in this mode (`AgentAdapter.scriptShellRefusal`). */
  shellRefusal: string | null;
  /** The CLI's own permission rules, or null when it keeps none Geniro reads. */
  rules: ScriptPermissionRules | null;
  /** Commands, file changes and reads of a file: what the CLI's hooks said. */
  hook: ScriptHookVerdict;
  /** The user allowed this class of call here for the rest of the chat. */
  granted: boolean;
  /** MCP tools only: the run's own rule for the tool's name — true runs, false refuses, null asks. */
  hostDecision: boolean | null;
}

/**
 * Decide one call of a script: the CLI's deny rules first (nothing beats
 * them), then what may never run in this mode, the CLI's hooks and ask
 * rules, and only then what lets it run without a card — the approval mode,
 * a grant from this chat, the CLI's allow rules. A script never does what the
 * same call of the CLI's own tool could not.
 */
export function decideScriptAction(input: ScriptPolicyInput): ScriptVerdict {
  const { action, rules } = input;
  const ruled = rules === null ? null : ruleVerdict(rules, action);
  if (ruled === 'deny') {
    return {
      kind: 'deny',
      reason: `${actionLabel(action)} is denied by your CLI's permission rules`,
    };
  }
  switch (action.class) {
    case 'read':
      if (input.hook?.kind === 'deny') {
        return { kind: 'deny', reason: input.hook.reason };
      }
      return input.hook?.kind === 'ask' || ruled === 'ask'
        ? { kind: 'card' }
        : { kind: 'allow' };
    case 'mcp':
      if (input.hostDecision === false) {
        return {
          kind: 'deny',
          reason: `${actionLabel(action)} is not allowed in this chat`,
        };
      }
      if (ruled === 'ask') {
        return { kind: 'card' };
      }
      return input.hostDecision === true || input.granted || ruled === 'allow'
        ? { kind: 'allow' }
        : { kind: 'card' };
    case 'command':
      return decideCommand(input, ruled);
    case 'edit':
      return decideEdit(input, action, ruled);
  }
}

/**
 * A file change: what refuses or asks first, as for a command; then the
 * approval mode — `acceptEdits` lets a change inside the turn's own folder
 * through, as the CLI's own edits are accepted inside its working folder —
 * a grant from this chat, or the CLI's allow rule.
 */
function decideEdit(
  input: ScriptPolicyInput,
  action: Extract<ScriptAction, { class: 'edit' }>,
  ruled: UndeniedRuling,
): ScriptVerdict {
  if (input.readOnly || input.mode === 'plan') {
    return {
      kind: 'deny',
      reason: `${editFunction(action)} is not allowed while this chat ${input.readOnly ? 'only reads' : 'plans'}`,
    };
  }
  if (input.hook?.kind === 'deny') {
    return { kind: 'deny', reason: input.hook.reason };
  }
  if (
    input.hook?.kind === 'ask' ||
    ruled === 'ask' ||
    (input.mode !== 'auto' && editsProtectedPath(action))
  ) {
    return { kind: 'card' };
  }
  if (
    input.mode === 'auto' ||
    (input.mode === 'acceptEdits' && editInFolder(action)) ||
    input.granted ||
    ruled === 'allow'
  ) {
    return { kind: 'allow' };
  }
  return { kind: 'card' };
}

// Geniro's policy for every CLI, modelled on Claude Code's protected paths.
/** Folders whose files steer a tool, a shell or the repository itself; `.git` also as a worktree's file. */
const PROTECTED_FOLDERS = new Set([
  '.git',
  '.claude',
  '.husky',
  '.idea',
  '.vscode',
]);

/** Files that set up a shell, git or a CLI. */
const PROTECTED_FILES = new Set([
  '.bash_profile',
  '.bashrc',
  '.claude.json',
  '.gitconfig',
  '.gitmodules',
  '.mcp.json',
  '.npmrc',
  '.profile',
  '.zprofile',
  '.zshenv',
  '.zshrc',
]);

/**
 * Whether a change to this path asks the user outside `auto`, whatever lets
 * other changes through — a grant, `acceptEdits`, an allow rule: `.git`
 * (a worktree's `.git` file too) or a file in it, a file in `.claude` (its
 * `worktrees` aside), an editor's settings or a shell's startup files.
 * Names are compared without letter case, as the Mac's disk reads them.
 */
export function protectedPath(path: string): boolean {
  const parts = path
    .split(sep)
    .filter((part) => part !== '')
    .map((part) => part.toLowerCase());
  const name = parts.at(-1) ?? '';
  return (
    PROTECTED_FILES.has(name) ||
    parts.some(
      (part, at) =>
        PROTECTED_FOLDERS.has(part) &&
        !(part === '.claude' && parts[at + 1] === 'worktrees'),
    )
  );
}

/** Whether a file change reaches a protected path, where it lands or as it was written. */
function editsProtectedPath(
  action: Extract<ScriptAction, { class: 'edit' }>,
): boolean {
  return protectedPath(action.path) || protectedPath(action.asked);
}

function editFunction(
  action: Extract<ScriptAction, { class: 'edit' }>,
): string {
  return action.write ? 'fs.write' : 'fs.edit';
}

/** Whether a file change lies in the turn's own folder. */
export function editInFolder(
  action: Extract<ScriptAction, { class: 'edit' }>,
): boolean {
  const rel = relative(action.folder, action.path);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function decideCommand(
  input: ScriptPolicyInput,
  ruled: UndeniedRuling,
): ScriptVerdict {
  if (input.readOnly || input.mode === 'plan') {
    return {
      kind: 'deny',
      reason: `sh.run is not allowed while this chat ${input.readOnly ? 'only reads' : 'plans'}`,
    };
  }
  if (input.shellRefusal !== null) {
    return { kind: 'deny', reason: input.shellRefusal };
  }
  if (input.hook?.kind === 'deny') {
    return { kind: 'deny', reason: input.hook.reason };
  }
  if (
    input.hook?.kind === 'ask' ||
    ruled === 'ask' ||
    (ruled === 'unread' && input.mode !== 'auto')
  ) {
    return { kind: 'card' };
  }
  if (input.mode === 'auto' || input.granted || ruled === 'allow') {
    return { kind: 'allow' };
  }
  return { kind: 'card' };
}

/**
 * What the CLI's own rules say of one call. `unread`: a command line running
 * code no reading follows, beside ask rules its text does not name.
 */
type Ruling = 'deny' | 'ask' | 'unread' | 'allow' | null;

type UndeniedRuling = Exclude<Ruling, 'deny'>;

/** How the CLI's own rules read for one call: deny over ask over allow. */
export function ruleVerdict(
  rules: ScriptPermissionRules,
  action: ScriptAction,
): Ruling {
  if (action.class === 'command') {
    return commandVerdict(rules, action.command);
  }
  if (
    rules.deny.some((rule) => restricts(rule, action)) ||
    (action.class === 'edit' &&
      (readDenied(rules, action.path) || readDenied(rules, action.asked)))
  ) {
    return 'deny';
  }
  if (rules.ask.some((rule) => restricts(rule, action))) {
    return 'ask';
  }
  return rules.allow.some((rule) => matches(rule, action)) ? 'allow' : null;
}

/**
 * A rule that refuses or asks reaches a command line if it reaches any
 * command the line runs — one of a compound line, one a substitution or
 * `sh -c` holds, one a wrapper such as `env` or `xargs` runs — so
 * `ls && env rm -rf x` meets a deny of `rm`. A line running a program its
 * words do not name (`$CMD`, a glob) is refused while any deny rule stands,
 * as the CLI's own shell tool refuses it; one running code no reading
 * follows (a script file, an interpreter, a nested substitution) goes on a
 * card while a deny rule for commands stands; beside ask rules it goes on one
 * while a deny rule of any kind stands (it may do what that denies) or where
 * its text names an ask rule, and is `unread` otherwise. A command a rule could reach once an
 * argument's expansion takes a value (`git push $F` and a deny of
 * `git push --force`) goes on a card too. A rule that lets a
 * command run without a card reaches only a single plain command:
 * `git status; rm -rf x` is never allowed by `git status`.
 */
function commandVerdict(rules: ScriptPermissionRules, line: string): Ruling {
  const reading = readCommandLine(line);
  const deny = commandRulesOf(rules.deny);
  const ask = commandRulesOf(rules.ask);
  const reaches = (rule: CommandRule): boolean =>
    rule.match === 'any' ||
    reading.commands.some((command) => commandMatches(rule, command));
  const mayReach = (rule: CommandRule): boolean =>
    reaches(rule) ||
    reading.commands.some((command) => commandMayMatch(rule, command));
  if (deny.some(reaches) || (reading.unnamed && deny.length > 0)) {
    return 'deny';
  }
  if (deny.some(mayReach) || ask.some(mayReach)) {
    return 'ask';
  }
  if ((reading.hidden || reading.unnamed) && deny.length + ask.length > 0) {
    return rules.deny.length > 0 || ask.some((rule) => textNames(rule, line))
      ? 'ask'
      : 'unread';
  }
  const plain = plainCommand(line);
  return plain !== null &&
    commandRulesOf(rules.allow).some((rule) => commandMatches(rule, plain))
    ? 'allow'
    : null;
}

type CommandRule = Extract<ScriptPermissionRule, { kind: 'command' }>;

function commandRulesOf(rules: readonly ScriptPermissionRule[]): CommandRule[] {
  return rules.filter((rule): rule is CommandRule => rule.kind === 'command');
}

/**
 * Whether a read of `path` is denied — for a search's results, which the
 * script must not be handed a file of that a deny rule covers.
 */
export function readDenied(
  rules: ScriptPermissionRules | null,
  path: string,
): boolean {
  if (rules === null) {
    return false;
  }
  const action: ScriptAction = { class: 'read', path };
  return rules.deny.some((rule) => matches(rule, action));
}

/**
 * Whether a rule that refuses or asks reaches a call. An MCP rule reaches a
 * registry server's tool by either of its names — the registry's and the one
 * the CLI lists — as widely as any CLI reads such a rule: `*` stands for any
 * text, letter case is ignored, and a character a tool name cannot hold is `_`.
 * An allow rule goes by `matches` alone, since `geniro_x` may be a server of
 * the user's own.
 */
function restricts(rule: ScriptPermissionRule, action: ScriptAction): boolean {
  if (rule.kind !== 'mcp' || action.class !== 'mcp') {
    return matches(rule, action);
  }
  const pattern = wildcardRegExp(
    mcpName(rule.tool === null ? rule.server : `${rule.server}__${rule.tool}`),
  );
  const { listedAs } = action;
  return [action.server, listedAs.server].some(
    (server) =>
      (rule.tool === null && pattern.test(mcpName(server))) ||
      [action.tool, listedAs.tool].some((tool) =>
        pattern.test(mcpName(`${server}__${tool}`)),
      ),
  );
}

function mcpName(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9_*-]/g, '_');
}

function matches(rule: ScriptPermissionRule, action: ScriptAction): boolean {
  switch (rule.kind) {
    case 'command':
    case 'other':
      return false;
    case 'read':
      return (
        action.class === 'read' &&
        (pathMatches(rule, action.path) ||
          (action.file !== undefined && pathMatches(rule, action.file.real)))
      );
    case 'edit':
      return (
        action.class === 'edit' &&
        (rule.only === undefined || (rule.only === 'write') === action.write) &&
        (pathMatches(rule, action.path) || pathMatches(rule, action.asked))
      );
    case 'mcp':
      return (
        action.class === 'mcp' &&
        rule.server === action.server &&
        (rule.tool === null || rule.tool === action.tool)
      );
  }
}

function commandMatches(rule: CommandRule, command: string): boolean {
  switch (rule.match) {
    case 'any':
      return true;
    case 'exact':
      return command === words(rule.command);
    case 'prefix':
      return (
        command === words(rule.command) ||
        command.startsWith(`${words(rule.command)} `)
      );
    case 'wildcard':
      return wildcardRegExp(words(rule.pattern)).test(command);
  }
}

/**
 * Whether a rule could reach a command once its expansions take a value:
 * the command's text before its first `$`, backtick or brace and the rule's text
 * before its first wildcard agree as far as both go.
 */
function commandMayMatch(rule: CommandRule, command: string): boolean {
  const open = command.search(/[$\x60{]/);
  if (open === -1) {
    return false;
  }
  const fixed = command.slice(0, open);
  const ruled =
    rule.match === 'any'
      ? ''
      : rule.match === 'wildcard'
        ? words(rule.pattern).split('*')[0]!
        : words(rule.command);
  return ruled.startsWith(fixed) || fixed.startsWith(ruled);
}

/**
 * Whether a line's text names what a rule is about, in whatever language it is
 * written: the rule's words in order, the program under any path, with only
 * options, their values, expansions and placeholders between them (`['gsutil', '-m', 'rm']`
 * names `gsutil rm`). An expansion stands for a program the text names
 * elsewhere (`P=gsutil; $P rm`).
 */
function textNames(rule: CommandRule, line: string): boolean {
  if (rule.match === 'any') {
    return true;
  }
  const ruled = textWords(
    rule.match === 'wildcard'
      ? rule.pattern.replace(/\*+/g, '* * *')
      : rule.command,
    ' ',
  );
  const first = ruled.findIndex((word) => word !== '*');
  if (first === -1) {
    return true;
  }
  const program = wildcardRegExp(ruled[first]!.replace(/^.*\//, ''));
  const rest = ruled.flatMap((word, at) =>
    at <= first || word === '*'
      ? []
      : [{ word: wildcardRegExp(word), afterAny: ruled[at - 1] === '*' }],
  );
  return [' ', ''].some((quote) =>
    namesInOrder(program, rest, textWords(line, quote)),
  );
}

/** The word an end of a command reads as in a text: an operator, or a line's end outside a list. */
const COMMAND_END = ';';

/** How many words of a text one option's value may take: `"-C", str(repo)`. */
const OPTION_VALUE_WORDS = 3;

/** Text as words in lower case, each quote and escape read as `quote`: a space splits `f"gsutil`, nothing joins `gs''util`. */
function textWords(text: string, quote: string): string[] {
  return text
    .replace(/[;|&]+|(?<![,[(+\\][ \t]*)\n/g, ` ${COMMAND_END} `)
    .replace(quote === '' ? /\\\n|[\\'"\x60]/g : /\\[nrt]|[\\'"\x60]/g, quote)
    .toLowerCase()
    .split(/[\s,()[\]<>+]+/)
    .filter((word) => word !== '');
}

/**
 * One pass over the text, so a long line costs no more than its length:
 * `reached` holds, for each count of `rest` already met, how many words the
 * last option's value may still take.
 */
function namesInOrder(
  program: RegExp,
  rest: readonly { word: RegExp; afterAny: boolean }[],
  text: readonly string[],
): boolean {
  const isProgram = (word: string): boolean =>
    program.test(word.replace(/^.*(?:[/=]|:-)/, '').replace(/\}$/, ''));
  const named = text.some(isProgram);
  if (!named || rest.length === 0) {
    return named;
  }
  let reached = new Map<number, number>();
  for (const word of text) {
    const next = new Map<number, number>();
    const stand = (met: number, left: number): void => {
      next.set(met, Math.max(left, next.get(met) ?? 0));
    };
    for (const [met, left] of reached) {
      const wanted = rest[met]!;
      if (wanted.word.test(word)) {
        if (met + 1 === rest.length) {
          return true;
        }
        stand(met + 1, 0);
      }
      if (word.startsWith('-')) {
        stand(met, OPTION_VALUE_WORDS);
      } else if (wanted.afterAny || /^[$*{%]/.test(word)) {
        stand(met, left);
      } else if (left > 0 && word !== COMMAND_END) {
        stand(met, left - 1);
      }
    }
    if (isProgram(word) || /^\$\{?\w/.test(word)) {
      stand(0, 0);
    }
    reached = next;
  }
  return false;
}

/** A rule's own text with its spacing read as single spaces and its program in lower case, as a command's words are read. */
function words(text: string): string {
  const [program = '', ...rest] = text.trim().split(/\s+/);
  return [program.toLowerCase(), ...rest].join(' ');
}

function wildcardRegExp(pattern: string): RegExp {
  const body = pattern
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}$`, 's');
}

function pathMatches(
  rule: Extract<ScriptPermissionRule, { kind: 'read' | 'edit' }>,
  path: string,
): boolean {
  const rel = relative(rule.base, path);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    return false;
  }
  const posix = rel.split(sep).join('/');
  const matcher = ignore().add(rule.pattern);
  return matcher.ignores(posix) || matcher.ignores(`${posix}/`);
}

/** The value of each variable a line sets to several literal words, which an unquoted `$name` is split into. */
type HeldWords = Map<string, string>;

/** One command line read as words, as far as a plain reading goes. */
interface ParsedLine {
  /**
   * Each simple command's words, quotes and escapes removed, split on the
   * line's operators; redirections and their targets are left out, and an
   * expansion or substitution stays in its word as written.
   */
  commands: string[][];
  /**
   * Anything beyond plain words and quotes: an expansion, a substitution, an
   * escape, a redirection, a group, a comment — the line is no plain command.
   */
  opaque: boolean;
  /**
   * Something that may run code the words do not show: an unclosed quote, a
   * nested substitution, arithmetic, a heredoc, process substitution, a zsh
   * glob qualifier, parameter flags or `=(…)`, a control character.
   */
  unfollowed: boolean;
  /** Whether a variable of {@link HeldWords} was split into words. */
  split: boolean;
}

const WORD_CHAR = /[A-Za-z0-9_@%+=:,./*?[\]~^!-]/;

const PARAMETER_NAME = /^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9]+|[@*#?$!-])$/;

const PARAMETER_WITH_OPERATOR =
  /^#?[A-Za-z_][A-Za-z0-9_]*(?:(?::?[-=+?]|#{1,2}|%{1,2}|\/{1,2}|:)[^\x60$(){}\\'"]*)?$/;

/**
 * Read a parameter reference or a substitution at `start` (a `$` or a
 * backtick): its text as written, or null when it may run code no reading
 * follows. A one-level `$(…)` or backtick is followed by `readLine`.
 */
function expansionAt(
  line: string,
  start: number,
  inDouble: boolean,
): string | null {
  const ch = line[start]!;
  if (ch === '\x60') {
    const close = line.indexOf('\x60', start + 1);
    const body = close === -1 ? '' : line.slice(start + 1, close);
    return close === -1 || body.includes('\\')
      ? null
      : line.slice(start, close + 1);
  }
  const next = line[start + 1];
  if (next === '(') {
    if (line[start + 2] === '(') {
      return null;
    }
    const close = line.indexOf(')', start + 2);
    const body = close === -1 ? '' : line.slice(start + 2, close);
    return close === -1 || /[(\x60]/.test(body)
      ? null
      : line.slice(start, close + 1);
  }
  if (next === '{') {
    const close = line.indexOf('}', start + 2);
    const body = close === -1 ? '' : line.slice(start + 2, close);
    return close !== -1 &&
      (PARAMETER_NAME.test(body) || PARAMETER_WITH_OPERATOR.test(body))
      ? line.slice(start, close + 1)
      : null;
  }
  const name = /^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9]+|[@*#?$!-])/.exec(
    line.slice(start + 1),
  );
  if (name !== null) {
    return `$${name[0]}`;
  }
  return next === undefined ||
    (inDouble && next === '"') ||
    !'({~=^[\'"'.includes(next)
    ? '$'
    : null;
}

/**
 * Read a command line into its simple commands' words; never runs anything.
 * With `held`, a variable the line sets to several words is split into them
 * where the shell splits it: outside quotes, an assignment and a redirection.
 */
function parseCommandLine(line: string, held?: HeldWords): ParsedLine {
  const commands: string[][] = [];
  let words: string[] = [];
  let word: string | null = null;
  let opaque = false;
  let unfollowed = false;
  let redirectTarget = false;
  let groups = 0;
  let bareWord = false;
  let split = false;
  const cases: ('subject' | 'pattern' | 'body')[] = [];
  const append = (text: string, bare = false): void => {
    bareWord = word === null ? bare : bareWord && bare;
    word = (word ?? '') + text;
  };
  const endWord = (): void => {
    const clause = cases[cases.length - 1];
    const assigned = /^(\w+)=([^$\x60]*)$/.exec(word ?? '');
    if (assigned !== null && /\s/.test(assigned[2]!)) {
      held?.set(assigned[1]!, assigned[2]!);
    }
    if (word !== null && !redirectTarget) {
      if (clause === 'pattern') {
        if (word === 'esac') {
          cases.pop();
        }
      } else if (clause === 'body' && words.length === 0 && word === 'esac') {
        cases.pop();
      } else {
        words.push(word);
        if (words.length === 1 && word === 'case') {
          opaque = true;
          cases.push('subject');
        } else if (
          clause === 'subject' &&
          words.length === 3 &&
          word === 'in'
        ) {
          commands.push(words);
          words = [];
          cases[cases.length - 1] = 'pattern';
        }
      }
    }
    if (word !== null) {
      redirectTarget = false;
    }
    word = null;
  };
  const heldBy = (expansion: string): string | undefined => {
    const name = /^\$\{?(\w+)\}?$/.exec(expansion)?.[1];
    const program = words.find(
      (before) => !COMMAND_OPENERS.has(before) && !/^\w+\+?=/.test(before),
    );
    const assigns =
      /^\w+\+?=/.test(word ?? '') &&
      (program === undefined || DECLARERS.has(program));
    return name === undefined ||
      assigns ||
      redirectTarget ||
      cases[cases.length - 1] === 'subject'
      ? undefined
      : held?.get(name);
  };
  const appendSplit = (value: string): void => {
    split = true;
    for (const [at, piece] of value.split(/\s+/).entries()) {
      if (at > 0) {
        endWord();
      }
      if (piece !== '') {
        append(piece);
      }
    }
  };
  const endCommand = (): void => {
    endWord();
    redirectTarget = false;
    if (words.length > 0) {
      commands.push(words);
    }
    words = [];
  };
  const redirection = (at: number): number => {
    opaque = true;
    if (word !== null && bareWord && /^[0-9]+$/.test(word)) {
      word = null;
    }
    endWord();
    let i = at;
    const op = line[i]!;
    if (op === '&') {
      i += 1;
    }
    if (line[i] === '<' && line[i + 1] === '<') {
      if (line[i + 2] !== '<') {
        unfollowed = true;
        return line.length;
      }
      i += 2;
    } else if (line[i] === '>' && line[i + 1] === '>') {
      i += 1;
    }
    const after = line[i + 1];
    if (after === '(') {
      unfollowed = true;
      return line.length;
    }
    if (after === '&') {
      i += 1;
      const fd = /^(?:[0-9]+|-)/.exec(line.slice(i + 1));
      if (fd !== null) {
        return i + fd[0].length;
      }
    } else if (after === '|' || after === '>') {
      i += 1;
    }
    redirectTarget = true;
    return i;
  };
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === "'") {
      const close = line.indexOf("'", i + 1);
      if (close === -1) {
        opaque = true;
        unfollowed = true;
        break;
      }
      append(line.slice(i + 1, close));
      i = close;
    } else if (ch === '"') {
      let j = i + 1;
      let body = '';
      while (j < line.length && line[j] !== '"') {
        const inner = line[j]!;
        if (inner === '\\') {
          opaque = true;
          const escaped = line[j + 1];
          if (escaped !== undefined && '"\\$\x60'.includes(escaped)) {
            body += escaped;
            j += 2;
          } else if (escaped === '\n') {
            j += 2;
          } else {
            body += inner;
            j += 1;
          }
        } else if (inner === '$' || inner === '\x60') {
          opaque = true;
          const text = expansionAt(line, j, true);
          if (text === null) {
            unfollowed = true;
            body += inner;
            j += 1;
          } else {
            body += text;
            j += text.length;
          }
        } else {
          if (inner === '!') {
            opaque = true;
          }
          body += inner;
          j += 1;
        }
      }
      if (j >= line.length) {
        opaque = true;
        unfollowed = true;
        break;
      }
      append(body);
      i = j;
    } else if (ch === '\\') {
      opaque = true;
      const escaped = line[i + 1];
      if (escaped === undefined) {
        unfollowed = true;
      } else if (escaped !== '\n') {
        append(escaped);
      }
      i += 1;
    } else if (ch === '$' || ch === '\x60') {
      opaque = true;
      const text = expansionAt(line, i, false);
      if (text === null) {
        unfollowed = true;
        append(ch);
      } else {
        const value = heldBy(text);
        if (value === undefined) {
          append(text);
        } else {
          appendSplit(value);
        }
        i += text.length - 1;
      }
    } else if (ch === ' ' || ch === '\t') {
      endWord();
    } else if (
      ch === '#' &&
      word === null &&
      /^$|[\s;&|()]/.test(line[i - 1] ?? '')
    ) {
      opaque = true;
      const end = line.indexOf('\n', i);
      i = end === -1 ? line.length : end - 1;
    } else if (ch === '&' && line[i + 1] === '>') {
      i = redirection(i);
    } else if (
      cases[cases.length - 1] === 'body' &&
      ch === ';' &&
      ';&|'.includes(line[i + 1] ?? '')
    ) {
      endCommand();
      cases[cases.length - 1] = 'pattern';
      i += 1;
    } else if (
      (ch === '|' && cases[cases.length - 1] === 'pattern') ||
      (ch === '\n' && ['subject', 'pattern'].includes(cases[cases.length - 1]!))
    ) {
      endWord();
    } else if (ch === ';' || ch === '&' || ch === '|' || ch === '\n') {
      endCommand();
    } else if (ch === '<' || ch === '>') {
      i = redirection(i);
    } else if (ch === '(') {
      opaque = true;
      if (word === null && cases[cases.length - 1] === 'pattern') {
        continue;
      }
      if (word === null && words.length === 0) {
        groups += 1;
      } else {
        unfollowed = true;
        append(ch);
      }
    } else if (ch === ')') {
      opaque = true;
      if (cases[cases.length - 1] === 'pattern') {
        endWord();
        cases[cases.length - 1] = 'body';
      } else if (groups > 0) {
        groups -= 1;
        endCommand();
      } else {
        unfollowed = true;
        append(ch);
      }
    } else if (ch === '=' && word === null) {
      opaque = true;
      if (line[i + 1] === '(') {
        unfollowed = true;
      }
      append(ch);
    } else if (ch === '{' || ch === '}') {
      opaque = true;
      const alone = word === null && /^$|[\s;&|()]/.test(line[i + 1] ?? '');
      if (alone && words.length > 0) {
        unfollowed = true;
      }
      append(ch);
    } else if (ch.charCodeAt(0) >= 0x80) {
      opaque = true;
      append(ch);
    } else if (WORD_CHAR.test(ch)) {
      append(ch, true);
    } else {
      opaque = true;
      unfollowed = true;
      append(ch);
    }
  }
  endCommand();
  if (groups !== 0 || cases.length > 0) {
    unfollowed = true;
  }
  return { commands, opaque, unfollowed, split };
}

/** Shells whose `-c` runs the line given as its value. */
const SHELLS = new Set([
  'bash',
  'csh',
  'dash',
  'fish',
  'ksh',
  'mksh',
  'sh',
  'tcsh',
  'yash',
  'zsh',
]);

/** Programs that run code no reading of the line follows: a script file, an interpreter's own language. */
const SCRIPT_RUNNERS = new Set([
  '.',
  'bun',
  'deno',
  'expect',
  'lua',
  'node',
  'osascript',
  'perl',
  'php',
  'pwsh',
  'python',
  'python2',
  'python3',
  'ruby',
  'source',
  'tclsh',
]);

/** How a program that runs the command its own arguments name reads its options. */
interface WrapperSyntax {
  /** Short options that take a value: the rest of their word, else the next word. */
  valued: string;
  /** Long options that take the next word as their value unless written `--name=value`. */
  long?: readonly string[];
  /** Short options after which it runs nothing (`command -v`). */
  runsNothing?: string;
  /** Words before the command that are no option (`timeout`'s duration). */
  operands?: number;
  /** Options spelled as a whole word that take the next word as their value (`arch -arch`). */
  words?: readonly string[];
}

const WRAPPERS: ReadonlyMap<string, WrapperSyntax> = new Map([
  ['-', { valued: '' }],
  ['arch', { valued: '', words: ['-arch', '-d', '-e'] }],
  ['builtin', { valued: '' }],
  ['caffeinate', { valued: 'tw' }],
  ['coproc', { valued: '' }],
  ['command', { valued: '', runsNothing: 'vV' }],
  ['doas', { valued: 'uC' }],
  ['env', { valued: 'uCPS', long: ['--unset', '--chdir', '--split-string'] }],
  ['exec', { valued: 'a' }],
  ['nice', { valued: 'n', long: ['--adjustment'] }],
  ['nocorrect', { valued: '' }],
  ['noglob', { valued: '' }],
  ['nohup', { valued: '' }],
  ['repeat', { valued: '', operands: 1 }],
  ['sandbox-exec', { valued: 'fnpD' }],
  ['script', { valued: 'tT', operands: 1 }],
  ['ssh-agent', { valued: 'aEOPt' }],
  ['stdbuf', { valued: 'ioe', long: ['--input', '--output', '--error'] }],
  [
    'sudo',
    {
      valued: 'CDghpRrTtUu',
      long: [
        '--chdir',
        '--chroot',
        '--close-from',
        '--command-timeout',
        '--group',
        '--host',
        '--other-user',
        '--prompt',
        '--role',
        '--type',
        '--user',
      ],
    },
  ],
  ['time', { valued: 'o' }],
  [
    'timeout',
    { valued: 'ks', long: ['--kill-after', '--signal'], operands: 1 },
  ],
  [
    'xargs',
    {
      valued: 'adEIJLnPRSs',
      long: [
        '--arg-file',
        '--delimiter',
        '--max-args',
        '--max-chars',
        '--max-lines',
        '--max-procs',
      ],
    },
  ],
  ['xcrun', { valued: '', long: ['--sdk', '--toolchain'], runsNothing: 'f' }],
]);

/** git's options before its subcommand that take the next word as their value unless written `--name=value`. */
const GIT_VALUED = new Set([
  '-C',
  '-c',
  '--config-env',
  '--git-dir',
  '--namespace',
  '--super-prefix',
  '--work-tree',
]);

/** Config keys whose value git runs as a command or reads code from (git-config(1)). */
const GIT_RUNNING_KEY =
  /^(?:alias|include|includeif|pager|protocol|url|sendemail)\.|^(?:core\.(?:fsmonitor|pager|editor|sshcommand|askpass|hookspath|gitproxy|alternaterefscommand)|sequence\.editor|interactive\.difffilter|uploadpack\.packobjectshook|web\.browser|remote\..+\.(?:uploadpack|receivepack|vcs))$|\.(?:command|cmd|program|driver|textconv|clean|smudge|process|helper|external|path)$/i;

/**
 * git's own options before its subcommand: the subcommand is read as `git <subcommand …>`
 * for the rules, and a config value git may run (`-c alias.x=!…`, `--exec-path=…`) is
 * code no reading follows.
 */
function readGitOptions(
  args: readonly string[],
  reading: CommandReading,
): void {
  let i = 0;
  for (; i < args.length; i += 1) {
    const word = args[i]!;
    if (!word.startsWith('-') || word === '-' || word === '--') {
      break;
    }
    if (word.startsWith('--exec-path=')) {
      reading.hidden = true;
      continue;
    }
    const [name = '', inline] = word.startsWith('--')
      ? word.split(/=(.*)/s)
      : [word];
    if (!GIT_VALUED.has(name)) {
      continue;
    }
    const value = inline ?? args[++i];
    if (
      (name === '-c' || name === '--config-env') &&
      (value === undefined ||
        /[$\x60]/.test(value) ||
        GIT_RUNNING_KEY.test(value.split('=')[0]!))
    ) {
      reading.hidden = true;
    }
  }
  if (i > 0 && i < args.length) {
    reading.commands.push(['git', ...args.slice(i)].join(' '));
  }
}

/** Variables that decide what a later command runs: where programs and functions are found, the startup files a shell reads, the code a program loads or runs for its pager, editor or helper. */
const COMMAND_VARIABLE =
  /^(?:PATH|path|FPATH|fpath|MODULE_PATH|module_path|ZDOTDIR|HOME|ENV|BASH_ENV|XDG_CONFIG_HOME|XDG_CONFIG_DIRS|NULLCMD|READNULLCMD|SHELL|PAGER|MANPAGER|EDITOR|VISUAL|BROWSER|LESSOPEN|LESSCLOSE|NODE_OPTIONS|NODE_PATH|RUBYOPT|RUBYLIB|(?:GIT|LD|DYLD)_\w+|PYTHON\w+|PERL5\w+|\w*ASKPASS)$/;

/** An assignment word that gives such a variable a value computed from an expansion or its old value (`+=`). */
function setsCommandVariable(word: string): boolean {
  const assignment = /^(\w+)(\+?)=(.*)$/s.exec(word);
  return (
    assignment !== null &&
    COMMAND_VARIABLE.test(assignment[1]!) &&
    (assignment[2] === '+' || /[$\x60]/.test(assignment[3]!))
  );
}

/** Builtins whose `NAME=value` arguments assign. */
const DECLARERS = new Set([
  'declare',
  'export',
  'float',
  'integer',
  'local',
  'private',
  'readonly',
  'typeset',
]);

/** Whether a builtin stores input it reads, or a loop its list, into such a variable. */
function readsIntoCommandVariable(
  program: string,
  args: readonly string[],
): boolean {
  const names = (list: readonly string[]): boolean =>
    list.some((word) => COMMAND_VARIABLE.test(word.split('?')[0]!));
  switch (program) {
    case 'for':
    case 'foreach':
    case 'select':
      return names(args.slice(0, 1));
    case 'getopts':
    case 'read':
    case 'vared':
    case 'zparseopts':
      return names(args);
    case 'print':
    case 'printf':
      return args.includes('-v') && names(args);
    case 'set':
      return (args.includes('-A') || args.includes('+A')) && names(args);
    default:
      return false;
  }
}

/** awk and its kin, whose program can run commands (`system()`, a pipe). */
const AWKS = new Set(['awk', 'gawk', 'mawk', 'nawk']);

/**
 * Whether an awk command may run a command or load code: a program file or library
 * (`-f`, `-E`, `-i`, `-l`), or program text with `system(`, a pipe, `@` (a
 * directive or an indirect call), or a shell expansion awk has no syntax for.
 */
function awkRuns(args: readonly string[]): boolean {
  const programs: string[] = [];
  let i = 0;
  for (; i < args.length; i += 1) {
    const word = args[i]!;
    if (word === '--') {
      i += 1;
      break;
    }
    if (!word.startsWith('-') || word === '-') {
      break;
    }
    if (word.startsWith('--')) {
      const [name = '', inline] = word.split(/=(.*)/s);
      if (['--file', '--exec', '--include', '--load'].includes(name)) {
        return true;
      }
      if (['--source', '--assign', '--field-separator'].includes(name)) {
        const value = inline ?? args[++i];
        if (name === '--source') {
          programs.push(value ?? '');
        }
      }
      continue;
    }
    for (let at = 1; at < word.length; at += 1) {
      const flag = word[at]!;
      if ('fEil'.includes(flag)) {
        return true;
      }
      if ('eFv'.includes(flag)) {
        const value = word.slice(at + 1) || args[++i];
        if (flag === 'e') {
          programs.push(value ?? '');
        }
        break;
      }
    }
  }
  if (programs.length === 0) {
    programs.push(args[i] ?? '');
  }
  return programs.some(awkProgramRuns);
}

/** Read an awk program past its strings, regular expressions and comments. */
function awkProgramRuns(program: string): boolean {
  if (/[\x60]|\$\{/.test(program)) {
    return true;
  }
  let code = '';
  let operand = true;
  for (let i = 0; i < program.length; i += 1) {
    const ch = program[i]!;
    if (ch === '"' || (ch === '/' && operand)) {
      const end = awkLiteralEnd(program, i);
      if (end === -1) {
        return true;
      }
      code += ' 0 ';
      operand = false;
      i = end;
    } else if (ch === '#') {
      const end = program.indexOf('\n', i);
      i = end === -1 ? program.length : end - 1;
    } else {
      code += ch;
      if (!/\s/.test(ch) || ch === '\n') {
        operand = '(,{;~!&|\n'.includes(ch);
      }
    }
  }
  return /system\s*\(|@/.test(code) || /(?:^|[^|])\|(?!\|)/.test(code);
}

/** Where the string or regular expression opened at `start` closes, or -1. */
function awkLiteralEnd(program: string, start: number): number {
  const close = program[start]!;
  let bracket = -1;
  for (let i = start + 1; i < program.length; i += 1) {
    const ch = program[i]!;
    if (ch === '\\') {
      i += 1;
    } else if (ch === '\n') {
      return -1;
    } else if (bracket !== -1) {
      const first = program[bracket + 1] === '^' ? bracket + 2 : bracket + 1;
      if (ch === ']' && i > first) {
        bracket = -1;
      }
    } else if (close === '/' && ch === '[') {
      bracket = i;
    } else if (ch === close) {
      return i;
    }
  }
  return -1;
}

/** `find`'s actions that run the command after them, up to `;` or `+`. */
const FIND_RUNS = new Set(['-exec', '-execdir', '-ok', '-okdir']);
const FIND_ENDS = new Set([';', '\\;', '+']);

/** Words that open a compound command or negate one; the command follows them. */
const COMMAND_OPENERS = new Set([
  '{',
  '!',
  'if',
  'then',
  'else',
  'elif',
  'do',
  'while',
  'until',
]);

/** Words that close a compound command and run nothing. */
const COMMAND_CLOSERS = new Set(['}', 'fi', 'done', 'esac', ']]']);

/** Programs whose name is punctuation (`[ -f x ]`). */
const PUNCTUATION_PROGRAMS = new Set(['[', '[[']);

/** How deep `sh -c`, `eval` and wrappers are followed before the line counts as unreadable. */
const MAX_NESTING = 8;

/** Every command a line runs, as far as a reading of its words goes. */
export interface CommandReading {
  /** Each command as a rule reads it: assignments dropped, the program by its own name, the wrapper's own line and the command it runs both. */
  commands: string[];
  /** A command whose program its words do not name: `$CMD`, a substitution, a glob. */
  unnamed: boolean;
  /** Code no reading follows: a script file, an interpreter, a line the parser could not follow (`ParsedLine.unfollowed`). */
  hidden: boolean;
  /** The command lines run inside this one (`sh -c`, `eval`, a substitution), for checks that read a whole line. */
  lines: string[];
}

/** Read every command a line runs, through wrappers, `sh -c` and substitutions; never runs anything. */
export function readCommandLine(line: string): CommandReading {
  const reading: CommandReading = {
    commands: [],
    unnamed: false,
    hidden: false,
    lines: [],
  };
  readLine(line, reading, 0, new Map());
  return reading;
}

function readLine(
  line: string,
  reading: CommandReading,
  depth: number,
  held: HeldWords,
): void {
  if (depth > MAX_NESTING) {
    reading.unnamed = true;
    return;
  }
  const parsed = parseCommandLine(line);
  if (parsed.unfollowed) {
    reading.hidden = true;
  }
  for (const match of line.matchAll(/\$\{(\w+):{0,2}=/g)) {
    if (COMMAND_VARIABLE.test(match[1]!)) {
      reading.hidden = true;
    }
  }
  for (const words of parsed.commands) {
    readWords(words, reading, depth);
  }
  const asRun = parseCommandLine(line, held);
  for (const words of asRun.split ? asRun.commands : []) {
    if (words[0] !== 'eval') {
      readWords(words, reading, depth);
    }
  }
  for (const match of line.matchAll(/[$<>=]\(([^()]*)\)|\x60([^\x60]*)\x60/g)) {
    const inner = match[1] ?? match[2] ?? '';
    reading.lines.push(inner);
    readLine(inner, reading, depth + 1, held);
  }
}

/** A line a program parses again (`sh -c`, `eval`, `env -S`), where an expansion may carry code of its own. */
function readNested(
  line: string,
  reading: CommandReading,
  depth: number,
): void {
  if (/[$\x60]/.test(line)) {
    reading.hidden = true;
  }
  reading.lines.push(line);
  readLine(line, reading, depth + 1, new Map());
}

function readWords(
  words: readonly string[],
  reading: CommandReading,
  depth: number,
): void {
  if (depth > MAX_NESTING) {
    reading.unnamed = true;
    return;
  }
  let start = 0;
  let assignsExpansion = false;
  while (start < words.length) {
    const word = words[start]!;
    const bare = word.replace(/^\(+/, '');
    if (/^\w+\+?=/.test(word) || bare === '' || COMMAND_OPENERS.has(bare)) {
      assignsExpansion ||= /^\w+\+?=.*[$\x60]/s.test(word);
      if (setsCommandVariable(word)) {
        reading.hidden = true;
      }
      start += 1;
    } else {
      break;
    }
  }
  if (start >= words.length || COMMAND_CLOSERS.has(words[start]!)) {
    return;
  }
  if (assignsExpansion) {
    reading.hidden = true;
  }
  const program = programName(words[start]!);
  if (program === null) {
    reading.unnamed = true;
    return;
  }
  const args = words.slice(start + 1);
  reading.commands.push([program, ...args].join(' '));
  if (SHELLS.has(program)) {
    const inner = shellCommandArg(args);
    if (inner === null) {
      reading.hidden = true;
    } else {
      readNested(inner, reading, depth);
    }
  } else if (program === 'eval') {
    readNested(args.join(' '), reading, depth);
  } else if (program === 'find') {
    readFindActions(args, reading, depth);
  } else if (program === 'git') {
    readGitOptions(args, reading);
  } else if (AWKS.has(program)) {
    if (awkRuns(args)) {
      reading.hidden = true;
    }
  } else if (DECLARERS.has(program)) {
    if (args.some(setsCommandVariable)) {
      reading.hidden = true;
    }
  } else if (readsIntoCommandVariable(program, args)) {
    reading.hidden = true;
  } else if (program === 'trap') {
    const action = args[0] === '--' ? args[1] : args[0];
    if (action !== undefined && action !== '' && !action.startsWith('-')) {
      readNested(action, reading, depth);
    }
  } else if (SCRIPT_RUNNERS.has(program)) {
    reading.hidden = true;
  } else {
    const syntax = WRAPPERS.get(program);
    if (syntax !== undefined) {
      readWrapped(program, args, syntax, reading, depth);
    }
  }
}

/**
 * The program a command's first word runs, by its own name in lower case (macOS
 * finds `TOUCH` as `touch`) — or null when the word does not name one: an
 * expansion, a substitution, a glob.
 */
function programName(word: string): string | null {
  const name = word.replace(/\\/g, '').replace(/^\(+/, '').replace(/\)+$/, '');
  if (PUNCTUATION_PROGRAMS.has(name)) {
    return name;
  }
  const base = name.slice(name.lastIndexOf('/') + 1);
  return base === '' || /[$\x60*?[\]{}()<>=|;&!]/.test(base)
    ? null
    : base.toLowerCase();
}

/** The line a shell's `-c` runs, or null when it runs a script file or its input. */
function shellCommandArg(args: readonly string[]): string | null {
  let runsLine = false;
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i]!;
    if (word === '--') {
      return runsLine ? (args[i + 1] ?? null) : null;
    }
    if (/^[-+]-/.test(word)) {
      if (word === '--rcfile' || word === '--init-file') {
        i += 1;
      }
    } else if (/^[-+][A-Za-z]+$/.test(word)) {
      if (word.startsWith('-') && word.includes('c')) {
        runsLine = true;
      }
      if (/[oO]/.test(word.slice(1))) {
        i += 1;
      }
    } else {
      return runsLine ? word : null;
    }
  }
  return null;
}

function readFindActions(
  args: readonly string[],
  reading: CommandReading,
  depth: number,
): void {
  for (let i = 0; i < args.length; i += 1) {
    if (!FIND_RUNS.has(args[i]!)) {
      continue;
    }
    const end = args.findIndex((word, at) => at > i && FIND_ENDS.has(word));
    const stop = end === -1 ? args.length : end;
    readWords(args.slice(i + 1, stop), reading, depth + 1);
    i = stop;
  }
}

/** Read past a wrapper's options to the command it runs (`env -S`'s value is a line of its own). */
function readWrapped(
  program: string,
  args: readonly string[],
  syntax: WrapperSyntax,
  reading: CommandReading,
  depth: number,
): void {
  let split: string | null = null;
  let operands = syntax.operands ?? 0;
  let i = 0;
  for (; i < args.length; i += 1) {
    const word = args[i]!;
    if (word === '--') {
      i += 1;
      break;
    }
    if (word === '-') {
      continue;
    }
    if (syntax.words?.includes(word) === true) {
      i += 1;
      continue;
    }
    if (word.startsWith('--')) {
      const [name = '', value] = word.split(/=(.*)/s);
      const taken =
        value ?? (syntax.long?.includes(name) ? args[++i] : undefined);
      if (name === '--split-string' && taken !== undefined) {
        split = taken;
      }
      continue;
    }
    if (word.startsWith('-') && word.length > 1) {
      for (let at = 1; at < word.length; at += 1) {
        const flag = word[at]!;
        if (syntax.runsNothing?.includes(flag) === true) {
          return;
        }
        if (syntax.valued.includes(flag)) {
          const value = word.slice(at + 1) || args[++i];
          if (program === 'env' && flag === 'S' && value !== undefined) {
            split = value;
          }
          break;
        }
      }
      continue;
    }
    if (operands > 0) {
      operands -= 1;
      continue;
    }
    break;
  }
  const rest = args.slice(i);
  if (split !== null) {
    readNested([split, ...rest].join(' '), reading, depth);
  } else {
    readWords(rest, reading, depth + 1);
  }
}

/**
 * The line as one plain command — no operator, nothing a plain reading
 * cannot follow, no leading assignment — or null.
 */
function plainCommand(command: string): string | null {
  const parsed = parseCommandLine(command);
  const [only] = parsed.commands;
  if (
    parsed.opaque ||
    parsed.commands.length !== 1 ||
    only === undefined ||
    /^\w+=/.test(only[0] ?? '')
  ) {
    return null;
  }
  return only.join(' ');
}

/**
 * The line with every quoted string emptied, so an operator inside one is
 * not read as one.
 */
export function unquoted(command: string): string {
  return command.replace(/'[^']*'|"[^"]*"/g, "''");
}

/**
 * Whether a program runs code its words leave open — a shell, an
 * interpreter, a wrapper running the command after it — so a prefix that
 * names it would let any command run.
 */
function runsOtherCode(program: string): boolean {
  const name = program.slice(program.lastIndexOf('/') + 1);
  return (
    SHELLS.has(name) ||
    SCRIPT_RUNNERS.has(name) ||
    WRAPPERS.has(name) ||
    name === 'eval' ||
    name === 'find'
  );
}

/**
 * The prefix "Allow commands starting with …" grants: the program and, when
 * the next word reads as a subcommand (`git status`, `pnpm test`), that too.
 * Null for a line a prefix cannot stand for — several commands, a
 * redirection, a substitution, a program that runs other code.
 */
export function commandGrantPrefix(command: string): string | null {
  const plain = plainCommand(command);
  if (plain === null) {
    return null;
  }
  const [program, next] = plain.split(' ');
  if (program === undefined || program === '' || runsOtherCode(program)) {
    return null;
  }
  return next !== undefined && /^[a-z][a-z0-9:_-]*$/i.test(next)
    ? `${program} ${next}`
    : program;
}

/** Whether a granted prefix lets this command run: a plain command that starts with it and runs no other code. */
export function commandGranted(prefix: string, command: string): boolean {
  const plain = plainCommand(command);
  return (
    plain !== null &&
    !runsOtherCode(plain.split(' ')[0] ?? '') &&
    (plain === prefix || plain.startsWith(`${prefix} `))
  );
}

export const COMMAND_GRANT_OPTION = 'geniro:command-prefix';

/** The card's "in this chat" answer for a script's command; none for a line no prefix stands for. */
export function commandGrantOptions(command: string): ApprovalOption[] {
  const prefix = commandGrantPrefix(command);
  return prefix === null
    ? []
    : [
        {
          id: COMMAND_GRANT_OPTION,
          label: `Allow commands starting with "${prefix}" in this chat`,
          allow: true,
          scope: 'session',
        },
      ];
}

function actionLabel(action: ScriptAction): string {
  switch (action.class) {
    case 'read':
      return `reading ${action.path}`;
    case 'command':
      return `the command \`${action.command}\``;
    case 'mcp':
      return `mcp.${action.server}.${action.tool}`;
    case 'edit':
      return `${action.write ? 'writing' : 'editing'} ${action.path}`;
  }
}

export const EDIT_GRANT_OPTION = 'geniro:edits-in-folder';

/**
 * The card's "in this chat" answer for a script's file change: every change
 * inside the turn's own folder, the place the grant names; none for a file
 * outside it.
 */
export function editGrantOptions(
  action: Extract<ScriptAction, { class: 'edit' }>,
): ApprovalOption[] {
  return editInFolder(action) && !editsProtectedPath(action)
    ? [
        {
          id: EDIT_GRANT_OPTION,
          label: `Allow edits in ${basename(action.folder)} in this chat`,
          allow: true,
          scope: 'session',
        },
      ]
    : [];
}
