// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PanelSection } from './panel-section';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function toggle(): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>(
    '[data-slot="panel-section-toggle"]',
  );
  if (found === null) {
    throw new Error('no toggle');
  }
  return found;
}

describe('PanelSection fold toggle', () => {
  it('takes no focus from a mouse press, so no focus ring is left on it', () => {
    const onToggle = vi.fn();
    act(() => {
      root.render(
        <PanelSection label="Deploys" open onToggle={onToggle}>
          body
        </PanelSection>,
      );
    });

    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
    });
    toggle().dispatchEvent(press);
    act(() => toggle().click());

    expect(press.defaultPrevented).toBe(true);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('shows the design system’s keyboard focus outline, never a ring', () => {
    act(() => {
      root.render(
        <PanelSection label="Deploys" open onToggle={vi.fn()}>
          body
        </PanelSection>,
      );
    });

    expect(toggle().className).toContain('focus-outline');
    expect(toggle().className).not.toMatch(/\bring-2\b/);
  });
});
