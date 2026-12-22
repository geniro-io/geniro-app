// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { SettingRow } from './setting-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(node: React.ReactNode): HTMLElement {
  ({ root, container } = openRoot());
  act(() => {
    root?.render(node);
  });
  const row = container.querySelector<HTMLElement>('[data-slot="setting-row"]');
  if (row === null) {
    throw new Error('the row did not render');
  }
  return row;
}

const openRoot = mountRoots();

describe('SettingRow', () => {
  it('STACKS `compact` under 17rem of container, and columns above it', () => {
    // The reported "они должны влезать в блок": two columns cannot hold a
    // `Default profile` chip in a 240px panel, so the value was truncating to
    // `Defa…`. Below the threshold the row gives up its second COLUMN instead
    // of its value, and the control takes the row's whole width.
    //
    // A CLASS assertion deliberately: jsdom resolves no container queries, so
    // which layout wins at a given width is unobservable here — but which
    // breakpoint the row declares is the DOM fact that decides it.
    const wide = render(
      <SettingRow label="Model">
        <span>opus</span>
      </SettingRow>,
    ).className;
    act(() => {
      root?.unmount();
    });
    container?.remove();
    const narrow = render(
      <SettingRow width="compact" label="Model">
        <span>opus</span>
      </SettingRow>,
    ).className;

    // The dialog is never stacked — it always has the room.
    expect(wide).toContain('grid-cols-[7rem_minmax(0,1fr)]');
    expect(wide).not.toContain('grid-cols-1');
    // Compact is one column by default and two only once the card is wide
    // enough, which is the half that regressed into an ellipsis.
    expect(narrow).toContain('grid-cols-1');
    expect(narrow).toContain('@[17rem]:grid-cols-[6rem_minmax(0,1fr)]');
  });
});
