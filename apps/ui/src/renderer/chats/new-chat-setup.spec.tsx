// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NewChatSetup } from './new-chat-setup';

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

function render(props: {
  phone: boolean;
  notice?: React.ReactNode;
  unsent?: React.ReactNode;
}): void {
  act(() => {
    root.render(
      <NewChatSetup
        phone={props.phone}
        where={<span data-testid="where" />}
        who={<span data-testid="who" />}
        composer={<div data-testid="composer" />}
        setups={<span data-testid="setups" />}
        notice={props.notice}
        unsent={props.unsent}
      />,
    );
  });
}

const part = (id: string): HTMLElement =>
  container.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;

const follows = (first: HTMLElement, second: HTMLElement): boolean =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );

describe('NewChatSetup notice', () => {
  const notice = <div data-testid="notice">Could not start the chat.</div>;

  it('sits right above the docked composer on a phone, outside the scrolling rows', () => {
    render({ phone: true, notice });

    const docked = part('composer').parentElement!;
    expect(
      part('notice').closest('[data-slot="new-chat-notice"]')?.parentElement,
    ).toBe(docked);
    expect(follows(part('notice'), part('composer'))).toBe(true);
    expect(part('notice').closest('.overflow-y-auto')).toBeNull();
    expect(part('setups').closest('.overflow-y-auto')).not.toBeNull();
    expect(docked.firstElementChild?.getAttribute('data-slot')).toBe(
      'new-chat-notice',
    );
  });

  it('is drawn over the question on a wide screen, right above the composer, taking no room in the centred column', () => {
    render({ phone: false, notice });

    const slot = part('notice').closest<HTMLElement>(
      '[data-slot="new-chat-notice"]',
    )!;
    expect(slot.nextElementSibling).toBe(part('composer'));
    expect(slot.classList.contains('h-0')).toBe(true);
    expect(slot.firstElementChild!.classList.contains('absolute')).toBe(true);
    expect(container.querySelector('h2')!.classList.contains('invisible')).toBe(
      true,
    );
  });
});

describe('NewChatSetup on a phone', () => {
  it('gives the agent pill a line of its own where both do not fit, rather than cutting both', () => {
    render({ phone: true });

    const row = part('where').parentElement!;
    expect(part('who').parentElement).toBe(row);
    expect(row.classList.contains('flex-wrap')).toBe(true);
  });
});

describe('NewChatSetup unsent messages', () => {
  const unsent = <div data-testid="unsent">Message to Shop was not sent.</div>;

  it('take only the free room above the column on a wide screen, over nothing', () => {
    render({ phone: false, unsent });

    const [above, column, below, ...rest] =
      container.firstElementChild!.children;
    expect(rest).toEqual([]);
    expect(above!.contains(part('unsent'))).toBe(true);
    expect(column!.contains(part('composer'))).toBe(true);
    // Equal halves keep the column centred until the rows fill theirs.
    for (const half of [above!, below!]) {
      expect(half.classList.contains('flex-1')).toBe(true);
      expect(half.classList.contains('basis-0')).toBe(true);
    }
    expect(container.querySelector('.absolute')).toBeNull();
    expect(container.querySelector('.invisible')).toBeNull();
  });

  it('stand by the docked composer on a phone', () => {
    render({ phone: true, unsent });

    expect(part('unsent').parentElement!.parentElement).toBe(
      part('composer').parentElement,
    );
    expect(part('unsent').closest('.overflow-y-auto')).toBeNull();
  });
});
