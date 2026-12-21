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

  it('stays under the composer on a wide screen', () => {
    render({ phone: false, notice });

    expect(follows(part('composer'), part('notice'))).toBe(true);
    expect(container.querySelector('[data-slot="new-chat-notice"]')).toBeNull();
  });

  it('adds nothing above the docked composer without a notice', () => {
    render({ phone: true, notice: null });

    expect(container.querySelector('[data-slot="new-chat-notice"]')).toBeNull();
    expect(part('composer').parentElement?.children.length).toBe(1);
  });
});
