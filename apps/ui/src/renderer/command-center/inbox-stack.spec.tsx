// @vitest-environment jsdom
import { act } from 'react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import {
  inboxStoreOf,
  inboxViewOf,
  type InboxViewOverrides,
} from '../__fixtures__/inbox-store';
import { fillStorage } from '../__tests__/full-storage';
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

function draw(
  store: InboxStore,
  { filter = 'all', hidden = false, onOpenManager = vi.fn() } = {},
): HTMLElement {
  return render(
    <ul>
      <InboxStack
        store={store}
        filter={filter}
        hidden={hidden}
        managerActive={false}
        onOpenManager={onOpenManager}
      />
    </ul>,
  );
}

/** Lets the stack's queued turn (shown or hidden) happen. */
async function settle(): Promise<void> {
  await act(async () => undefined);
}

/** Past the turn in which the list takes the card's place. */
const moved = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 50);
  });

const slot = (el: ParentNode, name: string): HTMLElement | null =>
  el.querySelector<HTMLElement>(`[data-slot="${name}"]`);

const press = async (el: HTMLElement | null | undefined): Promise<void> => {
  await act(async () => el!.click());
  await settle();
};

describe('InboxStack', () => {
  it('still draws its card on a device whose storage is full', () => {
    onTestFinished(fillStorage());

    const el = draw(inboxStoreOf(WAITS));

    expect(slot(el, 'inbox-stack-card')).not.toBeNull();
  });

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
        { filter },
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

  it('never looks like an empty Inbox before it was read, and holds the room its cards took last time', () => {
    const loading = (): HTMLElement => draw(inboxStoreOf({ loaded: false }));
    const placeholder = (el: HTMLElement): Element | null =>
      el.querySelector('[aria-label="Loading what needs you"]');
    const roomForMore = (el: HTMLElement): boolean =>
      slot(el, 'inbox-stack-deck')!.classList.contains('pb-[14px]');

    const first = loading();
    expect(placeholder(first)).not.toBeNull();
    expect(roomForMore(first)).toBe(false);

    draw(inboxStoreOf(WAITS));
    const again = loading();
    expect(placeholder(again)).not.toBeNull();
    expect(roomForMore(again)).toBe(true);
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
    expect(el.textContent).not.toContain('Nothing needs you');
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

  it('opens the manager from its head and the card from the card, each press its own', async () => {
    const store = inboxStoreOf(WAITS);
    const onOpenManager = vi.fn();
    const el = draw(store, { onOpenManager });

    await press(slot(el, 'manager-row')!.querySelector('button'));
    expect(onOpenManager).toHaveBeenCalledTimes(1);
    expect(store.opening.get()).toBeNull();

    await press(slot(el, 'inbox-stack-open'));
    expect(onOpenManager).toHaveBeenCalledTimes(1);
    expect(store.opening.get()).toEqual({ key: QUESTION.key, option: null });
  });

  it('leaves the manager alone once the last card is dealt with, but only after the window it was dealt with in closed', async () => {
    vi.useFakeTimers();
    const store = inboxStoreOf(WAITS);
    const el = draw(store);
    const pass = async (change: () => void): Promise<void> => {
      await act(async () => {
        change();
        await vi.advanceTimersByTimeAsync(400);
      });
    };

    await pass(() => store.opening.set({ key: QUESTION.key, option: null }));
    await pass(() => store.view.set(inboxViewOf()));
    expect(slot(el, 'inbox-stack-card')).not.toBeNull();
    expect(slot(el, 'inbox-stack-count')).toBeNull();

    await pass(() => store.opening.set(null));
    expect(slot(el, 'inbox-stack-card')).toBeNull();
    expect(slot(el, 'manager-row')).not.toBeNull();
  });

  it('hands the keyboard to the manager when the card that held it is answered on another device', async () => {
    const store = inboxStoreOf(WAITS);
    const el = draw(store);
    await act(moved);
    slot(el, 'inbox-stack-open')!.focus();

    await act(async () => {
      store.view.set(inboxViewOf());
      await moved();
    });

    expect(slot(el, 'inbox-stack-card')).toBeNull();
    expect(document.activeElement).toBe(
      slot(el, 'manager-row')!.querySelector('button'),
    );
  });

  it('leaves the keyboard where the user moved it before the last card went', async () => {
    const store = inboxStoreOf(WAITS);
    const el = draw(store);
    const field = document.createElement('input');
    document.body.append(field);
    const leaves = async (): Promise<void> => {
      await act(async () => {
        store.view.set(inboxViewOf());
        await moved();
      });
      expect(slot(el, 'inbox-stack-card')).toBeNull();
    };

    slot(el, 'inbox-stack-open')!.focus();
    field.focus();
    await leaves();
    expect(document.activeElement).toBe(field);

    await act(async () => {
      store.view.set(inboxViewOf(WAITS));
      await moved();
    });
    slot(el, 'inbox-stack-open')!.focus();
    await act(async () => slot(el, 'inbox-stack-open')!.blur());
    await leaves();
    expect(document.activeElement).toBe(document.body);
    field.remove();
  });

  it('keeps the manager in the list while the cards are switched off', () => {
    const el = draw(inboxStoreOf(WAITS), { hidden: true });

    expect(slot(el, 'inbox-stack-card')).toBeNull();
    expect(slot(el, 'manager-row')).not.toBeNull();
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

  it('draws no work going on while the chat’s machine does not answer', () => {
    const el = draw(
      inboxStoreOf({
        ...WAITS,
        stack: {
          ...QUESTION,
          kind: 'decision',
          options: [],
          still: {
            status: 'running',
            silent: true,
            words: 'No answer. Working as of 8:36 PM',
            short: 'No answer',
          },
        },
      }),
    );

    const mark = slot(el, 'inbox-stack-still')!.previousElementSibling!;
    expect(mark.classList).toContain('lucide-circle');
  });
});
