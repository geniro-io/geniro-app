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
    rules.deny.some((rule) => rule.kind === 'command')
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
    return (
      !hasShellOperators(action.command) &&
      commandMatches(rule, action.command.trim())
    );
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
      return command === rule.command;
    case 'prefix':
      return command === rule.command || command.startsWith(`${rule.command} `);
    case 'wildcard':
      return wildcardRegExp(rule.pattern).test(command);
  }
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

/** Characters that make one line several commands or a redirection, read outside quotes. */
const SHELL_OPERATORS = /[;&|<>\n]/;

/**
 * What expands or escapes even inside double quotes — a substitution, an
 * expansion, a backslash — so a line holding one is never read as plain.
 */
const SHELL_EXPANSIONS = /`|\$[({]|[<>]\(|\\/;

/** Commands a line can hide another command inside, run by name. */
const COMMAND_RUNNERS =
  /(^|[\s;&|(])(eval|exec|xargs|(?:ba|z|da|k)?sh\s+-c|source|\.)(\s|$)/;

/** Whether a command line is more than one plain command. */
export function hasShellOperators(command: string): boolean {
  return (
    SHELL_EXPANSIONS.test(command) || SHELL_OPERATORS.test(unquoted(command))
  );
}

/**
 * Whether a line can run a command no rule can read off it: a substitution,
 * or a command run by another (`eval`, `sh -c`, `xargs`).
 */
function hidesCommands(command: string): boolean {
  return (
    /`|\$\(|[<>]\(/.test(command) || COMMAND_RUNNERS.test(unquoted(command))
  );
}

/** Each command of a compound line, split on its operators, and the commands inside its substitutions. */
export function simpleCommandsOf(command: string): string[] {
  const inner = [...command.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)].map(
    (match) => match[1] ?? match[2] ?? '',
  );
  return [command, ...inner]
    .flatMap((line) => line.split(/;|&&|\|\||\||&|\n/))
    .map((part) =>
      part
        .trim()
        .replace(/^[({]\s*/, '')
        .replace(/\s*[)}]$/, '')
        .replace(/^(?:\w+=\S*\s+)+/, ''),
    )
    .filter((part) => part !== '');
}

/**
 * The line with every quoted string emptied, so an operator inside one is
 * not read as one. Only for a line with no backslash: an escaped quote would
 * end a quoted string early.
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
  const line = command.trim();
  if (line === '' || hasShellOperators(line)) {
    return null;
  }
  const [program, next] = line.split(/\s+/);
  if (program === undefined || /^\w+=/.test(program)) {
    return null;
  }
  return next !== undefined && /^[a-z][a-z0-9:_-]*$/i.test(next)
    ? `${program} ${next}`
    : program;
}

/** Whether a granted prefix lets this command run: a plain command that starts with it. */
export function commandGranted(prefix: string, command: string): boolean {
  const line = command.trim();
  return (
    !hasShellOperators(line) &&
    (line === prefix || line.startsWith(`${prefix} `))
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
          label: `Allow commands starting with \`${prefix}\` in this chat`,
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
