// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { RowActionsMenu } from './row-actions-menu';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

const openRoot = mountRoots();

function triggerOf(slot?: string): HTMLButtonElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <RowActionsMenu
        slot={slot}
        label="More actions for Billing fixes"
        items={[{ value: 'remove', label: 'Remove' }]}
        onSelect={() => undefined}
      />,
    );
  });
  return container.querySelector<HTMLButtonElement>(
    'button[aria-haspopup="menu"]',
  )!;
}

describe('RowActionsMenu', () => {
  it('keeps the shared button marker on its trigger when given no slot', () => {
    expect(triggerOf().dataset.slot).toBe('button');
  });

  it('marks its trigger with the slot it is given', () => {
    expect(triggerOf('row-more').dataset.slot).toBe('row-more');
  });
});
