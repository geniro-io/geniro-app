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

function render(props: { phone: boolean; notice?: React.ReactNode }): void {
  act(() => {
    root.render(
      <NewChatSetup
        phone={props.phone}
        where={<span data-testid="where" />}
        composer={<div data-testid="composer" />}
        fastActions={<span data-testid="fast" />}
        configurations={<span data-testid="configs" />}
        notice={props.notice}
      />,
    );
  });
}

const part = (id: string): HTMLElement =>
  container.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;

const rowsUnderComposer = (): HTMLElement =>
  part('fast').parentElement!.parentElement!;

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
    expect(part('configs').closest('.overflow-y-auto')).not.toBeNull();
    expect(docked.firstElementChild?.getAttribute('data-slot')).toBe(
      'new-chat-notice',
    );
  });

  it('is drawn over the rows under the composer on a wide screen, taking no room in the centred column', () => {
    render({ phone: false, notice });

    const slot = part('notice').closest<HTMLElement>(
      '[data-slot="new-chat-notice"]',
    )!;
    expect(follows(part('composer'), part('notice'))).toBe(true);
    expect(slot.previousElementSibling).toBe(part('composer'));
    expect(slot.nextElementSibling).toBe(rowsUnderComposer());
    expect(slot.classList.contains('h-0')).toBe(true);
    expect(slot.classList.contains('relative')).toBe(true);
    expect(slot.firstElementChild!.classList.contains('absolute')).toBe(true);
    expect(slot.contains(part('fast'))).toBe(false);
    expect(slot.contains(part('configs'))).toBe(false);
  });

  it('keeps every row under the composer in place but out of sight and out of the tab order while a notice stands, and the notice itself shown', () => {
    render({ phone: false, notice });

    const rows = rowsUnderComposer();
    expect(rows.classList.contains('invisible')).toBe(true);
    expect(rows.contains(part('fast'))).toBe(true);
    expect(rows.contains(part('configs'))).toBe(true);
    expect(part('notice').closest('.invisible')).toBeNull();
  });

  it.each([null, undefined])(
    'adds no slot under the composer on a wide screen when the notice is %s',
    (empty) => {
      render({ phone: false, notice: empty });

      expect(
        container.querySelector('[data-slot="new-chat-notice"]'),
      ).toBeNull();
      expect(part('composer').nextElementSibling).toBe(rowsUnderComposer());
      expect(container.querySelector('.invisible')).toBeNull();
    },
  );

  it.each([null, undefined])(
    'adds nothing above the docked composer when the notice is %s',
    (empty) => {
      render({ phone: true, notice: empty });

      expect(
        container.querySelector('[data-slot="new-chat-notice"]'),
      ).toBeNull();
      expect(part('composer').parentElement?.children.length).toBe(1);
    },
  );
});
