import { spawn } from 'node:child_process';

import { gitFailureLine } from '../git-failure';

/** A checkout or a bundle of a large repository. */
const GIT_TIMEOUT_MS = 10 * 60_000;
const MAX_ANSWER_BYTES = 256 * 1024 * 1024;

/** The commits made here that nobody but Geniro reads. */
export const OWN_NAME: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'Geniro',
  GIT_AUTHOR_EMAIL: 'geniro@localhost',
  GIT_COMMITTER_NAME: 'Geniro',
  GIT_COMMITTER_EMAIL: 'geniro@localhost',
};

export interface GitCall {
  cwd: string;
  config?: readonly string[];
  env?: Readonly<Record<string, string>>;
  input?: string;
  timeoutMs?: number;
  /** Exit codes that are an answer rather than a failure. */
  answers?: readonly number[];
}

export class GitError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
  ) {
    super(message);
  }
}

/** One git command; its answer, or git's own line on why it failed. */
export function runGit(
  args: readonly string[],
  { cwd, config = [], env, input, timeoutMs, answers = [0] }: GitCall,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...config, ...args], {
      cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: timeoutMs ?? GIT_TIMEOUT_MS,
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let said = '';
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_ANSWER_BYTES) {
        child.kill();
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      said = (said + chunk).slice(-8_000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== null && answers.includes(code)) {
        resolve(Buffer.concat(chunks).toString('utf8'));
        return;
      }
      const error = Object.assign(new Error(), { stderr: said });
      const fallback =
        code === null
          ? `git ${args[0]} took too long`
          : `git ${args[0]} exited ${code}`;
      reject(new GitError(gitFailureLine(error, fallback), code));
    });
    // A git that ends before it read everything answers with its exit code.
    child.stdin.on('error', () => undefined);
    child.stdin.end(input ?? '');
  });
}

/** The answer in one line, or null when there is none. */
export async function askGit(
  args: readonly string[],
  call: GitCall,
): Promise<string | null> {
  const said = await runGit(args, call).catch(() => '');
  return said.trim() === '' ? null : said.trim();
}

export function splitZ(listing: string): string[] {
  return listing.split('\0').filter((entry) => entry !== '');
}
