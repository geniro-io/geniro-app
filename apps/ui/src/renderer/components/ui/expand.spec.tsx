// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { Expand } from './expand';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function mount(open: boolean): HTMLElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <Expand open={open} id="details">
        <p>Kept running</p>
      </Expand>,
    );
  });
  return container.querySelector<HTMLElement>('[data-slot="expand"]')!;
}

describe('Expand', () => {
  it('is open, reachable and not hidden from assistive technology', () => {
    const region = mount(true);
    expect(region.id).toBe('details');
    expect(region.getAttribute('data-state')).toBe('open');
    expect(region.hasAttribute('aria-hidden')).toBe(false);
    expect(region.hasAttribute('inert')).toBe(false);
    expect(region.textContent).toBe('Kept running');
  });

  it('is closed, inert and hidden from assistive technology, its content kept mounted', () => {
    const region = mount(false);
    expect(region.getAttribute('data-state')).toBe('closed');
    expect(region.getAttribute('aria-hidden')).toBe('true');
    expect(region.hasAttribute('inert')).toBe(true);
    expect(region.textContent).toBe('Kept running');
  });
});
