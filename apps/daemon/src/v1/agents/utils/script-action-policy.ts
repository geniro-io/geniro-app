import { isAbsolute, relative, sep } from 'node:path';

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
  | { class: 'read'; path: string }
  | { class: 'command'; command: string; cwd: string }
  | { class: 'mcp'; toolName: string; server: string; tool: string };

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
  /** Commands only: what the CLI's hooks said. */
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
      return ruled === 'ask' ? { kind: 'card' } : { kind: 'allow' };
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
  }
}

function decideCommand(
  input: ScriptPolicyInput,
  ruled: 'ask' | 'allow' | null,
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
  if (input.hook?.kind === 'ask' || ruled === 'ask') {
    return { kind: 'card' };
  }
  if (input.mode === 'auto' || input.granted || ruled === 'allow') {
    return { kind: 'allow' };
  }
  return { kind: 'card' };
}

/** How the CLI's own rules read for one call: deny over ask over allow. */
export function ruleVerdict(
  rules: ScriptPermissionRules,
  action: ScriptAction,
): 'deny' | 'ask' | 'allow' | null {
  if (rules.deny.some((rule) => matchesGenerously(rule, action))) {
    return 'deny';
  }
  if (
    action.class === 'command' &&
    hidesCommands(action.command) &&
    [...rules.deny, ...rules.ask].some((rule) => rule.kind === 'command')
  ) {
    return 'ask';
  }
  if (rules.ask.some((rule) => matchesGenerously(rule, action))) {
    return 'ask';
  }
  if (rules.allow.some((rule) => matchesStrictly(rule, action))) {
    return 'allow';
  }
  return null;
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
  return rules.deny.some((rule) => matchesGenerously(rule, action));
}

/**
 * A rule that refuses or asks reaches a command if it reaches the whole of it
 * or any one command of a compound line, so `ls && rm -rf x` meets a deny of
 * `rm`.
 */
function matchesGenerously(
  rule: ScriptPermissionRule,
  action: ScriptAction,
): boolean {
  if (action.class === 'command' && rule.kind === 'command') {
    return simpleCommandsOf(action.command).some((command) =>
      commandMatches(rule, command),
    );
  }
  return matches(rule, action);
}

/**
 * A rule that lets a command run without a card reaches only a single plain
 * command: `git status; rm -rf x` is never allowed by `git status`.
 */
function matchesStrictly(
  rule: ScriptPermissionRule,
  action: ScriptAction,
): boolean {
  if (action.class === 'command' && rule.kind === 'command') {
    const plain = plainCommand(action.command);
    return plain !== null && commandMatches(rule, plain);
  }
  return matches(rule, action);
}

function matches(rule: ScriptPermissionRule, action: ScriptAction): boolean {
  switch (rule.kind) {
    case 'command':
      return false;
    case 'read':
      return action.class === 'read' && readMatches(rule, action.path);
    case 'mcp':
      return (
        action.class === 'mcp' &&
        rule.server === action.server &&
        (rule.tool === null || rule.tool === action.tool)
      );
  }
}

function commandMatches(
  rule: Extract<ScriptPermissionRule, { kind: 'command' }>,
  command: string,
): boolean {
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
      return wildcardRegExp(rule.pattern).test(command);
  }
}

/** A rule's own text with its spacing read as single spaces, as a command's words are joined. */
function words(text: string): string {
  return text.trim().split(/\s+/).join(' ');
}

function wildcardRegExp(pattern: string): RegExp {
  const body = pattern
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}$`, 's');
}

function readMatches(
  rule: Extract<ScriptPermissionRule, { kind: 'read' }>,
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

/** One command line read as words, as far as a plain reading goes. */
interface ParsedLine {
  /** Each simple command's words, quotes removed, split on the line's operators. */
  commands: string[][];
  /**
   * Something a plain reading cannot follow: an expansion or substitution, a
   * backslash, a redirection, a group, a comment, a zsh \`=(…)\` or glob
   * qualifier — the line may run a command its words do not show.
   */
  opaque: boolean;
}

const WORD_CHAR = /[A-Za-z0-9_@%+=:,./*?[\]~^!-]/;

/**
 * Programs that run another command given as their arguments or input, so a
 * rule on the program they run cannot be matched off the line.
 */
const COMMAND_RUNNERS = new Set([
  'bash',
  'builtin',
  'command',
  'dash',
  'doas',
  'env',
  'eval',
  'exec',
  'find',
  'ksh',
  'nice',
  'node',
  'nohup',
  'perl',
  'python',
  'python3',
  'ruby',
  'sh',
  'source',
  'stdbuf',
  'sudo',
  'time',
  'timeout',
  'xargs',
  'zsh',
  '.',
]);

/** Read a command line into its simple commands' words; never runs anything. */
export function parseCommandLine(line: string): ParsedLine {
  const commands: string[][] = [];
  let words: string[] = [];
  let word: string | null = null;
  let opaque = false;
  const endWord = (): void => {
    if (word !== null) {
      words.push(word);
      word = null;
    }
  };
  const endCommand = (): void => {
    endWord();
    if (words.length > 0) {
      commands.push(words);
    }
    words = [];
  };
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === "'") {
      const close = line.indexOf("'", i + 1);
      if (close === -1) {
        opaque = true;
        break;
      }
      word = (word ?? '') + line.slice(i + 1, close);
      i = close;
    } else if (ch === '"') {
      const close = line.indexOf('"', i + 1);
      const body = close === -1 ? '' : line.slice(i + 1, close);
      if (close === -1 || /[$\x60\\!]/.test(body)) {
        opaque = true;
        if (close === -1) {
          break;
        }
      }
      word = (word ?? '') + body;
      i = close;
    } else if (ch === ' ' || ch === '\t') {
      endWord();
    } else if (ch === ';' || ch === '&' || ch === '|' || ch === '\n') {
      endCommand();
    } else if (ch === '=' && word === null) {
      opaque = true;
      word = ch;
    } else if (WORD_CHAR.test(ch)) {
      word = (word ?? '') + ch;
    } else {
      opaque = true;
      word = (word ?? '') + ch;
    }
  }
  endCommand();
  return { commands, opaque };
}

/** A simple command as a rule reads it: assignments dropped, the program by its own name. */
function commandText(words: readonly string[]): string {
  const start = words.findIndex((part) => !/^\w+=/.test(part));
  if (start === -1) {
    return '';
  }
  const [program = '', ...rest] = words.slice(start);
  return [program.slice(program.lastIndexOf('/') + 1), ...rest].join(' ');
}

/** Whether a simple command runs another command a rule cannot see. */
function runsAnother(words: readonly string[]): boolean {
  const program = commandText(words).split(' ')[0] ?? '';
  return COMMAND_RUNNERS.has(program);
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

/** Whether a command line is more than one plain command. */
export function hasShellOperators(command: string): boolean {
  return plainCommand(command) === null;
}

/**
 * Whether a line can run a command no rule can read off it: anything a
 * plain reading cannot follow, or a command run by another (\`sh -c\`,
 * \`xargs\`, \`env\`, \`find -exec\`).
 */
function hidesCommands(command: string): boolean {
  const parsed = parseCommandLine(command);
  return parsed.opaque || parsed.commands.some(runsAnother);
}

/** Each simple command of a line as a rule reads it, substitutions' bodies included. */
export function simpleCommandsOf(command: string): string[] {
  const inner = [...command.matchAll(/\$\(([^()]*)\)|\x60([^\x60]*)\x60/g)].map(
    (match) => match[1] ?? match[2] ?? '',
  );
  return [command, ...inner]
    .flatMap((line) => parseCommandLine(line).commands.map(commandText))
    .filter((part) => part !== '');
}

/**
 * The line with every quoted string emptied, so an operator inside one is
 * not read as one.
 */
export function unquoted(command: string): string {
  return command.replace(/'[^']*'|"[^"]*"/g, "''");
}

/**
 * The prefix "Allow commands starting with …" grants: the program and, when
 * the next word reads as a subcommand (`git status`, `pnpm test`), that too.
 * Null for a line a prefix cannot stand for — several commands, a
 * redirection, a substitution.
 */
export function commandGrantPrefix(command: string): string | null {
  const plain = plainCommand(command);
  if (plain === null) {
    return null;
  }
  const [program, next] = plain.split(' ');
  if (program === undefined || program === '') {
    return null;
  }
  return next !== undefined && /^[a-z][a-z0-9:_-]*$/i.test(next)
    ? `${program} ${next}`
    : program;
}

/** Whether a granted prefix lets this command run: a plain command that starts with it. */
export function commandGranted(prefix: string, command: string): boolean {
  const plain = plainCommand(command);
  return plain !== null && (plain === prefix || plain.startsWith(`${prefix} `));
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
  }
}
