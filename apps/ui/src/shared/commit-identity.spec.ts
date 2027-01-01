import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  type CommitAttributionSettings,
  type CommitIdentity,
  commitIdentity,
  type CommitMemberFacts,
} from './commit-identity';

interface IdentityCase {
  title: string;
  settings: CommitAttributionSettings;
  facts: CommitMemberFacts;
  identity: CommitIdentity | null;
}

const CASES = JSON.parse(
  readFileSync(
    join(
      __dirname,
      '../../../daemon/src/v1/agents/__tests__/commit-identity-cases.json',
    ),
    'utf8',
  ),
) as IdentityCase[];

describe('commitIdentity (twin of the daemon)', () => {
  it.each(CASES)('$title', ({ settings, facts, identity }) => {
    expect(commitIdentity(settings, facts)).toEqual(identity);
  });
});
