#!/usr/bin/env node
// Refuses a beta while develop lacks the newest stable release (its back-merge
// is not merged yet): betas would keep counting from the old stable.
//   node scripts/release/guard-beta.mjs [back-merge PR number]
import { isAncestor, runAsScript, STABLE_TAG, tags } from './git.mjs';

/** Null when HEAD may publish a beta, else the reason it may not. */
export function betaRefusal(cwd, backMergePr = null) {
  const latest = tags(cwd, STABLE_TAG)[0];
  if (latest === undefined || isAncestor(cwd, latest, 'HEAD')) {
    return null;
  }
  const pr = backMergePr ? `merge PR #${backMergePr}` : `merge back-merge/${latest} into develop`;
  return `main has release ${latest} that develop has not merged back: ${pr} (with "Create a merge commit"), then push again.`;
}

runAsScript(import.meta, ([pr]) => {
  const refusal = betaRefusal(process.cwd(), pr || null);
  if (refusal !== null) {
    throw new Error(refusal);
  }
  console.log('develop holds the latest stable release.');
});
