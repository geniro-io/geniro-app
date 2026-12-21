import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  type CommitAttributionSettings,
  type CommitIdentity,
  commitIdentity,
  commitIdentityEnv,
  type CommitMemberFacts,
} from './commit-identity';

interface IdentityCase {
  title: string;
  settings: CommitAttributionSettings;
  facts: CommitMemberFacts;
  identity: CommitIdentity | null;
  env: Record<string, string>;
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
  it.each(CASES)('$title', ({ settings, facts, identity, env }) => {
    expect(commitIdentity(settings, facts)).toEqual(identity);
    expect(commitIdentityEnv(settings, facts)).toEqual(env);
  });
});
