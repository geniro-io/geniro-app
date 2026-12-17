// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import type { GitInfo } from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountRoots } from '../__tests__/mount-into-document';
import { useGitInfo } from './use-git-info';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  delete (window as { geniro?: unknown }).geniro;
});

const openRoot = mountRoots();

const REPO: GitInfo = {
  isRepo: true,
  branch: 'main',
  branches: ['main'],
  dirty: false,
  worktrees: [],
  worktreeOf: null,
};

describe('useGitInfo', () => {
  it('hands every render the same reading until git answers something new', async () => {
    window.geniro = createPreloadStub({
      getGitInfo: () => Promise.resolve(REPO),
    });
    const seen: ReturnType<typeof useGitInfo>[] = [];
    function Probe(): null {
      seen.push(useGitInfo('/repo'));
      return null;
    }
    await act(async () => {
      root = openRoot(document.createElement('div')).root;
      root.render(<Probe />);
    });
    const answered = seen.at(-1)!;
    expect(answered.info).toEqual(REPO);

    act(() => root?.render(<Probe />));

    expect(seen.at(-1)).toBe(answered);
  });
});
