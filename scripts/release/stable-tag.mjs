#!/usr/bin/env node
// The newest stable tag (vX.Y.Z) reachable from a ref, pre-release tags ignored.
//   node scripts/release/stable-tag.mjs [ref]
import { runAsScript, STABLE_TAG, tags } from './git.mjs';

export function newestStableTag(cwd, ref = 'HEAD') {
  return tags(cwd, STABLE_TAG, ref)[0] ?? null;
}

runAsScript(import.meta, ([ref = 'HEAD']) => {
  const tag = newestStableTag(process.cwd(), ref);
  if (tag === null) {
    throw new Error(`no vX.Y.Z tag is reachable from ${ref}`);
  }
  console.log(tag);
});
