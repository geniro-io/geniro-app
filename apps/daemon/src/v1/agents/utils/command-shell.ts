import { existsSync } from 'node:fs';

/**
 * zsh where the Mac has it, so an agent's command line reads the user's
 * `~/.zshenv` and the kill guard every child gets (`ZDOTDIR`) reaches its
 * built-in `kill`; `/bin/sh` reads neither.
 */
export function pickCommandShell(
  exists: (path: string) => boolean = existsSync,
): string {
  return exists('/bin/zsh') ? '/bin/zsh' : '/bin/sh';
}

/** What a command line an agent wrote runs under: `sh.run`'s and a monitor's. */
export const COMMAND_SHELL = pickCommandShell();

const ZSH_WORDS_AS_SH =
  '\\builtin setopt sh_word_split no_nomatch no_bad_pattern no_multios; ';

/**
 * An agent's line with zsh told to read its unquoted words as sh does: a glob
 * that matches nothing stays as written, and an expansion is split into words.
 * `no_multios` belongs to the split: with it on, `> $file` writes a file per
 * word. The line sets them itself, once the start-up files have run: as
 * `zsh -o` they would also reach the user's `~/.zshenv` and break a `PATH`
 * folder with a space in the kill guard's.
 */
export function commandShellLine(line: string, shell = COMMAND_SHELL): string {
  return shell.endsWith('zsh') ? `${ZSH_WORDS_AS_SH}${line}` : line;
}

/** A process's argv with its command line as the agent wrote it, for a reader. */
export function asAgentWrote(args: string): string {
  return args.replace(ZSH_WORDS_AS_SH, '');
}

/** What a model reads about the shell its line runs under. */
export const COMMAND_SHELL_TEXT =
  "`/bin/zsh` (`/bin/sh` where there is none), which reads the user's `~/.zshenv`. Unquoted words are read as in sh: a glob " +
  'that matches nothing stays as written, and `$var` is split into words, so quote a path; `cmd > a > b` fills only `b`. The rest is zsh: a pattern held in ' +
  "`$var` is not expanded, arrays start at 1, and `status` and `path` are zsh's own variables; run a bash script as `bash -c '…'`";
