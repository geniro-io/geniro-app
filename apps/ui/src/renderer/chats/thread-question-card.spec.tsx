// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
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
  STUB_PICTURE_DATA_URL,
  stubThreadContextReader,
} from '../__fixtures__/thread-context-reader';
import { mountRoots } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import {
  answerButtonsOf,
  foldToggleOf,
  pressFold,
  settledLineOf,
} from '../__tests__/receipt';
import { CardLayoutProvider } from '../components/transcript-card';
import { ApprovalCard, questionsOfRow } from './approval-card';
import { THREAD_QUESTION_CARD } from './geniro-tool';
import {
  KnownImageContext,
  LocalImageLoaderContext,
} from './local-image-loader';
import { PinnedRequests } from './pinned-requests';
import { addToHeldAnswer } from './question-draft';
import {
  readThreadQuestionRelay,
  threadQuestionRelayOfRow,
} from './thread-question-card';
import {
  type ThreadContextReader,
  ThreadContextReaderContext,
} from './thread-question-context';
import { ThreadOpenContext } from './thread-title';
import { forgetThread, ThreadUiMemoryContext } from './thread-ui-memory';
import { AnswerRefusalContext } from './use-question-answers';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const RELAYED_PERMISSION = {
  threadRunId: 'thread-1',
  threadRequestId: 'req-1',
  handle: 't3',
  threadTitle: 'Billing cache',
  toolName: 'Bash',
  input: { command: 'rm -rf build' },
};

const RELAYED_QUESTION = {
  ...RELAYED_PERMISSION,
  toolName: 'AskUserQuestion',
  input: {},
  questions: [
    {
      question: 'Which cache should I clear?',
      header: 'Cache',
      options: [
        { label: 'Redis', description: 'the shared one' },
        { label: 'Local', description: 'this machine only' },
      ],
      multiSelect: false,
    },
  ],
};

const PLAN = {
  artifactId: 'plan',
  version: 1,
  title: 'Plan',
  summary: null,
  key: 'k',
};

const PLAN_ATTACHED = {
  kind: 'artifact',
  artifactId: 'plan',
  title: 'Plan',
  version: 1,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  ({ root, container } = openRoot());
});

const openRoot = mountRoots();

const slotText = (name: string): string | null | undefined =>
  container.querySelector(`[data-slot="${name}"]`)?.textContent;

const button = (label: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent === label,
  );

function renderCard(
  input: unknown,
  over: Partial<React.ComponentProps<typeof ApprovalCard>> = {},
): ReturnType<typeof vi.fn> {
  const onRespond = vi.fn();
  act(() =>
    root.render(
      <ApprovalCard
        toolName={THREAD_QUESTION_CARD}
        input={input}
        requestId="relay-1"
        verdict={null}
        onRespond={onRespond}
        {...over}
      />,
    ),
  );
  return onRespond;
}

describe('a thread question relayed into the manager chat', () => {
  it('says why a relayed call shows no arguments, as its own chat does', () => {
    renderCard({
      ...RELAYED_PERMISSION,
      toolName: 'linear-list_teams: list_teams',
      input: null,
      inputNote: 'This call has no arguments.',
    });
    expect(slotText('input-note')).toBe('This call has no arguments.');
  });

  it('reads the relayed request off the row, and refuses one with no handle', () => {
    expect(readThreadQuestionRelay(RELAYED_QUESTION)).toEqual({
      threadRunId: 'thread-1',
      threadRequestId: 'req-1',
      handle: 't3',
      threadTitle: 'Billing cache',
      toolName: 'AskUserQuestion',
      input: {},
      questions: RELAYED_QUESTION.questions,
    });
    expect(
      readThreadQuestionRelay({ ...RELAYED_QUESTION, handle: '' }),
    ).toBeNull();
  });

  it('names the thread a row relays, and no thread for any other row', () => {
    expect(
      threadQuestionRelayOfRow({
        id: 'relay-1',
        toolName: THREAD_QUESTION_CARD,
        input: RELAYED_QUESTION,
      }),
    ).toMatchObject({ threadRunId: 'thread-1' });
    expect(
      threadQuestionRelayOfRow({
        id: 'req-1',
        toolName: 'AskUserQuestion',
        input: RELAYED_QUESTION,
      }),
    ).toBeNull();
  });

  const drawRead = (
    read: ThreadContextReader['read'],
    over: Partial<React.ComponentProps<typeof ApprovalCard>> = {},
    open: (runId: string) => void = () => undefined,
  ): void =>
    act(() =>
      root.render(
        <ThreadOpenContext.Provider value={open}>
          <ThreadContextReaderContext.Provider
            value={stubThreadContextReader(read)}>
            <ApprovalCard
              toolName={THREAD_QUESTION_CARD}
              input={RELAYED_QUESTION}
              requestId="relay-1"
              verdict={null}
              onRespond={vi.fn()}
              {...over}
            />
          </ThreadContextReaderContext.Provider>
        </ThreadOpenContext.Provider>,
      ),
    );
  const messagesToggle = (): HTMLButtonElement =>
    container.querySelector<HTMLButtonElement>(
      '[data-slot="thread-question-show-context"]',
    )!;
  const messagesShown = (): number =>
    container.querySelectorAll('[data-slot="thread-question-context-message"]')
      .length;
  const settle = (): Promise<void> =>
    act(async () => {
      await Promise.resolve();
    });

  it('opens the chat from its head, and reads the messages before the question only once they are asked for', async () => {
    const opened: string[] = [];
    const reader = vi.fn().mockResolvedValue([
      { seq: 4, role: 'user', text: 'Clear the cache' },
      { seq: 5, role: 'assistant', text: 'Two caches could be meant' },
    ]);
    drawRead(reader, {}, (runId) => opened.push(runId));

    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-slot="thread-question-go"]')!
        .click(),
    );
    expect(opened).toEqual(['thread-1']);
    expect(reader).not.toHaveBeenCalled();
    expect(messagesToggle().getAttribute('aria-expanded')).toBe('false');

    act(() => messagesToggle().click());
    await settle();
    expect(reader).toHaveBeenCalledExactlyOnceWith('thread-1', 'req-1');
    expect(messagesShown()).toBe(2);
    expect(messagesToggle().getAttribute('aria-expanded')).toBe('true');

    act(() => messagesToggle().click());
    expect(messagesShown()).toBe(0);
    expect(reader).toHaveBeenCalledTimes(1);
  });

  it('says so when the thread’s messages cannot be read', async () => {
    drawRead(() => Promise.reject(new Error('daemon down')));
    act(() => messagesToggle().click());
    await settle();
    expect(
      container.querySelector<HTMLElement>(
        '[data-slot="thread-question-context"]',
      )?.dataset.state,
    ).toBe('failed');
  });

  it.each([
    ['Retry', () => button('Retry')!],
    ['hiding and showing them', messagesToggle],
  ])(
    'reads the messages again after a read that failed, by %s, with the keyboard kept in the card’s head',
    async (_, press) => {
      const reader = vi
        .fn<ThreadContextReader['read']>()
        .mockRejectedValueOnce(new Error('503'))
        .mockResolvedValue([
          { seq: 5, role: 'assistant', text: 'Two caches could be meant' },
        ]);
      drawRead(reader);
      act(() => messagesToggle().click());
      await settle();
      expect(container.textContent).toContain(
        'Couldn’t load the chat’s messages.',
      );
      if (press === messagesToggle) {
        act(() => messagesToggle().click());
        expect(reader).toHaveBeenCalledTimes(1);
      }

      press().focus();
      act(() => press().click());
      await settle();
      expect(reader).toHaveBeenCalledTimes(2);
      expect(messagesShown()).toBe(1);
      expect(container.textContent).not.toContain('Couldn’t load');
      expect(document.activeElement).toBe(messagesToggle());
    },
  );

  it('docked above the composer, the one line naming the thread heads the question card, its messages folded between that line and the question', async () => {
    const reader = vi
      .fn()
      .mockResolvedValue([
        { seq: 5, role: 'assistant', text: 'Two caches could be meant' },
      ]);
    act(() =>
      root.render(
        <CardLayoutProvider value="docked">
          <ThreadContextReaderContext.Provider
            value={stubThreadContextReader(reader)}>
            <ApprovalCard
              toolName={THREAD_QUESTION_CARD}
              input={RELAYED_QUESTION}
              requestId="relay-1"
              verdict={null}
              onRespond={vi.fn()}
            />
          </ThreadContextReaderContext.Provider>
        </CardLayoutProvider>,
      ),
    );
    const question = container.querySelector<HTMLElement>(
      '[data-slot="question-card"]',
    )!;
    expect(question.textContent).toContain('Which cache should I clear?');
    expect(question.textContent).toContain('Redis');
    const head = container.querySelector<HTMLElement>(
      '[data-slot="thread-question-head"]',
    )!;
    const questionCard = container.querySelector<HTMLElement>(
      '[data-slot="thread-question-card"]',
    )!;
    expect(questionCard.contains(head)).toBe(true);
    expect(
      head.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      container.querySelectorAll('[data-slot="thread-question-head"]'),
    ).toHaveLength(1);
    expect(head.dataset.compact).toBe('true');
    expect(head.textContent).toContain('Billing cache');
    expect(head.textContent).not.toContain('questions');
    expect(head.textContent).not.toContain('Question for you');
    expect(head.textContent).not.toContain('Waiting on you');
    expect(
      container.querySelector('[data-slot="question-card-title"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-slot="thread-question-label"]'),
    ).toBeNull();
    expect(
      container
        .querySelector('[data-slot="thread-question-state"]')
        ?.getAttribute('aria-label'),
    ).toBe('needs you');
    const messagesToggle = container.querySelector<HTMLElement>(
      '[data-slot="thread-question-show-context"]',
    )!;
    expect(
      messagesToggle.compareDocumentPosition(question) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(reader).not.toHaveBeenCalled();

    act(() =>
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="thread-question-show-context"]',
        )!
        .click(),
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(reader).toHaveBeenCalledExactlyOnceWith('thread-1', 'req-1');
    expect(container.textContent).toContain('Two caches could be meant');
  });

  it('docked, only the line naming the thread leaves room for the dock’s controls, not the request under it', () => {
    act(() =>
      root.render(
        <CardLayoutProvider value="docked">
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={RELAYED_PERMISSION}
            requestId="relay-1"
            verdict={null}
            onRespond={vi.fn()}
          />
        </CardLayoutProvider>,
      ),
    );
    const noRoom = String.raw`.\[--dock-controls\:12px\]`;
    expect(
      container.querySelector('[data-slot="transcript-card"]')!.closest(noRoom),
    ).not.toBeNull();
    expect(
      container
        .querySelector('[data-slot="thread-question-head"]')!
        .closest(noRoom),
    ).toBeNull();
  });

  const STUCK = 'in-data-[slot=pinned-request-cards]:sticky';
  const RELAYED_KINDS: [string, object][] = [
    ['a question', RELAYED_QUESTION],
    ['a permission', RELAYED_PERMISSION],
    [
      'a plan',
      {
        ...RELAYED_PERMISSION,
        toolName: 'propose_plan',
        input: { title: 'Clear it', plan: '1. Stop the import' },
      },
    ],
    [
      'a team proposal',
      {
        ...RELAYED_PERMISSION,
        toolName: 'propose_team',
        input: {
          name: 'Dev Team',
          replaces: 'dev-team',
          yaml: 'name: Dev Team',
        },
      },
    ],
  ];
  it.each(
    RELAYED_KINDS.flatMap(([kind, input]) =>
      [true, false].map((phone) => [kind, phone ? 'phone' : 'desktop', input]),
    ),
  )(
    'docked, only the line naming the thread holds the top as %s scrolls on a %s',
    (_, client, input) => {
      if (client === 'phone') {
        stubPhoneViewport();
        onTestFinished(() => {
          vi.unstubAllGlobals();
        });
      }
      act(() =>
        root.render(
          <PinnedRequests
            requests={[{ id: 'relay-1', kind: 'request' as const }]}
            renderCard={({ id }) => (
              <ApprovalCard
                toolName={THREAD_QUESTION_CARD}
                input={input}
                requestId={id}
                verdict={null}
                onRespond={vi.fn()}
              />
            )}
            askerOf={() => null}
          />,
        ),
      );
      const stuck = [...container.querySelectorAll('[class]')].filter((el) =>
        el.classList.contains(STUCK),
      );
      expect(stuck).toHaveLength(1);
      expect(
        stuck[0]!.querySelector('[data-slot="thread-question-title"]'),
      ).not.toBeNull();
    },
  );

  it('docked, a relayed permission names the tool under the line naming its thread', () => {
    act(() =>
      root.render(
        <CardLayoutProvider value="docked">
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={{
              ...RELAYED_PERMISSION,
              toolName: 'Delete `src/a.ts`',
              input: { path: 'src/a.ts' },
            }}
            requestId="relay-1"
            verdict={null}
            onRespond={vi.fn()}
          />
        </CardLayoutProvider>,
      ),
    );
    expect(slotText('transcript-card-header')).toBe(
      'Agent wants to run a toolDelete `src/a.ts`',
    );
    expect(
      container.querySelectorAll('[data-slot="thread-question-head"]'),
    ).toHaveLength(1);
  });

  it('docked on a phone, the line naming the thread folds its whole name beside the dock’s controls, one press to the thread', () => {
    stubPhoneViewport();
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const open = vi.fn();
    const threadTitle = 'Clear the billing cache before the nightly import';
    act(() =>
      root.render(
        <ThreadOpenContext.Provider value={open}>
          <CardLayoutProvider value="docked">
            <ApprovalCard
              toolName={THREAD_QUESTION_CARD}
              input={{ ...RELAYED_PERMISSION, threadTitle }}
              requestId="relay-1"
              verdict={null}
              onRespond={vi.fn()}
            />
          </CardLayoutProvider>
        </ThreadOpenContext.Provider>,
      ),
    );
    const head = container.querySelector<HTMLElement>(
      '[data-slot="thread-question-head"]',
    )!;
    const presses = head.querySelectorAll('button');
    expect(presses).toHaveLength(1);
    const name = presses[0]!;
    expect(name.textContent).toContain(threadTitle);
    expect(name.className).not.toContain('truncate');
    expect(name.className).toContain('var(--dock-controls');
    expect(
      name.querySelector('[role="img"][aria-label="needs you"]'),
    ).not.toBeNull();
    act(() => name.click());
    expect(open).toHaveBeenCalledExactlyOnceWith('thread-1');
  });

  it('beside the dock’s step arrows on a phone, the name keeps off the first line rather than leave one word on it', () => {
    stubPhoneViewport();
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const draw = (ids: string[]): HTMLElement => {
      act(() =>
        root.render(
          <PinnedRequests
            requests={ids.map((id) => ({ id, kind: 'request' as const }))}
            renderCard={({ id }) => (
              <ApprovalCard
                toolName={THREAD_QUESTION_CARD}
                input={RELAYED_PERMISSION}
                requestId={id}
                verdict={null}
                onRespond={vi.fn()}
              />
            )}
            askerOf={() => null}
          />,
        ),
      );
      return container.querySelector<HTMLElement>(
        '[data-slot="thread-question-title"]',
      )!;
    };

    const name = draw(['relay-1', 'relay-2']);
    expect(name.className).toContain('in-data-steps:inline-block');
    expect(name.closest('[data-steps]')).not.toBeNull();
    expect(draw(['relay-1']).closest('[data-steps]')).toBeNull();
  });

  it('on a phone no press of a docked head reaches below its own edge, where the page card and the name’s next line stand', () => {
    stubPhoneViewport();
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    act(() =>
      root.render(
        <ThreadContextReaderContext.Provider
          value={stubThreadContextReader(() => Promise.resolve([]))}>
          <ThreadOpenContext.Provider value={vi.fn()}>
            <PinnedRequests
              requests={['relay-1', 'relay-2'].map((id) => ({
                id,
                kind: 'request' as const,
              }))}
              renderCard={({ id }) => (
                <ApprovalCard
                  toolName={THREAD_QUESTION_CARD}
                  input={RELAYED_PERMISSION}
                  requestId={id}
                  verdict={null}
                  onRespond={vi.fn()}
                />
              )}
              askerOf={() => null}
            />
          </ThreadOpenContext.Provider>
        </ThreadContextReaderContext.Provider>,
      ),
    );
    const classes = (selector: string): string =>
      container.querySelector(selector)!.className;

    for (const press of [
      '[data-slot="thread-question-title"]',
      '[aria-label="Previous request"]',
      '[aria-label="Next request"]',
      '[data-slot="pinned-request-fold"]',
    ]) {
      expect(classes(press), press).toContain('max-sm:after:bottom-0');
      expect(classes(press), press).not.toContain('max-sm:after:top-1/2');
    }
    expect(
      container.querySelector('[data-slot="thread-question-show-context"]')!
        .parentElement!.className,
    ).toContain('max-sm:[&>button]:after:bottom-0');
  });

  it('docked, a relayed plan stands once, between the thread line and the question', async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () =>
        Promise.resolve([
          {
            artifactId: 'plan',
            version: 1,
            title: 'План — привязать карточку к идущему треду',
            summary: null,
            key: 'k',
          },
        ]),
    });
    await act(async () => {
      root.render(
        <CardLayoutProvider value="docked">
          <ThreadContextReaderContext.Provider value={reader}>
            <ApprovalCard
              toolName={THREAD_QUESTION_CARD}
              input={{
                ...RELAYED_QUESTION,
                toolName: 'ask_user_question',
                attachments: [
                  {
                    kind: 'artifact',
                    artifactId: 'plan',
                    title: 'План — привязать карточку к идущему треду',
                    version: 1,
                  },
                ],
              }}
              requestId="relay-1"
              verdict={null}
              onRespond={vi.fn()}
            />
          </ThreadContextReaderContext.Provider>
        </CardLayoutProvider>,
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    const head = container.querySelector('[data-slot="thread-question-head"]')!;
    const question = container.querySelector('[data-slot="question-card"]')!;
    const toggle = container.querySelector(
      '[data-slot="thread-question-show-context"]',
    )!;
    const pages = [
      ...container.querySelectorAll('[data-slot="question-attachment"]'),
    ];
    expect(
      container.querySelector('[data-slot="question-pages-head-link"]'),
    ).toBeNull();
    expect(pages).toHaveLength(1);
    expect(
      head.compareDocumentPosition(pages[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(head.contains(toggle)).toBe(true);
    expect(
      pages[0]!.compareDocumentPosition(question) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('settled, keeps the note the user typed beside the button in sight, folded', () => {
    renderCard(
      {
        ...RELAYED_QUESTION,
        toolName: 'propose_plan',
        questions: [],
        input: {
          title: 'Clear the cache',
          steps: [{ title: 'Drop the keys' }],
        },
      },
      { verdict: false, answer: 'keep the sessions' },
    );

    expect(slotText('receipt-verb')).toBe('You declined');
    expect(slotText('receipt-note')).toContain('keep the sessions');
  });

  it('draws no way into the thread and no messages where the view can neither open the thread nor read it', () => {
    renderCard(RELAYED_QUESTION);
    expect(
      container.querySelector('[data-slot="thread-question-go"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-slot="thread-question-show-context"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-slot="thread-question-context"]'),
    ).toBeNull();
  });

  it('draws the question a relay carries only in its input as a question, never as raw JSON', () => {
    renderCard({
      ...RELAYED_PERMISSION,
      toolName: 'ask_user_question',
      input: {
        title: 'Which source?',
        questions: RELAYED_QUESTION.questions,
      },
    });
    expect(
      container.querySelector('[data-slot="question-card"]'),
    ).not.toBeNull();
    expect(container.textContent).toContain('Which cache should I clear?');
    expect(container.textContent).not.toContain('"questions"');
  });

  it('answers through the card’s own verdict, as the thread’s card would', () => {
    const onRespond = renderCard(RELAYED_PERMISSION);
    expect(container.textContent).toContain('rm -rf build');
    act(() => button('Don’t allow')!.click());
    expect(onRespond).toHaveBeenCalledWith(false);
  });

  it('closed with no answer, says so in two lines naming the chat and the question, and opens onto the whole question', () => {
    const question = 'Which cache should I clear?\n\nBoth hold prices.';
    renderCard(
      {
        ...RELAYED_QUESTION,
        questions: [{ ...RELAYED_QUESTION.questions[0], question }],
      },
      { expired: true },
    );
    expect(settledLineOf(container)).toBe(
      'No longer open · Billing cache · Which cache should I clear?',
    );
    expect(container.textContent).not.toContain('t3');
    expect(container.textContent).not.toContain('Both hold prices.');

    pressFold(container);
    expect(container.textContent).toContain('Both hold prices.');
    expect(container.textContent).toContain(
      'Answered in the chat, or its turn ended.',
    );
    expect(container.textContent).not.toContain('Redis');
    expect(answerButtonsOf(container)).toHaveLength(0);
  });

  it.each([
    ['closed with no answer', { expired: true }, true],
    ['answered', { verdict: true, answer: 'Redis' }, true],
    ['waiting', {}, false],
  ])(
    '%s, reads a picture its question names from the thread’s folder, never the manager’s',
    async (_, over, folded) => {
      localStorage.clear();
      const fromManager = vi.fn().mockResolvedValue(STUB_PICTURE_DATA_URL);
      const fromThread = vi.fn().mockResolvedValue(STUB_PICTURE_DATA_URL);
      const loaderFor = vi.fn(() => fromThread);
      const known = vi.fn(() => ({
        url: STUB_PICTURE_DATA_URL,
        refusal: null,
        size: { width: 1, height: 1 },
      }));
      act(() =>
        root.render(
          <LocalImageLoaderContext.Provider value={fromManager}>
            <KnownImageContext.Provider value={known}>
              <ThreadContextReaderContext.Provider
                value={stubThreadContextReader(() => Promise.resolve([]), {
                  loadImage: loaderFor,
                })}>
                <ApprovalCard
                  toolName={THREAD_QUESTION_CARD}
                  input={{
                    ...RELAYED_QUESTION,
                    questions: [
                      {
                        ...RELAYED_QUESTION.questions[0],
                        question:
                          'Is it better?\n\n![Before](shots/before.png)',
                      },
                    ],
                  }}
                  requestId="relay-1"
                  verdict={null}
                  onRespond={vi.fn()}
                  {...over}
                />
              </ThreadContextReaderContext.Provider>
            </KnownImageContext.Provider>
          </LocalImageLoaderContext.Provider>,
        ),
      );
      if (folded) {
        pressFold(container);
      }
      await settle();

      expect(loaderFor).toHaveBeenCalledWith('thread-1');
      expect(fromThread).toHaveBeenCalledWith('shots/before.png');
      expect(fromManager).not.toHaveBeenCalled();
      expect(known).not.toHaveBeenCalled();
    },
  );

  it('closed with no answer, shows the pages it was asked about once opened', async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () => Promise.resolve([PLAN]),
    });
    act(() =>
      root.render(
        <ThreadContextReaderContext.Provider value={reader}>
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={{
              ...RELAYED_QUESTION,
              toolName: 'ask_user_question',
              attachments: [PLAN_ATTACHED],
            }}
            requestId="relay-1"
            verdict={null}
            expired
            onRespond={vi.fn()}
          />
        </ThreadContextReaderContext.Provider>,
      ),
    );
    const pages = (): number =>
      container.querySelectorAll('[data-slot="question-attachment"]').length;
    expect(pages()).toBe(0);
    pressFold(container);
    await settle();
    expect(pages()).toBe(1);
  });

  it('closed with no answer, names a permission by its command', () => {
    renderCard(RELAYED_PERMISSION, { expired: true });
    expect(settledLineOf(container)).toBe(
      'No longer open · Billing cache · rm -rf build',
    );
  });

  it('closed with an answer never sent, keeps it in sight with its Send as a message while folded', () => {
    localStorage.clear();
    onTestFinished(() => localStorage.clear());
    const onSendAsMessage = vi.fn();
    const draw = (expired: boolean): void =>
      act(() =>
        root.render(
          <CardLayoutProvider value={expired ? 'chat' : 'docked'}>
            <ApprovalCard
              toolName={THREAD_QUESTION_CARD}
              input={{
                ...RELAYED_QUESTION,
                questions: [
                  { ...RELAYED_QUESTION.questions[0], multiSelect: true },
                ],
              }}
              requestId="relay-held"
              verdict={null}
              expired={expired}
              onRespond={vi.fn()}
              onSendAsMessage={onSendAsMessage}
            />
          </CardLayoutProvider>,
        ),
      );
    draw(false);
    act(() =>
      [...container.querySelectorAll('button')]
        .find((candidate) => candidate.textContent?.startsWith('Redis'))!
        .click(),
    );
    draw(true);

    expect(foldToggleOf(container)?.getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(settledLineOf(container)).toContain('Answer not sent');
    act(() => button('Send as a message')!.click());
    expect(onSendAsMessage.mock.calls[0]?.[0].text).toContain('Redis');
  });

  describe('an answer never sent', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => localStorage.clear());

    const questions = [{ ...RELAYED_QUESTION.questions[0], multiSelect: true }];

    function draw(
      requestId: string,
      onSendAsMessage: () => Promise<void>,
      expired: boolean,
    ): void {
      act(() =>
        root.render(
          <ThreadUiMemoryContext.Provider value="manager-run">
            <CardLayoutProvider value={expired ? 'chat' : 'docked'}>
              <ApprovalCard
                toolName={THREAD_QUESTION_CARD}
                input={{ ...RELAYED_QUESTION, questions }}
                requestId={requestId}
                verdict={null}
                expired={expired}
                onRespond={vi.fn()}
                onSendAsMessage={onSendAsMessage}
              />
            </CardLayoutProvider>
          </ThreadUiMemoryContext.Provider>,
        ),
      );
    }

    const pickRedis = (): void =>
      act(() =>
        [...container.querySelectorAll('button')]
          .find((candidate) => candidate.textContent?.startsWith('Redis'))!
          .click(),
      );

    /** Answers while the request waits, then draws it closed in the feed. */
    function closeWithAnswer(
      requestId: string,
      onSendAsMessage: () => Promise<void>,
      give: () => void = pickRedis,
    ): void {
      draw(requestId, onSendAsMessage, false);
      give();
      draw(requestId, onSendAsMessage, true);
    }

    /** The closed request as a feed loaded again draws it. */
    function drawAnew(
      requestId: string,
      onSendAsMessage: () => Promise<void>,
    ): void {
      act(() => root.unmount());
      root = openRoot(container).root;
      draw(requestId, onSendAsMessage, true);
    }

    it('goes away with one Hide, before any refusal, stays away after the feed is drawn anew, and is still there to send once the row is opened', () => {
      const send = vi.fn().mockResolvedValue(undefined);
      closeWithAnswer('relay-hide', send);
      act(() => button('Hide')!.click());
      expect(settledLineOf(container)).toContain('No longer open');
      expect(button('Send as a message')).toBeUndefined();

      drawAnew('relay-hide', send);
      expect(settledLineOf(container)).toContain('No longer open');

      pressFold(container);
      expect(container.textContent).toContain('Redis');
      expect(button('Hide')).toBeUndefined();
      act(() => button('Send as a message')!.click());
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('names why a refused answer did not go, and one Hide puts both away', () => {
      const forget = vi.fn();
      const draw = (refused: boolean): void =>
        act(() =>
          root.render(
            <ThreadUiMemoryContext.Provider value="manager-run">
              <AnswerRefusalContext.Provider
                value={
                  refused
                    ? { reason: 'Not sent: it closed', closed: true, forget }
                    : null
                }>
                <ApprovalCard
                  toolName={THREAD_QUESTION_CARD}
                  input={RELAYED_PERMISSION}
                  requestId="relay-refused"
                  verdict={null}
                  expired
                  onRespond={vi.fn()}
                />
              </AnswerRefusalContext.Provider>
            </ThreadUiMemoryContext.Provider>,
          ),
        );
      draw(true);
      expect(settledLineOf(container)).toContain('Answer not sent');
      expect(container.textContent).toContain('Not sent: it closed');
      expect(button('Send as a message')).toBeUndefined();

      act(() => button('Hide')!.click());
      expect(forget).toHaveBeenCalledTimes(1);
      draw(false);
      expect(settledLineOf(container)).toContain('No longer open');
      expect(container.textContent).not.toContain('Not sent: it closed');
    });

    it('reads Sent as a message once the chat has it, and keeps the answer with the reason when it could not go', async () => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new Error('no connection'))
        .mockResolvedValueOnce(undefined);
      closeWithAnswer('relay-send', send);
      await act(async () => button('Send as a message')!.click());
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      expect(settledLineOf(container)).toContain('Answer not sent');
      expect(container.textContent).toContain('Redis');

      await act(async () => button('Send as a message')!.click());
      expect(settledLineOf(container)).toBe(
        'Sent as a message · Billing cache · Redis',
      );
      expect(button('Send as a message')).toBeUndefined();
    });

    it('still says what went out after the feed is drawn anew, folded and open, until its chat is gone', async () => {
      const send = vi.fn().mockResolvedValue(undefined);
      closeWithAnswer('relay-sent', send);
      await act(async () => button('Send as a message')!.click());

      drawAnew('relay-sent', send);
      expect(settledLineOf(container)).toBe(
        'Sent as a message · Billing cache · Redis',
      );
      pressFold(container);
      expect(slotText('sent-answer')).toBe('Redis');

      forgetThread('thread-1');
      drawAnew('relay-sent', send);
      expect(settledLineOf(container)).toContain('No longer open');
    });

    it('counts the pictures of an answer sent with no words', async () => {
      const send = vi.fn().mockResolvedValue(undefined);
      closeWithAnswer('relay-pictures', send, () =>
        act(() => {
          addToHeldAnswer({
            runId: 'thread-1',
            requestId: 'req-1',
            questions: questionsOfRow({ questions }),
            images: [
              {
                key: 'picture',
                mediaType: 'image/png',
                data: STUB_PICTURE_DATA_URL.split(',')[1]!,
                preview: STUB_PICTURE_DATA_URL,
                name: 'picture.png',
                owner: null,
              },
            ],
          });
        }),
      );
      await act(async () => button('Send as a message')!.click());
      expect(settledLineOf(container)).toBe(
        'Sent as a message · Billing cache · 1 image',
      );
    });
  });

  it('reads nothing for a closed question until it is opened and its messages asked for', async () => {
    const reader = vi.fn().mockResolvedValue([
      { seq: 4, role: 'user', text: 'Clear the cache' },
      { seq: 5, role: 'assistant', text: 'Two caches could be meant' },
    ]);
    drawRead(reader, { expired: true });
    expect(messagesToggle()).toBeNull();
    pressFold(container);
    await settle();
    expect(reader).not.toHaveBeenCalled();

    act(() => messagesToggle().click());
    await settle();
    expect(reader).toHaveBeenCalledExactlyOnceWith('thread-1', 'req-1');
    expect(messagesShown()).toBe(2);
  });

  it.each([
    [
      'not-delivered',
      'Not delivered — the chat did not take this. If it still waits, it asks again.',
    ],
    [
      'unconfirmed',
      'Geniro restarted and cannot confirm the chat took this. Open the chat to check.',
    ],
    ['waiting', 'Not with the chat yet — it goes when its current work ends.'],
    [
      'not-sent',
      'Not sent — the chat stopped before it took this. Open the chat to send it again.',
    ],
    ['delivered', undefined],
  ])('says what became of an answer that is %s', (outcome, words) => {
    renderCard(RELAYED_PERMISSION, { verdict: true, outcome });
    expect(
      container.querySelector('[data-slot="thread-question-delivery"]')
        ?.textContent,
    ).toBe(words);
  });

  it('keeps the question answerable, with the page said not loaded, when the thread’s page listing cannot be read', async () => {
    const onRespond = vi.fn();
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () => Promise.reject(new Error('listing unreadable')),
    });
    await act(async () => {
      root.render(
        <ThreadContextReaderContext.Provider value={reader}>
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={{
              ...RELAYED_QUESTION,
              toolName: 'ask_user_question',
              attachments: [
                {
                  kind: 'artifact',
                  artifactId: 'plan',
                  title: 'Plan',
                  version: 1,
                },
              ],
            }}
            requestId="relay-1"
            verdict={null}
            onRespond={onRespond}
          />
        </ThreadContextReaderContext.Provider>,
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    const chip = container.querySelector('[data-slot="question-attachment"]');
    expect(chip?.getAttribute('data-state')).toBe('unread');
    expect(chip?.querySelector('button')?.getAttribute('aria-label')).toBe(
      'Plan, version 1, couldn’t be loaded. Retry',
    );
    expect(container.querySelector('iframe')).toBeNull();
    const redis = [...container.querySelectorAll('button')].find((candidate) =>
      candidate.textContent?.startsWith('Redis'),
    );
    act(() => redis!.click());
    expect(onRespond).toHaveBeenCalledWith(true, 'Redis');
  });

  it('draws an answerable permission card when the relay cannot be read', () => {
    const onRespond = renderCard({});
    expect(
      container.querySelector('[data-slot="thread-question-card"]'),
    ).toBeNull();
    act(() => button('Don’t allow')!.click());
    expect(onRespond).toHaveBeenCalledWith(false);
  });
});

describe('a relayed question once settled', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    localStorage.clear();
  });

  const card = (): HTMLElement =>
    container.querySelector<HTMLElement>('[data-slot="thread-question-card"]')!;
  const toggle = (): HTMLButtonElement =>
    container.querySelector<HTMLButtonElement>(
      '[data-slot="question-card-toggle"]',
    )!;
  const press = (): void => act(() => toggle().click());

  function renderOpenable(
    over: Partial<React.ComponentProps<typeof ApprovalCard>>,
    input: unknown = RELAYED_QUESTION,
  ): void {
    act(() =>
      root.render(
        <ThreadOpenContext.Provider value={() => undefined}>
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={input}
            requestId="relay-1"
            verdict={null}
            onRespond={vi.fn()}
            {...over}
          />
        </ThreadOpenContext.Provider>,
      ),
    );
  }

  it('says an answered one in two lines: the chat with what came of it, then the answer', () => {
    const opened: string[] = [];
    act(() =>
      root.render(
        <ThreadOpenContext.Provider value={(runId) => opened.push(runId)}>
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={RELAYED_QUESTION}
            requestId="relay-1"
            verdict
            answer="Redis"
            onRespond={vi.fn()}
          />
        </ThreadOpenContext.Provider>,
      ),
    );
    expect(card().dataset.folded).toBe('true');
    expect(card().dataset.state).toBe('answered');
    expect(settledLineOf(container)).toBe(
      'You answered · Billing cache · Redis',
    );
    expect(
      container.querySelector('[data-slot="receipt-glyph"]')?.className,
    ).not.toContain('text-success');
    expect(
      container.querySelector<HTMLElement>('[data-receipt="detail"]')?.title,
    ).toContain('Which cache should I clear?');

    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-slot="thread-question-go"]')!
        .click(),
    );
    expect(opened).toEqual(['thread-1']);
    expect(card().dataset.folded).toBe('true');
  });

  it('holds the two lines and the pages of a folded answered card in one block, with no pages for a relay written before attachments', async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () => Promise.resolve([PLAN]),
    });
    const draw = (input: unknown) =>
      act(() => {
        root.render(
          <ThreadContextReaderContext.Provider value={reader}>
            <ThreadOpenContext.Provider value={() => undefined}>
              <ApprovalCard
                toolName={THREAD_QUESTION_CARD}
                input={input}
                requestId="relay-1"
                verdict={true}
                answer="Redis"
                onRespond={vi.fn()}
              />
            </ThreadOpenContext.Provider>
          </ThreadContextReaderContext.Provider>,
        );
      });
    draw({
      ...RELAYED_QUESTION,
      toolName: 'ask_user_question',
      attachments: [PLAN_ATTACHED],
    });
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(card().dataset.folded).toBe('true');
    const pages = card().querySelectorAll(
      '[data-slot="question-card"] [data-slot="question-attachment"] button',
    );
    expect(pages).toHaveLength(1);
    expect(pages[0]?.getAttribute('aria-label')).toBe('Plan, version 1');
    const block = pages[0]!.closest('[data-slot="question-card"]')!;
    expect(block.querySelector('[data-slot="receipt"]')).not.toBeNull();
    expect(block.className).toContain('bg-card');
    expect(block.className).not.toContain('bg-transparent');
    const answer = block.querySelector('[data-receipt="detail"]')!;
    const name = block.querySelector('[data-slot="receipt-name"]')!;
    expect(answer.textContent).toBe('Redis');
    expect(answer.parentElement!.contains(name)).toBe(false);
    expect(
      name.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      card().querySelectorAll('[data-slot="question-attachments"]'),
    ).toHaveLength(1);
    expect(
      card().querySelector(':scope > [data-slot="question-attachments"]'),
    ).toBeNull();
    expect(card().querySelector('iframe')).toBeNull();

    draw(RELAYED_QUESTION);
    expect(
      card().querySelectorAll('[data-slot="question-attachment"]'),
    ).toHaveLength(0);
  });

  it('shows the page of a skipped question only while its card is open', async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () => Promise.resolve([PLAN]),
    });
    act(() =>
      root.render(
        <ThreadContextReaderContext.Provider value={reader}>
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={{
              ...RELAYED_QUESTION,
              toolName: 'ask_user_question',
              attachments: [PLAN_ATTACHED],
            }}
            requestId="relay-1"
            verdict={false}
            onRespond={vi.fn()}
          />
        </ThreadContextReaderContext.Provider>,
      ),
    );
    const flush = (): Promise<void> =>
      act(async () => {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
      });
    const pages = (): number =>
      card().querySelectorAll('[data-slot="question-attachment"]').length;
    await flush();
    expect(settledLineOf(container)).toContain('You skipped');
    expect(pages()).toBe(0);

    press();
    await flush();
    expect(pages()).toBe(1);

    press();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(pages()).toBe(0);
  });

  it('opens the whole card with one press and folds it back with the next', () => {
    renderOpenable({ verdict: true, answer: 'Redis' });
    press();
    expect(card().dataset.folded).toBeUndefined();
    expect(settledLineOf(container)).toBe('You answered · Billing cache');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('Which cache should I clear?');

    press();
    expect(card().dataset.folded).toBe('true');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it.each([
    ['question', RELAYED_QUESTION],
    ['permission', RELAYED_PERMISSION],
  ])(
    'keeps keyboard focus on the fold control of an answered %s as it opens and folds',
    (_, input) => {
      renderCard(input, { verdict: true });
      foldToggleOf(container)!.focus();
      for (const expanded of ['true', 'false']) {
        pressFold(container);
        expect(document.activeElement).toBe(foldToggleOf(container));
        expect(document.activeElement?.getAttribute('aria-expanded')).toBe(
          expanded,
        );
      }
    },
  );

  it.each([
    [
      'an option’s own words are not written again under it',
      'Redis',
      undefined,
    ],
    [
      'the user’s own words stand under the question',
      'The one on staging',
      'The one on staging',
    ],
  ])('open, says once that it was answered: %s', (_, answer, words) => {
    renderOpenable({ verdict: true, answer });
    press();
    expect(
      container.querySelector('[data-slot="verdict-words"]')?.textContent,
    ).toBe(words);
    expect(container.textContent?.match(/You answered/g)).toHaveLength(1);
  });

  it('still says when the answer did not reach the thread while folded', () => {
    renderOpenable({
      verdict: true,
      answer: 'Redis',
      outcome: 'not-delivered',
    });
    expect(card().dataset.folded).toBe('true');
    expect(container.textContent).toContain(
      'Not delivered — the chat did not take this.',
    );
  });

  it('remembers the press in the manager chat across a remount, as a thread chat does', () => {
    const view = (
      <ThreadUiMemoryContext.Provider value="manager-run">
        <ApprovalCard
          toolName={THREAD_QUESTION_CARD}
          input={RELAYED_QUESTION}
          requestId="relay-remembered"
          verdict={true}
          answer="Redis"
          onRespond={vi.fn()}
        />
      </ThreadUiMemoryContext.Provider>
    );
    act(() => root.render(view));
    press();
    expect(card().dataset.folded).toBeUndefined();

    act(() => root.unmount());
    root = openRoot(container).root;
    act(() => root.render(view));
    expect(card().dataset.folded).toBeUndefined();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });
});
