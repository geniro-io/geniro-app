#!/usr/bin/env node
// What a stable release publishes about the betas it contains, so an app on a
// beta moves only to a stable that includes it.
//   node scripts/release/release-json.mjs vX.Y.Z > release.json
import { BETA_TAG, runAsScript, STABLE_TAG, tags } from './git.mjs';

export function releaseJson(cwd, stableTag) {
  if (!STABLE_TAG.test(stableTag)) {
    throw new Error(`"${stableTag}" is not a vX.Y.Z tag`);
  }
  const contained = tags(cwd, BETA_TAG, stableTag)[0] ?? null;
  return {
    version: stableTag.slice(1),
    containsBeta: contained === null ? null : contained.slice(1),
  };
}

runAsScript(import.meta, ([tag]) => {
  console.log(JSON.stringify(releaseJson(process.cwd(), tag ?? ''), null, 2));
});
