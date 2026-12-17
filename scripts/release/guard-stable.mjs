#!/usr/bin/env node
// Checks a push to main before a stable is tagged:
//   1. note gate — a changelog/releases/<date>/notes.md was added since the
//      previous stable tag;
//   2. merge shape — once develop exists, HEAD is a merge commit: develop (or a
//      hotfix branch) was merged, not squashed or rebased, so every beta tag it
//      carries stays in main's history.
//   node scripts/release/guard-stable.mjs [develop ref]   both checks, on main
//   node scripts/release/guard-stable.mjs --notes-only    the note gate, on a PR into main
import { git, refExists, runAsScript } from './git.mjs';
import { newestStableTag } from './stable-tag.mjs';

const NOTE = /^changelog\/releases\/[^/]+\/notes\.md$/;

/** Every reason HEAD may not be released as a stable; empty when it may. `developRef` null checks the note alone. */
export function stableRefusals(cwd, developRef = 'origin/develop') {
  const problems = [];
  const previous = newestStableTag(cwd, 'HEAD');
  const added = git(cwd, [
    'diff',
    '--name-only',
    '--diff-filter=A',
    previous === null ? git(cwd, ['hash-object', '-t', 'tree', '/dev/null']) : previous,
    'HEAD',
    '--',
    'changelog/releases',
  ])
    .split('\n')
    .filter((path) => NOTE.test(path));
  if (added.length === 0) {
    problems.push(
      `no release note was added since ${previous ?? 'the first commit'}: merge a changelog/releases/<YYYY-MM-DD>/notes.md into develop first (pnpm changelog:changes lists what it covers).`,
    );
  }
  if (developRef !== null && refExists(cwd, developRef)) {
    const parents = git(cwd, ['rev-list', '--parents', '-n', '1', 'HEAD']).split(' ').length - 1;
    if (parents < 2) {
      problems.push(
        'HEAD is not a merge commit: develop (or a hotfix branch) must be merged into main with "Create a merge commit", never squashed or rebased. Revert it and merge again.',
      );
    }
  }
  return problems;
}

runAsScript(import.meta, ([arg = 'origin/develop']) => {
  const problems = stableRefusals(
    process.cwd(),
    arg === '--notes-only' ? null : arg,
  );
  if (problems.length > 0) {
    throw new Error(problems.join('\n'));
  }
  console.log('main may be released: a new note, merged as a merge commit.');
});
