// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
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
  it('marks its trigger with the slot it is given', () => {
    expect(triggerOf('row-more').dataset.slot).toBe('row-more');
  });

  it('opens a sheet named for the row on a phone', () => {
    stubPhoneViewport();
    try {
      const trigger = triggerOf();
      act(() => trigger.click());

      const sheet = document.body.querySelector('[data-slot="bottom-sheet"]')!;
      expect(sheet.textContent).toContain('More actions for Billing fixes');
      expect(sheet.querySelector('[role="menuitem"]')?.textContent).toBe(
        'Remove',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
