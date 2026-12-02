import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  parsePullRequestUrl,
  pullRequestKey,
  pullRequestLabel,
  pullRequestOutcomeKey,
  type PullRequestRef,
  pullRequestRefOf,
  pullRequestRepositoryKey,
  storedRefFields,
} from './pull-request-ref';

const CASES: readonly {
  url: string;
  ref: Omit<PullRequestRef, 'url'> | null;
  key?: string;
  label?: string;
}[] = [
  {
    url: 'https://github.com/acme/web/pull/87',
    ref: {
      kind: 'github',
      host: 'github.com',
      path: 'acme/web',
      owner: 'acme',
      repo: 'web',
      number: 87,
    },
    key: 'acme/web#87',
    label: '#87',
  },
  {
    url: 'https://gitlab.com/acme/web/-/merge_requests/42',
    ref: {
      kind: 'gitlab',
      host: 'gitlab.com',
      path: 'acme/web',
      owner: 'acme',
      repo: 'web',
      number: 42,
    },
    key: 'gitlab.com/acme/web!42',
    label: '!42',
  },
  {
    url: 'https://Git.Acme.dev:8443/acme/platform/web/-/merge_requests/7',
    ref: {
      kind: 'gitlab',
      host: 'git.acme.dev:8443',
      path: 'acme/platform/web',
      owner: 'acme/platform',
      repo: 'web',
      number: 7,
    },
    key: 'git.acme.dev:8443/acme/platform/web!7',
    label: '!7',
  },
  { url: 'https://gitlab.com/acme/web/-/merge_requests/new', ref: null },
  {
    url: 'https://gitlab.com/acme/web/-/merge_requests/new?merge_request%5Bsource_branch%5D=x',
    ref: null,
  },
  { url: 'https://gitlab.com/web/-/merge_requests/3', ref: null },
  { url: 'https://gitlab.com/-x/web/-/merge_requests/3', ref: null },
  { url: 'https://gitlab.com/acme/web/-/merge_requests/0', ref: null },
  { url: 'http://gitlab.com/acme/web/-/merge_requests/3', ref: null },
  { url: 'https://github.com/acme/web/-/merge_requests/3', ref: null },
  { url: 'https://github.com/acme/web/pull/new/feature', ref: null },
  { url: 'https://git.example.com/acme/app/pull/3', ref: null },
  { url: 'https://gitlab.com/acme/web/-/merge_requests/42.', ref: null },
];

describe('parsePullRequestUrl', () => {
  it.each(CASES)('reads $url', ({ url, ref }) => {
    expect(parsePullRequestUrl(url)).toEqual(
      ref === null ? null : { ...ref, url },
    );
  });

  it('keys and labels each host its own way', () => {
    for (const { url, ref, key, label } of CASES) {
      if (ref === null) {
        continue;
      }
      expect(pullRequestKey({ ...ref, url })).toBe(key);
      expect(pullRequestLabel({ ...ref, url })).toBe(label);
    }
  });
});

describe('pullRequestRepositoryKey', () => {
  it('names a GitHub and a GitLab repository with the same path apart', () => {
    const github = parsePullRequestUrl('https://github.com/acme/web/pull/1');
    const gitlab = parsePullRequestUrl(
      'https://gitlab.com/Acme/Web/-/merge_requests/2',
    );
    expect(github && pullRequestRepositoryKey(github)).toBe(
      'github:github.com/acme/web',
    );
    expect(gitlab && pullRequestRepositoryKey(gitlab)).toBe(
      'gitlab:gitlab.com/acme/web',
    );
  });
});

describe('pullRequestRefOf', () => {
  it('reads a row stored before GitLab was known as the GitHub pull request it was', () => {
    const row = {
      owner: 'acme',
      repo: 'web',
      number: 87,
      url: 'https://github.com/acme/web/pull/87',
    };
    expect(pullRequestRefOf(row).kind).toBe('github');
    expect(pullRequestKey(row)).toBe('acme/web#87');
    expect(pullRequestOutcomeKey({ ...row, owner: 'Acme' })).toBe(
      'acme/web#87',
    );
  });

  it('keeps a GitHub pull request and a merge request with the same path and number apart', () => {
    const github = {
      owner: 'acme',
      repo: 'web',
      number: 42,
      url: 'https://github.com/acme/web/pull/42',
    };
    const gitlab = {
      owner: 'acme',
      repo: 'web',
      number: 42,
      url: 'https://gitlab.com/acme/web/-/merge_requests/42',
      kind: 'gitlab' as const,
      host: 'gitlab.com',
      path: 'acme/web',
    };
    expect(pullRequestKey(github)).not.toBe(pullRequestKey(gitlab));
    expect(pullRequestLabel(gitlab, true)).toBe('web!42');
    expect(pullRequestLabel(github, true)).toBe('web#42');
  });

  it('stores the host fields only for a merge request', () => {
    const github = parsePullRequestUrl('https://github.com/acme/web/pull/87');
    const gitlab = parsePullRequestUrl(
      'https://gitlab.com/acme/web/-/merge_requests/42',
    );
    expect(github && storedRefFields(github)).toEqual({});
    expect(gitlab && storedRefFields(gitlab)).toEqual({
      kind: 'gitlab',
      host: 'gitlab.com',
      path: 'acme/web',
    });
  });
});

describe('twin of the daemon parser', () => {
  it('is byte-identical below its opening comment', () => {
    const body = (file: string) =>
      readFileSync(file, 'utf8').replace(/^\/\*\*[^]*?\*\/\n/, '');
    expect(body(join(__dirname, 'pull-request-ref.ts'))).toBe(
      body(
        join(
          __dirname,
          '../../../daemon/src/v1/agents/utils/pull-request-ref.ts',
        ),
      ),
    );
  });
});
