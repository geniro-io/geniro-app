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

/** What was checked: the note, and whether the merge shape applied. */
export function stableChecks(cwd, developRef) {
  return {
    mergeShape: developRef !== null && refExists(cwd, developRef),
  };
}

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
      `no release note was added since ${previous ?? 'the first commit'}: add a changelog/releases/<YYYY-MM-DD>/notes.md on the branch being released — through a PR into develop for a stable, on the hotfix branch itself for a hotfix (pnpm changelog:changes lists what it covers).`,
    );
  }
  if (stableChecks(cwd, developRef).mergeShape) {
    const parents = git(cwd, ['rev-list', '--parents', '-n', '1', 'HEAD']).split(' ').length - 1;
    if (parents < 2) {
      problems.push(
        'HEAD is not a merge commit: develop (or a hotfix branch) must be merged into main with "Create a merge commit", never squashed or rebased. Revert it and merge again.',
      );
    }
  }
  return problems;
}

/** The line a passing run prints, naming only what it checked. */
export function passedLine(mergeShape) {
  return mergeShape
    ? 'A new release note since the last stable, merged as a merge commit: this may be released.'
    : 'A new release note since the last stable. The merge shape was not checked (notes only, or no develop branch yet).';
}

runAsScript(import.meta, ([arg = 'origin/develop']) => {
  const developRef = arg === '--notes-only' ? null : arg;
  const problems = stableRefusals(process.cwd(), developRef);
  if (problems.length > 0) {
    throw new Error(problems.join('\n'));
  }
  console.log(passedLine(stableChecks(process.cwd(), developRef).mergeShape));
});
