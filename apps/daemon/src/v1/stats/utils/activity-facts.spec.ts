import { describe, expect, it } from 'vitest';

import { pullRequestFact, runOutcomeKey } from './activity-facts';

const GITHUB = {
  runId: 'run-1',
  owner: 'acme',
  repo: 'platform',
  number: 87,
  url: 'https://github.com/acme/platform/pull/87',
};
const GITLAB = {
  ...GITHUB,
  url: 'https://gitlab.example.com/acme/platform/-/merge_requests/87',
};
const OCCURRED_AT = new Date('2026-10-27T10:00:00.000Z');

describe('pullRequestFact', () => {
  it('keys a GitHub pull request as it always was', () => {
    expect(
      pullRequestFact({ ...GITHUB, occurredAt: OCCURRED_AT }).dedupKey,
    ).toBe('pr:run-1:acme/platform#87');
  });

  it('keys a GitLab merge request apart from a GitHub pull request of the same path and number', () => {
    expect(
      pullRequestFact({ ...GITLAB, occurredAt: OCCURRED_AT }).dedupKey,
    ).toBe('pr:run-1:gitlab.example.com/acme/platform!87');
  });
});

describe('runOutcomeKey', () => {
  const row = (url: string) => ({
    runId: 'run-1',
    prOwner: 'Acme',
    prRepo: 'Platform',
    prNumber: 87,
    prUrl: url,
  });

  it('keys a GitHub outcome as it always was, case-folded', () => {
    expect(runOutcomeKey(row(GITHUB.url))).toBe(
      'outcome:run-1:acme/platform#87',
    );
  });

  it('gives a GitHub and a GitLab outcome of the same path and number two keys', () => {
    expect(runOutcomeKey(row(GITLAB.url))).toBe(
      'outcome:run-1:gitlab.example.com/acme/platform!87',
    );
  });
});
