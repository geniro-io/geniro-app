// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  inboxStoreOf,
  inboxViewOf,
  type InboxViewOverrides,
} from '../__fixtures__/inbox-store';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { InboxStack } from './inbox-stack';
import type { InboxStore } from './inbox-store';
import type { InboxStackView } from './inbox-words';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const QUESTION: InboxStackView = {
  key: 'request:t1:q-1',
  kind: 'question',
  face: null,
  who: 'Claude',
  verb: 'asks',
  at: '2026-11-27T10:00:00.000Z',
  line: 'Which colour do you want?',
  title: 'Billing export',
  projectColor: null,
  options: ['Red', 'Blue'],
  urgent: true,
  still: null,
  behind: ['decision'],
};

const WAITS: InboxViewOverrides = {
  stack: QUESTION,
  counts: { needsYou: 2, questions: 1, decisions: 1 },
};

beforeEach(() => {
  localStorage.clear();
  // jsdom lays nothing out: every option is 40px wide in a 300px row.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ width: 40, top: 0, bottom: 0, height: 0 }) as DOMRect,
  );
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

function draw(store: InboxStore, filter = 'all'): HTMLElement {
  return render(
    <ul>
      <InboxStack store={store} filter={filter} hidden={false} />
    </ul>,
  );
}

/** Lets the stack's queued turn (shown or hidden) happen. */
async function settle(): Promise<void> {
  await act(async () => undefined);
}

const slot = (el: ParentNode, name: string): HTMLElement | null =>
  el.querySelector<HTMLElement>(`[data-slot="${name}"]`);

const press = async (el: HTMLElement | null | undefined): Promise<void> => {
  await act(async () => el!.click());
  await settle();
};

describe('InboxStack', () => {
  it('draws the first card with its question and the number of everything that needs you', () => {
    const el = draw(inboxStoreOf(WAITS));

    expect(slot(el, 'inbox-stack-card')?.textContent).toContain(
      'Which colour do you want?',
    );
    expect(slot(el, 'inbox-stack-count')?.textContent).toBe('2');
  });

  it('opens the Inbox on that card from a press, an option only marked for it and nothing sent', async () => {
    const store = inboxStoreOf(WAITS);
    const answered = vi.fn();
    store.controls.set({
      retry: answered,
      dismissFinish: answered,
      addItem: answered,
      closeItem: answered,
    });
    const el = draw(store);

    await press(slot(el, 'inbox-stack-open'));
    expect(store.opening.get()).toEqual({ key: QUESTION.key, option: null });

    store.opening.set(null);
    await press(
      [
        ...el.querySelectorAll<HTMLElement>('[data-slot="inbox-stack-option"]'),
      ].at(-1),
    );
    expect(store.opening.get()).toEqual({ key: QUESTION.key, option: 'Blue' });
    expect(answered).not.toHaveBeenCalled();
  });

  it('is the same card under every filter: who asks, how many need the user, and the edge of the next one', () => {
    for (const filter of ['all', 'waiting', 'working']) {
      const el = draw(
        inboxStoreOf({
          ...WAITS,
          counts: { needsYou: 2, questions: 1, decisions: 1, later: 3 },
        }),
        filter,
      );
      const card = slot(el, 'inbox-stack-card')!.textContent;

      expect(card).toMatch(/^Claudeasks ·/);
      expect(slot(el, 'inbox-stack-count')!.textContent).toBe('2+3');
      expect(
        el.querySelectorAll('[data-slot="inbox-stack-edge"]'),
      ).toHaveLength(1);
      expect(
        el.querySelectorAll('[data-slot="inbox-stack-option"]'),
      ).toHaveLength(2);
    }
  });

  it('never says Needs you for a card that only can wait', () => {
    const el = draw(
      inboxStoreOf({ ...WAITS, counts: { later: 2, reviews: 2 } }),
    );

    expect(slot(el, 'inbox-stack-card')?.textContent).toContain('2 can wait');
    expect(el.querySelector('[data-slot="count-badge"]')).toBeNull();
  });

  it('holds a placeholder while it first loads only where cards stood last time', () => {
    const loading = (): HTMLElement => draw(inboxStoreOf({ loaded: false }));

    expect(loading().querySelector('[role="status"]')).toBeNull();
    draw(inboxStoreOf(WAITS));
    expect(
      loading().querySelector('[role="status"]')?.getAttribute('aria-label'),
    ).toBe('Loading what needs you');
  });

  it('says it did not load, with Retry, never as an empty Inbox', async () => {
    const store = inboxStoreOf({
      loaded: false,
      failure: 'database is locked',
    });
    const retry = vi.fn();
    store.controls.set({ ...store.controls.get(), retry });
    const el = draw(store);

    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Needs you did not load',
    );
    await press(el.querySelector<HTMLElement>('[role="alert"] button'));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(el.textContent).not.toContain('All clear');
  });

  it('says it did not load over the cards it does know, so a missing question is not taken for none', () => {
    const el = draw(
      inboxStoreOf({
        ...WAITS,
        loaded: false,
        failure: 'database is locked',
      }),
    );

    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Needs you did not load',
    );
    expect(slot(el, 'inbox-stack-card')?.textContent).toContain(
      'Which colour do you want?',
    );
    expect(slot(el, 'inbox-stack-count')).toBeNull();
  });

  it('says All clear for a few seconds once the last card is dealt with, then gives its place back', async () => {
    vi.useFakeTimers();
    const store = inboxStoreOf(WAITS);
    const el = draw(store);

    await act(async () => {
      store.view.set(inboxViewOf());
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(el.textContent).toContain('All clear');

    // The place is given back a turn after the words' time is up.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(el.textContent).not.toContain('All clear');
  });
});

describe('InboxStack on a decision whose thread is still working', () => {
  it('keeps the chat named and says it still works', () => {
    const el = draw(
      inboxStoreOf({
        ...WAITS,
        stack: {
          ...QUESTION,
          kind: 'decision',
          options: [],
          line: 'Try the build.',
          still: {
            status: 'monitoring',
            words: 'Waiting on 2 monitors',
            short: 'On 2 monitors',
          },
        },
      }),
    );

    const card = slot(el, 'inbox-stack-card')!;
    expect(card.textContent).toContain('Billing export');
    expect(slot(card, 'inbox-stack-still')?.textContent).toBe('On 2 monitors');
    expect(
      slot(card, 'inbox-stack-open')?.getAttribute('aria-label'),
    ).toContain('Waiting on 2 monitors — decide now or later');
  });
});
