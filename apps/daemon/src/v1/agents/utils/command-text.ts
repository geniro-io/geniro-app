import { basename } from 'node:path';

import { redactSecrets } from '../../diagnostics/utils/redact';

/**
 * A shell word `NAME=value` wherever a word starts — in front of a command,
 * after `&&` / `;` / `|`, behind `env` or `export` — with its whole value: quoted
 * runs, escapes, `$(…)` and backtick substitutions as one value.
 */
const ENV_ASSIGNMENT =
  /(^|[\s;&|(])([A-Za-z_][A-Za-z0-9_]*)=(?:'[^']*'|"(?:[^"\\]|\\.)*"|`[^`]*`|\$\([^)]*\)|\\.|[^\s'"`\\;&|()])*/g;

/** An HTTP auth scheme's credential (`Authorization: Bearer ghp_…`). */
const AUTH_SCHEME_CREDENTIAL =
  /\b(Authorization:\s*[A-Za-z][\w-]*|Bearer)\s+[^\s'"`\\;&|()]+/gi;

/** A URL's userinfo password (`postgres://qa:secret@host`). */
const URL_PASSWORD = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"`]+:)[^\s@/'"`]+@/gi;

/**
 * A command line as it may be shown off its own conversation — to another
 * agent's provider, or on a card: every env assignment's value, an auth
 * header's credential and a URL's password as `…`, then registered secrets
 * masked. Those are where an unregistered token sits (`GITHUB_TOKEN=… pnpm
 * dev`); the name, scheme or user still says what was set. They go first, so
 * a mask's own words are never cut as a value.
 */
export function maskedCommand(command: string): string {
  return redactSecrets(
    command
      .replace(ENV_ASSIGNMENT, '$1$2=…')
      .replace(AUTH_SCHEME_CREDENTIAL, '$1 …')
      .replace(URL_PASSWORD, '$1…@'),
  );
}

/**
 * The executable a command line runs, alone — what a log line or a prompt may
 * name of a process-table argv, which can carry a credential no one typed.
 */
export function executableOf(command: string): string {
  return basename(command.split(/\s+/)[0] ?? '') || '?';
}

/**
 * How much of each command a call left running its caller is shown — enough
 * to recognise `pnpm dev:web` behind its `cd` prefix, short enough that a
 * fan-out of servers cannot swamp the result text it sits beside.
 */
export const LEFT_RUNNING_COMMAND_MAX = 160;

/**
 * A command a callee left running, as its caller is shown it — on one line,
 * capped and masked ({@link maskedCommand}), for a reader outside the
 * conversation that ran it: a caller, or the agent told after a restart.
 */
export function quotedCommand(command: string): string {
  return flattenText(maskedCommand(command), LEFT_RUNNING_COMMAND_MAX);
}

/**
 * Collapse free-form member text to a single line, capped at `max` characters
 * with a trailing ellipsis when longer. Every caller-facing surface embeds it
 * inline, where a newline or a runaway length would corrupt the surrounding
 * structure (a tool description, a system-prompt block, a call result's
 * note). Empty/absent → ''.
 */
export function flattenText(
  text: string | undefined | null,
  max: number,
): string {
  if (!text) {
    return '';
  }
  const flat = text.replaceAll(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}
