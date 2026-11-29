// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { CountBadge } from './count-badge';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function render(count: number, size?: 'default' | 'rail'): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<CountBadge count={count} size={size} />);
  });
  return container.querySelector<HTMLElement>('[data-slot="count-badge"]')!;
}

describe('CountBadge', () => {
  it('shows the count as it is up to 99', () => {
    expect(render(12).textContent).toBe('12');
    expect(render(99).textContent).toBe('99');
  });

  it('reads 99+ past 99', () => {
    expect(render(100).textContent).toBe('99+');
  });

  it('is the attention tone, centred on tabular figures', () => {
    const badge = render(3);
    expect(badge.className).toContain('bg-attention');
    expect(badge.className).toContain('text-attention-foreground');
    expect(badge.className).toContain('tabular-nums');
    expect(badge.className).toContain('justify-center');
  });

  it('draws the rail size at 15px', () => {
    expect(render(3, 'rail').className).toContain('h-[15px]');
    expect(render(3).className).toContain('h-[16px]');
  });
});
