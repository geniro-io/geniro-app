import type { ChildProcess, execFile } from 'node:child_process';

/** An adapter given none forks the installed CLI, which outlasts a test's limit on a loaded Mac; null stdout is a CLI that is not there. */
export function execFileAnswering(
  stdout: () => string | null,
): typeof execFile {
  return ((
    _command: string,
    _args: readonly string[] | undefined,
    _options: unknown,
    callback: (error: Error | null, stdout: string, stderr: string) => void,
  ) => {
    const out = stdout();
    callback(out === null ? new Error('spawn ENOENT') : null, out ?? '', '');
    return {} as ChildProcess;
  }) as unknown as typeof execFile;
}
