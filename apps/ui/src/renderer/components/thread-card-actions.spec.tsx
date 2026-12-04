// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { ThreadCardActions } from './thread-card-actions';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const NAMES = ['open-chat', 'popup', 'go'] as const;

const button = (el: HTMLElement, name: string): HTMLButtonElement | null =>
  el.querySelector<HTMLButtonElement>(`[data-slot="card-${name}"]`);

describe('ThreadCardActions', () => {
  it('calls its own callback from each press and no other', () => {
    const calls = { onOpen: vi.fn(), onPopOut: vi.fn(), onGoTo: vi.fn() };
    const el = render(
      <ThreadCardActions slot="card" title="Otter" {...calls} />,
    );
    const callbacks = [calls.onOpen, calls.onPopOut, calls.onGoTo];

    NAMES.forEach((name, index) => {
      act(() => button(el, name)!.click());
      callbacks.forEach((callback, other) => {
        expect(callback).toHaveBeenCalledTimes(other <= index ? 1 : 0);
      });
    });
  });

  it('words each press and names the thread in its label', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={vi.fn()}
        onPopOut={vi.fn()}
        onGoTo={vi.fn()}
      />,
    );
    expect(
      NAMES.map((name) => [
        button(el, name)?.textContent,
        button(el, name)?.getAttribute('aria-label'),
      ]),
    ).toEqual([
      ['Open chat', 'Open the chat of Otter'],
      ['New popup', 'Open the chat of Otter in a new window'],
      ['Go to thread', 'Go to Otter'],
    ]);
  });

  it.each(NAMES)('draws no %s button where its callback is null', (missing) => {
    const callbacks = {
      'open-chat': vi.fn(),
      popup: vi.fn(),
      go: vi.fn(),
    };
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={missing === 'open-chat' ? null : callbacks['open-chat']}
        onPopOut={missing === 'popup' ? null : callbacks.popup}
        onGoTo={missing === 'go' ? null : callbacks.go}
      />,
    );
    expect(button(el, missing)).toBeNull();
    expect(NAMES.filter((name) => button(el, name) !== null)).toHaveLength(2);
  });

  it('draws nothing when every callback is null', () => {
    const el = render(
      <ThreadCardActions
        slot="card"
        title="Otter"
        onOpen={null}
        onPopOut={null}
        onGoTo={null}
      />,
    );
    expect(el.childElementCount).toBe(0);
    expect(el.textContent).toBe('');
  });
});
