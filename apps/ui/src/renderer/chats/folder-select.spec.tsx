// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { FolderSelect } from './folder-select';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const trigger = (el: HTMLElement): HTMLButtonElement | null =>
  el.querySelector<HTMLButtonElement>('[data-menu-trigger]');

/** The menu's rows — the picker is ours, so they are real DOM, not an OS menu. */
function options(el: HTMLElement): HTMLElement[] {
  act(() => {
    trigger(el)!.click();
  });
  return [...el.querySelectorAll<HTMLElement>('[role="option"]')];
}

const RECENTS = ['/Users/me/code/geniro-app', '/Users/me/code/price-crawler'];

describe('FolderSelect', () => {
  it('keeps the PATH on the row, since the leaf alone cannot tell two apart', () => {
    // The other half of the same decision. With a line underneath, a leaf is
    // enough to lead with; without one it is not — two checkouts of one repo
    // are both `geniro-app`. So the one-line form still says the path, elided
    // from the FRONT, which is the end the rows share.
    const el = render(
      <FolderSelect
        folder={null}
        recentFolders={['/Users/me/a/geniro-app', '/Users/me/b/geniro-app']}
        onChoose={() => {}}
        onBrowse={() => {}}
      />,
    );

    const labels = options(el).map(
      (o) => o.querySelector('[data-slot="menu-item-label"]')?.textContent,
    );

    expect(labels).toContain('…/me/a/geniro-app');
    expect(labels).toContain('…/me/b/geniro-app');
  });

  it('reports the whole path, never the elided label the row shows', () => {
    const onChoose = vi.fn();
    const el = render(
      <FolderSelect
        folder={null}
        recentFolders={RECENTS}
        onChoose={onChoose}
        onBrowse={() => {}}
      />,
    );

    const rows = options(el);
    act(() => {
      rows[0]!.click();
    });

    expect(onChoose).toHaveBeenCalledWith(RECENTS[0]);
  });
});
