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
