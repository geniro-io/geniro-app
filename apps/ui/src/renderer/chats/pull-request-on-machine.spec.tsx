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
const READ = { ref, truncated: false, unavailableReason: null };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a pull request of a chat on the user’s server', () => {
  it('is read under this Mac’s login, whatever the server may read', async () => {
    const refused = vi.fn(() => Promise.reject(new Error('no access')));
    window.geniro = createPreloadStub({
      getPullRequestChanges: async () => [
        { ...READ, changes: [] },
      ],
      getPullRequestCommits: async () => [
        { ...READ, commits: [] },
      ],
      callMachine: refused as unknown as typeof window.geniro.callMachine,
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
