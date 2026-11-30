// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { ManagerStateChip } from './manager-state-chip';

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

function draw(working: boolean): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<ManagerStateChip working={working} />);
  });
  return container.querySelector<HTMLElement>('[data-slot="manager-state"]')!;
}

describe('ManagerStateChip', () => {
  it('reads Working in sky with the stepped spinner while the manager works', () => {
    const chip = draw(true);

    expect(chip.dataset.state).toBe('working');
    expect(chip.textContent).toBe('Working');
    expect(chip.className).toContain('text-info');
    expect(chip.querySelector('.spinner-frames')).not.toBeNull();
  });

  it('reads Idle in the neutral tone, with no spinner, when the manager waits', () => {
    const chip = draw(false);

    expect(chip.dataset.state).toBe('idle');
    expect(chip.textContent).toBe('Idle');
    expect(chip.className).not.toContain('text-info');
    expect(chip.querySelector('.spinner-frames')).toBeNull();
  });
});
