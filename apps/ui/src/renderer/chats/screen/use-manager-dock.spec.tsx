// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { feedRow } from '../../__fixtures__/start-groups';
import { mountRoots } from '../../__tests__/mount-into-document';
import { stubPhoneViewport } from '../../__tests__/phone-viewport';
import { ApprovalCard } from '../approval-card';
import { PinnedRequests } from '../pinned-requests';
import { AnsweringContext, WorkAsksContext } from '../work-asks';
import { WorkAsk } from '../work-rows';
import type { ChatDockCard } from './chats-shared';
import { useManagerDock } from './use-manager-dock';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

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
    act(() => root.render(<Screen cards={next} />));
  redraw(...cards);
  const all = <E extends HTMLElement>(selector: string): E[] => [
    ...container.querySelectorAll<E>(selector),
  ];
  return {
    redraw,
    all,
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
  it('draws a started chat’s question once: in its row, and in the dock while that is open, with what was typed', () => {
    const { all, cardsOfA, openOthers, fold } = draw(
      question('a'),
      question('b'),
    );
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
    const { all, cardsOfA, openOthers } = draw(question('a'), question('b'));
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

  it('comes back folded once every request of other chats was answered', () => {
    const { redraw, openOthers, cardsOfA } = draw(question('a'));
    openOthers();
    expect(cardsOfA('pinned-request')).toBe(1);
    redraw();
    redraw(question('a'));
    expect([cardsOfA('row'), cardsOfA('pinned-request')]).toEqual([1, 0]);
  });

  it('on a phone types the answer in the dock, focused in the press itself', () => {
    stubPhoneViewport();
    const { all } = draw(question('b'), question('untouched'));
    expect(all('[data-slot="row"] textarea')).toHaveLength(0);
    act(() => all('[data-slot="answer-below"]')[0]!.click());
    expect(document.activeElement).toBe(
      all('[data-dock-card="untouched"] textarea')[0],
    );
  });
});
