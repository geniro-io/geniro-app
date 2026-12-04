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

  it('draws no count at zero, and a phone button is named plain Inbox', () => {
    draw({ count: 0, phone: true });

    expect(button().getAttribute('aria-label')).toBe('Inbox');
    expect(
      button().querySelector('[data-slot="command-center-needs-count"]'),
    ).toBeNull();
    expect(button().hasAttribute('data-waiting')).toBe(false);
    expect(button().classList.contains('text-muted-foreground')).toBe(true);
  });

  it('uses the attention chip while something waits, and titles what it holds', () => {
    draw({ count: 2, split: '1 question · 1 finished' });

    expect(button().title).toBe('In your inbox: 1 question · 1 finished');
    expect(button().hasAttribute('data-waiting')).toBe(true);
    expect(
      ATTENTION_CHIP_CLASS.split(' ').every((name) =>
        button().classList.contains(name),
      ),
    ).toBe(true);
  });

  it('titles an empty inbox as empty', () => {
    draw({ count: 0, split: '' });

    expect(button().title).toBe('Your inbox is empty');
  });

  it('marks itself expanded while its gallery is open', () => {
    draw({ open: true });

    expect(button().getAttribute('aria-expanded')).toBe('true');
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
