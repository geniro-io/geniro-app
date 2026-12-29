// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PullRequestRef } from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountRoots } from '../__tests__/mount-into-document';
import { FolderHostContext, folderHostOf } from '../folder-host';
import { useCommitReading } from './use-commit-list';
import { usePullRequestChanges } from './use-pull-request-changes';

const openRoot = mountRoots();
const ref: PullRequestRef = {
  owner: 'acme',
  repo: 'private',
  number: 7,
  url: 'https://github.com/acme/private/pull/7',
};
const REFS = [ref];
const COMMITS = { kind: 'pull-request', ref } as const;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a pull request of a chat on the user’s server', () => {
  it('shows its files and commits though this Mac may not read it', async () => {
    const refused = vi.fn(() => Promise.reject(new Error('no access')));
    const callMachine = vi.fn((_id: string, method: string) =>
      Promise.resolve(
        method === 'getPullRequestChanges'
          ? [{ ref, files: [], truncated: false, unavailableReason: null }]
          : [{ ref, commits: [], truncated: false, unavailableReason: null }],
      ),
    );
    window.geniro = createPreloadStub({
      getPullRequestChanges: refused,
      getPullRequestCommits: refused,
      callMachine: callMachine as unknown as typeof window.geniro.callMachine,
    });
    const seen: { files?: number; failed?: number; commits?: unknown } = {};
    const Probe = (): null => {
      const { byKey, failed } = usePullRequestChanges(REFS);
      seen.files = byKey.size;
      seen.failed = failed.size;
      seen.commits = useCommitReading(COMMITS, true).commits;
      return null;
    };
    const { root } = openRoot();
    await act(async () => {
      root.render(
        <FolderHostContext.Provider value={folderHostOf({ id: 'dev' })}>
          <Probe />
        </FolderHostContext.Provider>,
      );
    });

    await vi.waitFor(() =>
      expect(seen).toEqual({ files: 1, failed: 0, commits: [] }),
    );
    expect(refused).not.toHaveBeenCalled();
  });
});
