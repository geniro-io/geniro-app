// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ATTENTION_CHIP_CLASS } from '../components/attention-chip';
import { InboxToggle, type InboxToggleProps } from './inbox-toggle';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

function draw(props: Partial<InboxToggleProps> = {}): void {
  act(() => {
    root.render(
      <InboxToggle
        count={0}
        split=""
        open={false}
        phone={false}
        onOpen={() => undefined}
        {...props}
      />,
    );
  });
}

function button(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>(
    '[data-slot="command-center-needs-toggle"]',
  )!;
}

describe('InboxToggle', () => {
  it('names a phone button with its count and shows the count alone', () => {
    draw({ count: 3, split: '2 questions · 1 finished', phone: true });

    expect(button().getAttribute('aria-label')).toBe('Inbox, 3');
    expect(button().textContent).toBe('3');
    expect(
      button().querySelector('[data-slot="command-center-needs-count"]')
        ?.textContent,
    ).toBe('3');
  });

  it('shows the word Inbox beside the count on a wide screen, with no aria-label', () => {
    draw({ count: 3, split: '2 questions · 1 finished', phone: false });

    expect(button().getAttribute('aria-label')).toBeNull();
    expect(button().textContent).toBe('Inbox3');
  });

  it('opens its gallery on a press', () => {
    const onOpen = vi.fn();
    draw({ count: 1, split: '1 question', onOpen });

    act(() => {
      button().click();
    });

    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
