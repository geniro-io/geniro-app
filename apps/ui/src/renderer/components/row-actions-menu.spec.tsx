// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { RowActionsMenu } from './row-actions-menu';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function triggerOf(slot?: string): HTMLButtonElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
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
