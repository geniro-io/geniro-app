#!/usr/bin/env node
// Which beta releases to delete so only the newest five stay. Never a stable,
// never a release whose tag is not a beta's; tags themselves are kept.
//   gh release list --json tagName,isPrerelease --limit 200 | node scripts/release/prune-betas.mjs
import { readFileSync } from 'node:fs';

import { compareVersions } from '../../apps/ui/src/shared/version.ts';
import { BETA_TAG, runAsScript } from './git.mjs';

export const BETAS_KEPT = 5;

export function betasToDelete(releases, keep = BETAS_KEPT) {
  return releases
    .filter((release) => release.isPrerelease === true && BETA_TAG.test(release.tagName))
    .map((release) => release.tagName)
    .sort((a, b) => compareVersions(b, a))
    .slice(keep);
}

runAsScript(import.meta, () => {
  const releases = JSON.parse(readFileSync(0, 'utf8'));
  for (const tag of betasToDelete(releases)) {
    console.log(tag);
  }
});
