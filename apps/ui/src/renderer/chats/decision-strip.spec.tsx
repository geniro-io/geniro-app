// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DecisionStrip } from './decision-strip';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function render(element: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(element));
  return container;
}

describe('DecisionStrip', () => {
  it('shows what the thread left to decide and sets it aside on Dismiss', () => {
    const onDismiss = vi.fn();
    const el = render(
      <DecisionStrip
        needsYou="Open a ticket for the flaky e2e test."
        onDismiss={onDismiss}
      />,
    );

    expect(el.textContent).toContain('Needs your decision');
    expect(el.textContent).toContain('Open a ticket for the flaky e2e test.');
    act(() =>
      [...el.querySelectorAll('button')]
        .find((button) => button.textContent === 'Dismiss')!
        .click(),
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('offers no Dismiss where nothing can set it aside', () => {
    const el = render(<DecisionStrip needsYou="Decide the rollout." />);
    expect(
      [...el.querySelectorAll('button')].some(
        (button) => button.textContent === 'Dismiss',
      ),
    ).toBe(false);
  });
});
