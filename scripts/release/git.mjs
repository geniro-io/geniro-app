import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compareVersions } from '../../apps/ui/src/shared/version.ts';

export const STABLE_TAG = /^v\d+\.\d+\.\d+$/;
export const BETA_TAG = /^v\d+\.\d+\.\d+-beta\.\d+$/;

/** One git command's output, trimmed; throws with git's own words on failure. */
export function git(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** Whether git answers yes (exit 0) or no (exit 1); anything else throws. */
export function gitYes(cwd, args) {
  try {
    execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
    return true;
  } catch (err) {
    if (err.status === 1) {
      return false;
    }
    throw err;
  }
}

/** Tags of one shape, newest version first; `merged` keeps only those reachable from that ref. */
export function tags(cwd, shape, merged = null) {
  const args = ['tag', '--list', 'v*'];
  if (merged !== null) {
    args.push('--merged', merged);
  }
  return git(cwd, args)
    .split('\n')
    .map((tag) => tag.trim())
    .filter((tag) => shape.test(tag))
    .sort((a, b) => compareVersions(b, a));
}

export function refExists(cwd, ref) {
  return gitYes(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
}

export function isAncestor(cwd, ancestor, ref) {
  return gitYes(cwd, ['merge-base', '--is-ancestor', ancestor, ref]);
}

/** Run `main` when the module is the script node was started with. */
export function runAsScript(meta, main) {
  if (process.argv[1] && fileURLToPath(meta.url) === resolve(process.argv[1])) {
    try {
      main(process.argv.slice(2));
    } catch (err) {
      console.error(`::error::${err.message}`);
      process.exit(1);
    }
  }
}
