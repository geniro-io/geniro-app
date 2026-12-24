import { randomUUID } from 'node:crypto';

/** Passes on what follows `mark`, and nothing that came before it. */
function afterMark(mark: string, onData: (chunk: string) => void) {
  let held = '';
  let open = false;
  return {
    isOpen: () => open,
    push: (chunk: string): void => {
      if (open) {
        onData(chunk);
        return;
      }
      held += chunk;
      const at = held.indexOf(mark);
      if (at === -1) {
        held = held.slice(1 - mark.length);
        return;
      }
      open = true;
      const rest = held.slice(at + mark.length);
      if (rest !== '') {
        onData(rest);
      }
    },
  };
}

/**
 * How `shell` runs a command line without what its start-up files print, which
 * is no event of the command: the arguments to spawn it with, and the gates its
 * stdout and stderr go through.
 *
 * zsh reads `.zshenv` before anything, so the line it gets prints a mark on
 * each pipe and then evaluates the command; a mark of the command's own string
 * would be lost with a syntax error, which zsh finds before it runs any of it.
 * `builtin` steps past a start-up file's function of the same name. `/bin/sh`
 * reads no start-up file, so it gets the command as it is.
 */
export function gateStartupOutput(
  shell: string,
  commandLine: string,
  onData: (chunk: string) => void,
) {
  if (!shell.endsWith('zsh')) {
    return {
      args: ['-c', commandLine],
      stdout: onData,
      stderr: onData,
      started: (): boolean => true,
    };
  }
  const nonce = randomUUID();
  const stdout = afterMark(`\x1estart-out-${nonce}\x1e`, onData);
  const stderr = afterMark(`\x1estart-err-${nonce}\x1e`, onData);
  // stderr first, so a start-up file that joins the two pipes leaves its mark
  // ahead of stdout's.
  const wrapper = `\\builtin printf '\\036start-err-${nonce}\\036' >&2; \\builtin printf '\\036start-out-${nonce}\\036'; \\builtin eval "\\\\builtin set --; $1"`;
  return {
    args: ['-c', wrapper, shell, commandLine],
    stdout: stdout.push,
    stderr: stderr.push,
    started: (): boolean => stdout.isOpen() || stderr.isOpen(),
  };
}
