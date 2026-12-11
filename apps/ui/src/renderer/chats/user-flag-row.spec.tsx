// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  type StandingFlag,
  StandingFlagContext,
  UserFlagRow,
} from './user-flag-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('UserFlagRow', () => {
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

  function render(standing: StandingFlag | null) {
    act(() => {
      root.render(
        <StandingFlagContext.Provider value={standing}>
          <UserFlagRow
            seq={7}
            flag={{ message: 'Try the search page', nodeId: 'lead' }}
            author="Manager"
            time="14:02"
          />
        </StandingFlagContext.Provider>,
      );
    });
    return container.querySelector('[data-slot="user-flag"]');
  }

  it('draws the standing flag as a card that needs the user, with its words', () => {
    const card = render({ seq: 7, pinned: false });
    expect(card?.hasAttribute('data-standing')).toBe(true);
    expect(card?.hasAttribute('data-needs-you')).toBe(true);
    expect(card?.textContent).toContain('Needs you');
    expect(card?.textContent).toContain('Manager');
    expect(
      card?.querySelector('[data-slot="user-flag-message"]')?.textContent,
    ).toBe('Try the search page');
  });

  it('leaves the words to the strip above the composer while it shows them', () => {
    const card = render({ seq: 7, pinned: true });
    expect(card?.hasAttribute('data-needs-you')).toBe(true);
    expect(card?.textContent).toContain('Needs you');
    expect(card?.textContent).toContain('14:02');
    expect(card?.querySelector('[data-slot="user-flag-message"]')).toBeNull();
    expect(card?.textContent).not.toContain('Try the search page');
  });

  it('keeps a lowered flag as a quiet record with its words', () => {
    for (const standing of [null, { seq: 8, pinned: true }]) {
      const card = render(standing);
      expect(card?.hasAttribute('data-needs-you')).toBe(false);
      expect(card?.textContent).toContain('Flag raised');
      expect(
        card?.querySelector('[data-slot="user-flag-message"]')?.textContent,
      ).toBe('Try the search page');
    }
  });
});
