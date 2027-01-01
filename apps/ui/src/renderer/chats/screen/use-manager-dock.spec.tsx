// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { feedRow } from '../../__fixtures__/start-groups';
import { mountRoots } from '../../__tests__/mount-into-document';
import { stubPhoneViewport } from '../../__tests__/phone-viewport';
import { ApprovalCard } from '../approval-card';
import { PinnedRequests } from '../pinned-requests';
import { forgetThread, ThreadUiMemoryContext } from '../thread-ui-memory';
import { LEFT_ALONE_MS } from '../use-own-card-first';
import { PRESS_ON_ITS_WAY_MS } from '../use-unasked-card';
import { AnsweringContext, WorkAsksContext } from '../work-asks';
import { WorkAsk } from '../work-rows';
import type { ChatDockCard } from './chats-shared';
import { useManagerDock } from './use-manager-dock';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

const OWN: ChatDockCard = (() => {
  const payload = {
    id: 'req-own',
    toolName: 'AskUserQuestion',
    questions: [{ question: 'Start with what?' }],
  };
  return {
    id: 'own',
    kind: 'request',
    payload,
    seq: 1,
    row: feedRow('approval_request', payload, 'own'),
    entry: null,
  };
})();

const OWN_PERMISSION: ChatDockCard = {
  ...OWN,
  payload: {
    id: 'req-own',
    toolName: 'Bash',
    input: { command: 'pnpm db:migrate --env staging' },
  },
};

const question = (id: string): ChatDockCard => {
  const payload = {
    id: `req-${id}`,
    toolName: 'thread_question',
    input: {
      threadRunId: `run-${id}`,
      threadRequestId: `thread-req-${id}`,
      handle: id,
      threadTitle: `Chat ${id}`,
      toolName: 'AskUserQuestion',
      input: {},
      questions: [
        {
          question: `Which way, ${id}?`,
          options: [{ label: 'Left' }, { label: 'Right' }],
        },
      ],
    },
  };
  return {
    id,
    kind: 'request',
    payload,
    seq: 1,
    row: feedRow('approval_request', payload, id),
    entry: null,
  };
};

const respond = vi.fn<(...answered: unknown[]) => Promise<void>>();

function Screen({ cards }: { cards: readonly ChatDockCard[] }) {
  const parts = {
    composerDrafts: { attachments: { attachments: [] } },
    requestCards: {
      managerChat: true,
      startedRunIds: new Set(['run-a', 'run-untouched']),
    },
    entries: {
      renderRequestDockCard: ({ payload }: ChatDockCard) => {
        const { id, toolName, input } = payload as {
          id: string;
          toolName: string;
          input: unknown;
        };
        return (
          <ApprovalCard
            toolName={toolName}
            input={input}
            requestId={id}
            questions={undefined}
            verdict={null}
            answer={null}
            expired={false}
            onRespond={respond}
          />
        );
      },
    },
    signInParts: { dockShown: cards },
  } as unknown as Parameters<typeof useManagerDock>[0];
  const { own, others, asks, answeringInDock } = useManagerDock(parts);
  return (
    <WorkAsksContext.Provider value={asks}>
      <div data-slot="row">
        <WorkAsk runId="run-a" />
        <WorkAsk runId="run-untouched" />
      </div>
      {cards.length === 0 ? null : (
        <AnsweringContext.Provider value={answeringInDock}>
          <PinnedRequests
            requests={own}
            others={others}
            renderCard={(card) =>
              parts.entries.renderRequestDockCard(card as ChatDockCard)
            }
            askerOf={() => null}
          />
        </AnsweringContext.Provider>
      )}
    </WorkAsksContext.Provider>
  );
}

function draw(...cards: ChatDockCard[]) {
  const { root, container } = openRoot();
  const redraw = (...next: ChatDockCard[]): void =>
    act(() =>
      root.render(
        <ThreadUiMemoryContext.Provider value="manager-run">
          <Screen cards={next} />
        </ThreadUiMemoryContext.Provider>,
      ),
    );
  redraw(...cards);
  const all = <E extends HTMLElement>(selector: string): E[] => [
    ...container.querySelectorAll<E>(selector),
  ];
  return {
    redraw,
    all,
    openCard: () =>
      all(
        '[data-slot="pinned-request-cards"]:not([hidden]) [data-dock-card]:not([hidden])',
      )[0]?.dataset.dockCard ?? null,
    cardsOfA: (place: 'row' | 'pinned-request') =>
      all(`[data-slot="${place}"] [data-run="run-a"]`).length,
    openOthers: () =>
      act(() => all('button[data-part="others"]:not([hidden])')[0]!.click()),
    fold: () => act(() => all('[data-slot="pinned-request-fold"]')[0]!.click()),
  };
}

const type = (field: HTMLTextAreaElement, text: string): void =>
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('useManagerDock', () => {
  beforeEach(() => forgetThread('manager-run'));

  it('opens what other chats ask by itself, a card that arrives taking no place of the one being read', () => {
    const { redraw, openCard } = draw(question('b'));
    expect(openCard()).toBe('b');
    redraw(question('b'), question('c'));
    expect(openCard()).toBe('b');
    redraw(question('c'));
    expect(openCard()).toBe('c');
  });

  it('keeps folded what the user folded, through updates, answers and a return to the chat, until a new request comes', () => {
    const { redraw, fold, openCard } = draw(question('b'), question('c'));
    fold();
    expect(openCard()).toBeNull();
    redraw(question('b'), question('c'));
    expect(openCard()).toBeNull();
    redraw(question('b'));
    expect(openCard()).toBeNull();

    const back = draw(question('b'));
    expect(back.openCard()).toBeNull();
    back.redraw(question('b'), question('d'));
    expect(back.openCard()).toBe('d');
    back.redraw(question('b'));
    expect(back.openCard()).toBeNull();
  });

  it('shows the Manager’s own card first, and the others by themselves once it is answered, unless they were folded', () => {
    const { redraw, openCard, openOthers, all, fold } = draw(
      OWN,
      question('b'),
    );
    expect(openCard()).toBe('own');
    openOthers();
    expect(openCard()).toBe('b');
    act(() => all('button[data-part="own"]:not([hidden])')[0]!.click());
    expect(openCard()).toBe('own');
    redraw(question('b'));
    expect(openCard()).toBe('b');

    fold();
    redraw(OWN, question('b'));
    expect(openCard()).toBe('own');
    redraw(question('b'));
    expect(openCard()).toBeNull();
  });

  describe('the Manager’s own question that arrives while a card of another chat is open', () => {
    const answerTo = (all: ReturnType<typeof draw>['all'], id: string) =>
      all<HTMLTextAreaElement>(`[data-dock-card="${id}"] textarea`)[0]!;
    const allow = (all: ReturnType<typeof draw>['all']): HTMLElement =>
      all('[data-dock-card="own"] button').find(
        ({ textContent }) => textContent === 'Allow',
      )!;
    const touch = (on: Element, type: string, fingers: number): void => {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, 'touches', {
        value: Array.from({ length: fingers }),
      });
      act(() => void on.dispatchEvent(event));
    };
    const wait = (ms: number): void =>
      act(() => void vi.advanceTimersByTime(ms));
    const atOpenCard = (...cards: ChatDockCard[]) => {
      vi.useFakeTimers();
      onTestFinished(() => void vi.useRealTimers());
      const drawn = draw(...cards);
      wait(LEFT_ALONE_MS);
      return drawn;
    };

    it('comes first at once, and what was typed in the other card is there when it opens again', () => {
      const { redraw, openCard, openOthers, all } = atOpenCard(question('b'));
      type(answerTo(all, 'b'), 'Left, but slowly');
      wait(LEFT_ALONE_MS);

      redraw(OWN, question('b'));
      expect(openCard()).toBe('own');
      openOthers();
      expect(openCard()).toBe('b');
      expect(answerTo(all, 'b').value).toBe('Left, but slowly');
      wait(LEFT_ALONE_MS * 5);
      expect(openCard()).toBe('b');
    });

    it('waits while an answer is typed, and comes once the field is left', () => {
      const { redraw, openCard, all } = atOpenCard(question('b'));
      answerTo(all, 'b').focus();
      wait(LEFT_ALONE_MS * 5);

      redraw(OWN, question('b'));
      wait(LEFT_ALONE_MS * 5);
      expect(openCard()).toBe('b');
      expect(document.activeElement).toBe(answerTo(all, 'b'));

      act(() => answerTo(all, 'b').blur());
      expect(openCard()).toBe('b');
      wait(LEFT_ALONE_MS * 2);
      expect(openCard()).toBe('own');
    });

    it('waits while a finger rests on the card, and comes once it is lifted', () => {
      const { redraw, openCard, all } = atOpenCard(question('b'));
      const card = all('[data-dock-card="b"]')[0]!;
      touch(card, 'touchstart', 1);

      redraw(OWN, question('b'));
      wait(LEFT_ALONE_MS * 5);
      expect(openCard()).toBe('b');

      touch(card, 'touchend', 0);
      expect(openCard()).toBe('b');
      wait(LEFT_ALONE_MS * 2);
      expect(openCard()).toBe('own');
    });

    it('never approves by a key or a tap meant for the card before it', async () => {
      const { redraw, openCard, all } = atOpenCard(
        question('c'),
        question('b'),
      );
      respond.mockReset();
      respond.mockResolvedValue(undefined);
      const arrow = all('[aria-label="Previous request"]')[0]!;
      arrow.focus();
      await act(async () => arrow.click());
      wait(LEFT_ALONE_MS);

      redraw(OWN_PERMISSION, question('c'), question('b'));
      expect(openCard()).toBe('own');
      expect(document.activeElement).toBe(all('[data-dock-card="own"]')[0]);

      const press = new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
      });
      act(() => void allow(all).dispatchEvent(press));
      expect(press.defaultPrevented).toBe(true);
      act(() => allow(all).click());
      expect(respond).not.toHaveBeenCalled();
      wait(PRESS_ON_ITS_WAY_MS);
      act(() => allow(all).click());
      expect(respond).toHaveBeenCalledTimes(1);
    });

    it('takes an answer at once when the user opened it', () => {
      const { all, openOthers } = atOpenCard(OWN_PERMISSION, question('b'));
      respond.mockReset();
      respond.mockResolvedValue(undefined);
      openOthers();
      act(() => all('button[data-part="own"]:not([hidden])')[0]!.click());
      act(() => allow(all).click());
      expect(respond).toHaveBeenCalledTimes(1);
    });

    it('comes before the next card of another chat once the one in hand is answered', () => {
      const { redraw, openCard, all } = atOpenCard(
        question('c'),
        question('b'),
      );
      answerTo(all, 'b').focus();
      redraw(OWN, question('c'), question('b'));
      expect(openCard()).toBe('b');
      redraw(OWN, question('c'));
      expect(openCard()).toBe('own');
    });
  });

  it('draws a started chat’s question once: in its row, and in the dock while that is open, with what was typed', () => {
    const { all, cardsOfA, openOthers, fold } = draw(
      question('a'),
      question('b'),
    );
    fold();
    expect([cardsOfA('row'), cardsOfA('pinned-request')]).toEqual([1, 0]);
    type(
      all<HTMLTextAreaElement>('[data-slot="row"] textarea')[0]!,
      'Left, but slowly',
    );

    openOthers();
    expect([cardsOfA('row'), cardsOfA('pinned-request')]).toEqual([0, 1]);
    expect(all('[data-slot="work-answer-below"]')[0]?.textContent).toBe(
      'Answer below',
    );
    expect(
      all<HTMLTextAreaElement>('[data-dock-card="a"] textarea')[0]!.value,
    ).toBe('Left, but slowly');

    fold();
    expect(
      all<HTMLTextAreaElement>('[data-slot="row"] textarea')[0]!.value,
    ).toBe('Left, but slowly');
  });

  it('keeps the card where its answer was pressed until it is refused, so it is never sent twice', async () => {
    let refuse: () => void = () => undefined;
    respond.mockImplementation(
      () =>
        new Promise((_, reject) => {
          refuse = () => reject(new Error('refused'));
        }),
    );
    const { all, cardsOfA, openOthers, fold } = draw(
      question('a'),
      question('b'),
    );
    fold();
    act(() =>
      all(
        '[data-slot="row"] [role="group"] button, [data-slot="row"] [data-option]',
      )[0]!.click(),
    );
    expect(respond).toHaveBeenCalledTimes(1);

    openOthers();
    expect([cardsOfA('row'), cardsOfA('pinned-request')]).toEqual([1, 0]);

    await act(async () => refuse());
    expect([cardsOfA('row'), cardsOfA('pinned-request')]).toEqual([0, 1]);
  });

  it('on a phone types the answer in the dock, focused in the press itself', () => {
    stubPhoneViewport();
    const { all, fold } = draw(question('b'), question('untouched'));
    fold();
    expect(all('[data-slot="row"] textarea')).toHaveLength(0);
    act(() => all('[data-slot="answer-below"]')[0]!.click());
    expect(document.activeElement).toBe(
      all('[data-dock-card="untouched"] textarea')[0],
    );
  });
});
