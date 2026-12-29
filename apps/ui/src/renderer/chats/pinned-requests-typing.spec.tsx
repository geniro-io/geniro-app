// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { PinnedRequests } from './pinned-requests';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const requests = ['typing-first', 'typing-second'].map((id) => ({
  id,
  kind: 'request' as const,
  payload: { questions: [{ question: `${id}?` }] },
}));

const WINDOW_PX = 700;
const UNDER_KEYBOARD_PX = 370;

let viewport: EventTarget & { height: number; scale: number };
let container: HTMLDivElement;
let root: Root;
const openRoot = mountRoots();

function device(width: 'phone' | 'tablet'): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches:
      query === '(pointer: coarse)' ||
      (query === '(max-width: 639px)' && width === 'phone'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function resizeTo(height: number): void {
  act(() => {
    viewport.height = height;
    viewport.dispatchEvent(new Event('resize'));
  });
}

function open(width: 'phone' | 'tablet'): void {
  device(width);
  ({ root, container } = openRoot());
  act(() =>
    root.render(
      <section>
        <div data-slot="transcript">
          <textarea data-slot="row-reply" />
        </div>
        <PinnedRequests
          requests={requests}
          renderCard={({ id }) => <textarea aria-label={id} />}
          askerOf={() => null}
        />
        <div data-slot="composer-dock">
          <textarea data-slot="composer-field" />
        </div>
      </section>,
    ),
  );
}

const slot = (name: string): HTMLElement =>
  container.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;
const line = (): HTMLElement => slot('pinned-request-toggle');
const cards = (): HTMLElement => slot('pinned-request-cards');
const answer = (): HTMLElement =>
  container.querySelector<HTMLElement>(
    '[data-dock-card]:not([hidden]) textarea',
  )!;

function typeIn(field: HTMLElement): void {
  act(() => field.focus());
  resizeTo(UNDER_KEYBOARD_PX);
}

beforeEach(() => {
  viewport = Object.assign(new EventTarget(), { height: WINDOW_PX, scale: 1 });
  vi.stubGlobal('visualViewport', viewport);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the dock under a phone’s keyboard', () => {
  it('leaves only the card on screen while its answer is typed', () => {
    open('phone');
    act(() => answer().focus());
    expect(slot('pinned-request-controls')).not.toBeNull();

    resizeTo(UNDER_KEYBOARD_PX);

    expect(line().hidden).toBe(true);
    expect(slot('pinned-request-controls')).toBeNull();
    expect(container.querySelector('[data-answering]')).not.toBeNull();
    expect(slot('composer-dock').hidden).toBe(true);
    expect(cards().hidden).toBe(false);

    act(() => answer().blur());
    expect(slot('pinned-request-controls')).not.toBeNull();
    expect(container.querySelector('[data-answering]')).toBeNull();
    expect(slot('composer-dock').hidden).toBe(false);
  });

  it.each(['composer-field', 'row-reply'])(
    'folds to its line while a message is typed in %s, and opens again after',
    (field) => {
      open('phone');
      typeIn(slot(field));

      expect(cards().hidden).toBe(true);
      expect(line().hidden).toBe(false);
      expect(line().getAttribute('aria-expanded')).toBe('false');

      act(() => slot(field).blur());
      expect(cards().hidden).toBe(false);
    },
  );

  it('puts the keyboard away and shows the card on a press of that line', () => {
    open('phone');
    typeIn(slot('composer-field'));

    act(() => {
      line().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
    act(() => line().click());

    expect(document.activeElement).not.toBe(slot('composer-field'));
    expect(cards().hidden).toBe(false);
  });

  it('shows the card on a press that took the focus from the message first', () => {
    open('phone');
    typeIn(slot('composer-field'));

    act(() => {
      line().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
    act(() => slot('composer-field').blur());
    act(() => line().click());

    expect(cards().hidden).toBe(false);
  });

  it('keeps the whole dock on a wider touch screen', () => {
    open('tablet');
    typeIn(answer());
    expect(slot('pinned-request-controls')).not.toBeNull();
    expect(slot('composer-dock').hidden).toBe(false);

    typeIn(slot('composer-field'));
    expect(cards().hidden).toBe(false);
  });
});
