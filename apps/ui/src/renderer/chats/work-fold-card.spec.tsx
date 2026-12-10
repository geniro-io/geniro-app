// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { WorkFoldCard } from './work-fold-card';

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

const toggle = (): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>('[data-slot="work-fold-toggle"]')!;

const chevronState = (): string | null | undefined =>
  container
    .querySelector('[data-slot="work-fold-chevron"]')
    ?.getAttribute('data-state');

describe('WorkFoldCard chevron', () => {
  it('points UP while the block is open and DOWN once it is folded', () => {
    act(() => {
      root.render(
        <WorkFoldCard
          icon={<span />}
          title="Ran 3 commands"
          toggleLabel="Ran 3 commands"
          memoryKey="work-fold-card-chevron-spec"
          defaultOpen>
          <p>inner row</p>
        </WorkFoldCard>,
      );
    });

    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(chevronState()).toBe('open');

    act(() => {
      toggle().click();
    });

    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(chevronState()).toBe('closed');
  });
});
