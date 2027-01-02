// @vitest-environment jsdom
import { act, useState } from 'react';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  type DockCard,
  foldsInManager,
  PinnedRequests,
  useDockSelection,
} from './pinned-requests';
import { useOneShotVerdict } from './use-one-shot-verdict';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

const relayed = (id: string, asks: object): DockCard => ({
  id,
  kind: 'request',
  payload: {
    id: `req-${id}`,
    toolName: 'thread_question',
    input: {
      threadRunId: `run-${id}`,
      handle: id,
      threadTitle: `Chat ${id}`,
      ...asks,
    },
  },
});
const asked = (id: string): DockCard =>
  relayed(id, {
    toolName: 'AskUserQuestion',
    questions: [{ question: `Which one, ${id}?` }],
  });
const OWN: DockCard = {
  id: 'own',
  kind: 'request',
  payload: { id: 'req-own', questions: [{ question: 'Start with what?' }] },
};
const NOWHERE: ReadonlySet<string> = new Set();

function Dock({
  own,
  others,
  elsewhere = NOWHERE,
}: {
  own: readonly DockCard[];
  others: readonly DockCard[];
  elsewhere?: ReadonlySet<string>;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [shownId, onShow] = useDockSelection(others);
  return (
    <div>
      <PinnedRequests
        requests={own}
        others={{
          requests: others,
          elsewhere: open ? NOWHERE : elsewhere,
          open,
          onOpenChange: setOpen,
          onYield: () => setOpen(false),
          shownId,
          onShow,
        }}
        renderCard={(card) => <textarea aria-label={card.id} />}
        askerOf={() => null}
      />
      <textarea data-slot="composer-field" />
    </div>
  );
}

function AnswerButton({ id }: { id: string }): React.JSX.Element {
  const { respond } = useOneShotVerdict(null, false, async () => undefined);
  return (
    <button type="button" onClick={() => respond(true)}>
      {id}
    </button>
  );
}

/** What Chrome does to a pressed control while its answer is on the way: it takes the keyboard from it and disables it. */
const dropByDisabling = (button: HTMLButtonElement): Promise<void> =>
  act(async () => {
    button.blur();
    button.disabled = true;
  });

function draw(node: React.ReactNode): {
  el: HTMLElement;
  redraw: (node: React.ReactNode) => void;
} {
  const { root, container } = openRoot();
  const redraw = (next: React.ReactNode): void => act(() => root.render(next));
  redraw(node);
  return { el: container, redraw };
}

const lines = (el: HTMLElement): string[] =>
  [...el.querySelectorAll<HTMLElement>('button[data-part]:not([hidden])')].map(
    (line) => `${line.dataset.part}: ${line.textContent}`,
  );
const openCard = (el: HTMLElement): string | null =>
  el
    .querySelector(
      '[data-slot="pinned-request-cards"]:not([hidden]) [data-dock-card]:not([hidden]) textarea',
    )
    ?.getAttribute('aria-label') ?? null;
const press = (el: HTMLElement, selector: string): void =>
  act(() => el.querySelector<HTMLElement>(selector)!.click());

describe('foldsInManager', () => {
  it.each([
    [
      'a question',
      { toolName: 'AskUserQuestion', questions: [{ question: 'x' }] },
    ],
    ['a permission', { toolName: 'Bash', input: { command: 'ls' } }],
    ['a plan', { toolName: 'propose_plan', input: { plan: 'x' } }],
    ['a plugin', { toolName: 'save_plugin', input: {} }],
    ['a goal check', { toolName: 'goal_check', input: {} }],
  ])('folds %s of another chat', (_, asks) => {
    expect(foldsInManager(relayed('a', asks))).toBe(true);
  });

  it('never folds what the Manager itself asks', () => {
    expect(foldsInManager(OWN)).toBe(false);
    expect(
      foldsInManager({ payload: { toolName: 'thread_starts', input: {} } }),
    ).toBe(false);
  });
});

describe('PinnedRequests over the requests of other chats', () => {
  it('keeps the keyboard after an answer disables its button: on the next card, then in the message box', async () => {
    const dock = (ids: string[]): React.JSX.Element => (
      <div>
        <PinnedRequests
          requests={[]}
          others={{
            requests: ids.map(asked),
            elsewhere: NOWHERE,
            open: true,
            onOpenChange: () => undefined,
            onYield: () => undefined,
            shownId: ids[0],
            onShow: () => undefined,
          }}
          renderCard={(card) => <AnswerButton id={card.id} />}
          askerOf={() => null}
        />
        <textarea data-slot="composer-field" />
      </div>
    );
    const { el, redraw } = draw(dock(['a', 'b']));
    const answerIn = (id: string): HTMLButtonElement =>
      el.querySelector(`[data-dock-card="${id}"] button`)!;

    answerIn('a').focus();
    await act(async () => answerIn('a').click());
    await dropByDisabling(answerIn('a'));
    redraw(dock(['b']));
    expect(document.activeElement).toBe(answerIn('b'));

    await dropByDisabling(answerIn('b'));
    await act(async () => redraw(dock([])));
    expect(document.activeElement).toBe(
      el.querySelector('[data-slot="composer-field"]'),
    );
  });

  it('folded, holds them on one line that counts one that arrives, and leaves the message box alone', () => {
    const { el, redraw } = draw(<Dock own={[]} others={[asked('a')]} />);
    const field = el.querySelector<HTMLTextAreaElement>(
      '[data-slot="composer-field"]',
    )!;
    field.value = 'half a message';
    field.focus();
    expect(lines(el)).toEqual(['others: Waiting on you · 1 question']);

    redraw(<Dock own={[]} others={[asked('a'), asked('b')]} />);
    expect(lines(el)).toEqual(['others: Waiting on you · 2 questions']);
    expect(openCard(el)).toBeNull();
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('half a message');
  });

  it('counts a question that stands in its chat’s own row too', () => {
    const { el } = draw(
      <Dock
        own={[]}
        others={[asked('a'), asked('b')]}
        elsewhere={new Set(['a'])}
      />,
    );
    expect(lines(el)).toEqual(['others: Waiting on you · 2 questions']);
    expect(el.querySelector('[data-dock-card="a"]')).toBeNull();
    press(el, 'button[data-part="others"]');
    expect(el.querySelector('[data-dock-card="a"]')).not.toBeNull();
  });

  it('keeps the Manager’s own card open beside them, and shows one card at a time with nothing typed lost', () => {
    const { el } = draw(<Dock own={[OWN]} others={[asked('a')]} />);
    expect(openCard(el)).toBe('own');
    expect(lines(el)).toEqual(['others: Waiting on you · 1 question']);
    el.querySelector<HTMLTextAreaElement>('[aria-label="own"]')!.value = 'half';

    press(el, 'button[data-part="others"]:not([hidden])');
    expect(openCard(el)).toBe('a');
    expect(lines(el)).toEqual(['own: Manager asks: Start with what?']);

    press(el, 'button[data-part="own"]:not([hidden])');
    expect(openCard(el)).toBe('own');
    expect(
      el.querySelector<HTMLTextAreaElement>('[aria-label="own"]')!.value,
    ).toBe('half');
  });

  it('points the way to a card that came back with a reply until it was on screen, and leaves it in its place', () => {
    const back = relayed('c', {
      toolName: 'ask_user_question',
      questions: [{ question: 'Which one, c?' }],
      askedBack: { words: 'what is c?', reply: 'C is the cache.' },
    });
    const marks = (el: HTMLElement): string[] =>
      [
        ...el.querySelectorAll('button:not([hidden]) [data-slot="unseen-dot"]'),
      ].map(
        (dot) =>
          dot.closest('button')!.getAttribute('aria-label') ??
          dot.closest('button')!.textContent,
      );
    const { el, redraw } = draw(
      <Dock own={[OWN]} others={[asked('a'), asked('b')]} />,
    );
    expect(marks(el)).toEqual([]);
    redraw(<Dock own={[OWN]} others={[asked('a'), asked('b'), back]} />);
    expect(marks(el)).toEqual([
      'Waiting on you · 3 questions · 1 with a reply',
    ]);

    redraw(<Dock own={[]} others={[asked('a'), asked('b'), back]} />);
    press(el, 'button[data-part="others"]:not([hidden])');
    expect(openCard(el)).toBe('b');
    expect(marks(el)).toEqual(['Next request, a chat replied to you']);

    press(el, '[aria-label="Previous request"]');
    expect(openCard(el)).toBe('a');
    expect(marks(el)).toEqual(['Next request, a chat replied to you']);

    press(el, '[aria-label^="Next request"]');
    press(el, '[aria-label^="Next request"]');
    expect(openCard(el)).toBe('c');
    expect(marks(el)).toEqual([]);
    press(el, '[aria-label="Previous request"]');
    expect(marks(el)).toEqual([]);
  });

  it('shows the first card of a part that stood empty until then', () => {
    const { el, redraw } = draw(<Dock own={[]} others={[]} />);
    redraw(<Dock own={[]} others={[asked('a')]} />);
    redraw(<Dock own={[OWN]} others={[asked('a')]} />);
    expect(openCard(el)).toBe('own');
    press(el, 'button[data-part="others"]:not([hidden])');
    expect(openCard(el)).toBe('a');
  });

  it('opens each card at its start, so a plan is never approved from its foot', () => {
    const { el, redraw } = draw(
      <Dock own={[]} others={[asked('a'), asked('b'), asked('c')]} />,
    );
    press(el, 'button[data-part="others"]');
    const cards = el.querySelector('[data-slot="pinned-request-cards"]')!;
    cards.scrollTop = 452;
    redraw(<Dock own={[]} others={[asked('a'), asked('b')]} />);
    expect(openCard(el)).toBe('b');
    expect(cards.scrollTop).toBe(0);

    cards.scrollTop = 150;
    redraw(<Dock own={[]} others={[asked('a'), asked('b')]} />);
    expect(cards.scrollTop).toBe(150);
    press(el, '[aria-label="Previous request"]');
    expect(openCard(el)).toBe('a');
    expect(cards.scrollTop).toBe(0);
  });

  it('takes the keyboard from the line onto the card it opens, so Escape folds it again', () => {
    const { el } = draw(<Dock own={[OWN]} others={[asked('a')]} />);
    const line = el.querySelector<HTMLButtonElement>(
      'button[data-part="others"]:not([hidden])',
    )!;
    line.focus();
    act(() => line.click());
    const focused = document.activeElement as HTMLElement;
    expect(focused.dataset.dockCard).toBe('a');
    act(() => {
      focused.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(openCard(el)).toBe('own');
    expect((document.activeElement as HTMLElement).dataset.part).toBe('others');
  });

  it('folds back on Escape with the keyboard on its line, never on the page', () => {
    const { el } = draw(<Dock own={[]} others={[asked('a')]} />);
    press(el, 'button[data-part="others"]:not([hidden])');
    const answer = el.querySelector<HTMLTextAreaElement>('[aria-label="a"]')!;
    answer.focus();
    act(() => {
      answer.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(openCard(el)).toBeNull();
    expect((document.activeElement as HTMLElement).dataset.part).toBe('others');
  });
});
