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
 * The arguments that run `commandLine` under `shell` without what its start-up
 * files print, and the gates its pipes go through. zsh finds a syntax error
 * before it runs anything, so the marks leave from a wrapper that `eval`s the line.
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
