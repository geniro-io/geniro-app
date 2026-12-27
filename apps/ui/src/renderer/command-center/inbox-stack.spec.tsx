// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  inboxStoreOf,
  inboxViewOf,
  type InboxViewOverrides,
} from '../__fixtures__/inbox-store';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import {
  InboxCardsToggle,
  InboxStack,
  useInboxCardsHidden,
} from './inbox-stack';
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

/** The stack with its toggle, as the chat list holds them. */
function List({
  store,
  filter,
}: {
  store: InboxStore;
  filter: string;
}): React.JSX.Element {
  const [hidden, setHidden] = useInboxCardsHidden();
  return (
    <>
      <InboxCardsToggle store={store} hidden={hidden} onChange={setHidden} />
      <ul>
        <InboxStack store={store} filter={filter} hidden={hidden} />
      </ul>
    </>
  );
}

function draw(store: InboxStore, filter = 'all'): HTMLElement {
  return render(<List store={store} filter={filter} />);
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

  it('is one line under Waiting and Working, with no options to press', () => {
    for (const filter of ['waiting', 'working']) {
      const el = draw(inboxStoreOf(WAITS), filter);

      expect(slot(el, 'inbox-stack-deck')?.dataset.line).toBeDefined();
      expect(slot(el, 'inbox-stack-option')).toBeNull();
    }
  });

  it('hides and shows on this device, the toggle wearing the number while it is hidden', async () => {
    const store = inboxStoreOf(WAITS);
    const el = draw(store);
    const toggle = slot(el, 'inbox-cards-toggle')!;
    expect(el.querySelector('[data-slot="count-badge"]')).not.toBeNull();

    await press(toggle);
    expect(slot(el, 'inbox-stack-card')).toBeNull();
    expect(toggle.parentElement?.textContent).toBe('2');
    expect(toggle.getAttribute('aria-label')).toBe(
      'Show inbox cards, 2 need you',
    );

    const again = draw(store);
    await settle();
    expect(slot(again, 'inbox-stack-card')).toBeNull();

    await press(slot(again, 'inbox-cards-toggle'));
    expect(slot(again, 'inbox-stack-card')).not.toBeNull();
    expect(slot(again, 'inbox-cards-toggle')!.parentElement?.textContent).toBe(
      '',
    );
  });

  it('holds a placeholder while it first loads only where cards stood last time', () => {
    const loading = (): HTMLElement => draw(inboxStoreOf({ loaded: false }));

    expect(loading().querySelector('[role="status"]')).toBeNull();
    draw(inboxStoreOf(WAITS));
    expect(
      loading().querySelector('[role="status"]')?.getAttribute('aria-label'),
    ).toBe('Loading your inbox');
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
