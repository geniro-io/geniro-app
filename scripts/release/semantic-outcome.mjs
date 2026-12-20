#!/usr/bin/env node
// Whether `pnpm run up-versions` cut a release, read off semantic-release's own
// log lines: it exits 0 both when it tagged one and when it published nothing.
//   node scripts/release/semantic-outcome.mjs <its output file>   prints released=true|false
import { readFileSync } from 'node:fs';

import { runAsScript } from './git.mjs';

const LOGGER_LINE =
  /^(?:\[[^\]]*\]\s+)?\[semantic-release\]\s+›\s+\S+\s+(.*?)\s*$/;
const CREATED_TAG = /^Created tag (v\S+)$/;
const NOTHING_PUBLISHED = [
  /^There are no relevant changes, so no new version is released\.$/,
  /^The local branch \S+ is behind the remote one, therefore a new version won't be published\.$/,
  /^This test run was triggered on the branch \S+, while semantic-release is configured to only publish from .+, therefore a new version won[’']t be published\.$/,
];

export function semanticOutcome(output) {
  const messages = output
    .split('\n')
    .map((line) => LOGGER_LINE.exec(line)?.[1])
    .filter((message) => message !== undefined);
  const tag = messages
    .map((message) => CREATED_TAG.exec(message)?.[1])
    .find(Boolean);
  if (tag !== undefined) {
    return { released: true, tag };
  }
  const reason = messages.find((message) =>
    NOTHING_PUBLISHED.some((shape) => shape.test(message)),
  );
  if (reason !== undefined) {
    return { released: false, reason };
  }
  throw new Error(
    'semantic-release exited 0 without a "Created tag" line or a known reason to publish nothing. ' +
      'Read its output above; a new reason to skip goes into scripts/release/semantic-outcome.mjs.',
  );
}

runAsScript(import.meta, ([path]) => {
  if (!path) {
    throw new Error('usage: semantic-outcome.mjs <up-versions output file>');
  }
  const outcome = semanticOutcome(readFileSync(path, 'utf8'));
  console.error(
    outcome.released
      ? `Released ${outcome.tag}.`
      : `Nothing to release: ${outcome.reason}`,
  );
  console.log(`released=${outcome.released}`);
});
