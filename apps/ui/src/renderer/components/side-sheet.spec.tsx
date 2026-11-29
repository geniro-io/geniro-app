// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SideSheet } from './side-sheet';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
  return container;
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

describe('SideSheet', () => {
  it('calls onClose on Escape', () => {
    const onClose = vi.fn();
    render(
      <SideSheet open onClose={onClose} title="Planner">
        <p>body</p>
      </SideSheet>,
    );

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('draws its scrim only when asked to', () => {
    const plain = render(
      <SideSheet open onClose={() => {}} title="Planner">
        <p>body</p>
      </SideSheet>,
    );
    expect(plain.querySelector('[data-slot="side-sheet-scrim"]')).toBeNull();

    act(() => {
      root?.unmount();
    });
    container?.remove();

    const scrimmed = render(
      <SideSheet open scrim onClose={() => {}} title="Planner">
        <p>body</p>
      </SideSheet>,
    );
    expect(
      scrimmed.querySelector('[data-slot="side-sheet-scrim"]'),
    ).not.toBeNull();
  });

  it('takes the 420px width when asked for it', () => {
    const el = render(
      <SideSheet open onClose={() => {}} title="Planner" width={420}>
        <p>body</p>
      </SideSheet>,
    );

    const aside = el.querySelector('[data-slot="side-sheet"]');
    expect(aside?.classList.contains('w-[420px]')).toBe(true);
    expect(aside?.classList.contains('w-[360px]')).toBe(false);
  });
});
