// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { createPreloadStub } from './__fixtures__/preload-stub';
import { folderHostOf, THIS_COMPUTER } from './folder-host';

describe('whose folder git is asked about', () => {
  it('asks the machine that holds the chat’s folder, never this Mac about a path of the same name', async () => {
    const callMachine = vi.fn().mockResolvedValue({ isRepo: true });
    const getGitInfo = vi.fn();
    window.geniro = createPreloadStub({ callMachine, getGitInfo });

    await folderHostOf({ id: 'dev' }).getGitInfo('/home/me/shelf');

    expect(callMachine).toHaveBeenCalledWith('dev', 'getGitInfo', [
      '/home/me/shelf',
    ]);
    expect(getGitInfo).not.toHaveBeenCalled();
  });

  it('asks this Mac about a chat of its own, through no machine', async () => {
    const callMachine = vi.fn();
    const getGitInfo = vi.fn().mockResolvedValue({ isRepo: true });
    window.geniro = createPreloadStub({ callMachine, getGitInfo });

    await folderHostOf(null).getGitInfo('/work/shelf');

    expect(folderHostOf(null)).toBe(THIS_COMPUTER);
    expect(getGitInfo).toHaveBeenCalledWith('/work/shelf');
    expect(callMachine).not.toHaveBeenCalled();
  });
});
