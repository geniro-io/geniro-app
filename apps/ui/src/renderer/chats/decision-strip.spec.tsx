// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { DecisionStrip } from './decision-strip';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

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
        .find((button) => button.textContent === 'Got it')!
        .click(),
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('offers no Dismiss where nothing can set it aside', () => {
    const el = render(<DecisionStrip needsYou="Decide the rollout." />);
    expect(
      [...el.querySelectorAll('button')].some(
        (button) => button.textContent === 'Got it',
      ),
    ).toBe(false);
  });
});

describe('DecisionStrip on a thread that is still working', () => {
  it('says the decision can wait, keeping what is to be decided', () => {
    const el = render(
      <DecisionStrip
        needsYou="Try the build."
        still={{
          status: 'running',
          words: 'Still working',
          short: 'Still working',
        }}
      />,
    );

    expect(el.textContent).toContain('Still working — decide now or later');
    expect(el.textContent).not.toContain('Needs your decision');
    expect(el.textContent).toContain('Try the build.');
  });
});
