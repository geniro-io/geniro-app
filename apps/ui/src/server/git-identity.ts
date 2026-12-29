import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 10_000;
/** git's own exit code for a commit it cannot sign with a name and an email. */
const GIT_FATAL = 128;

/**
 * Whether git here has no name and email to commit with. Asked of git itself,
 * told not to make them up from the machine's name; false when it cannot say.
 */
export async function gitIdentityMissing(
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  try {
    await execFileAsync(
      'git',
      ['-c', 'user.useConfigOnly=true', 'var', 'GIT_COMMITTER_IDENT'],
      { cwd: env.HOME ?? homedir(), env, timeout: GIT_TIMEOUT_MS },
    );
    return false;
  } catch (error) {
    return (error as { code?: unknown }).code === GIT_FATAL;
  }
}
