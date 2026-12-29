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

import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import { mountRoots } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { foldToggleOf, pressFold, settledLineOf } from '../__tests__/receipt';
import { CardLayoutProvider } from '../components/transcript-card';
import { ApprovalCard } from './approval-card';
import { THREAD_QUESTION_CARD } from './geniro-tool';
import { PinnedRequests } from './pinned-requests';
import {
  readThreadQuestionRelay,
  threadQuestionRelayOfRow,
} from './thread-question-card';
import { ThreadContextReaderContext } from './thread-question-context';
import { ThreadOpenContext } from './thread-title';
import { ThreadUiMemoryContext } from './thread-ui-memory';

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

  it('offers Open chat where the view can open it, and shows the messages before the question expanded at once', async () => {
    const opened: string[] = [];
    const reader = vi.fn().mockResolvedValue([
      { seq: 4, role: 'user', text: 'Clear the cache' },
      { seq: 5, role: 'assistant', text: 'Two caches could be meant' },
    ]);
    act(() =>
      root.render(
        <ThreadOpenContext.Provider value={(runId) => opened.push(runId)}>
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
        </ThreadOpenContext.Provider>,
      ),
    );
    const actions = container.querySelector(
      '[data-slot="thread-question-actions"]',
    )!;
    const head = container.querySelector('[data-slot="thread-question-head"]')!;
    expect(
      actions.compareDocumentPosition(head) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-slot="thread-question-go"]')!
        .click(),
    );
    expect(opened).toEqual(['thread-1']);

    expect(reader).toHaveBeenCalledWith('thread-1', 'req-1');
    expect(
      container.querySelector<HTMLButtonElement>(
        '[data-slot="thread-question-show-context"]',
      )!.textContent,
    ).toBe('Show messages');
    expect(
      container.querySelector<HTMLElement>(
        '[data-slot="thread-question-context"]',
      )?.dataset.state,
    ).toBe('loading');

    await act(async () => {
      await Promise.resolve();
    });
    const shown = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-slot="thread-question-context-message"]',
      ),
    ];
    expect(shown.map((message) => message.dataset.role)).toEqual(['assistant']);
    expect(shown[0]!.textContent).toContain('Two caches could be meant');
    expect(
      head.compareDocumentPosition(shown[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(container.textContent).toContain('Which cache should I clear?');
  });

  it('previews the last message, opens them all on Show messages and folds back on Hide messages', async () => {
    const reader = vi.fn().mockResolvedValue([
      { seq: 4, role: 'user', text: 'Clear the cache' },
      { seq: 5, role: 'assistant', text: 'Two caches could be meant' },
    ]);
    act(() =>
      root.render(
        <ThreadContextReaderContext.Provider
          value={stubThreadContextReader(reader)}>
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={RELAYED_QUESTION}
            requestId="relay-1"
            verdict={null}
            onRespond={vi.fn()}
          />
        </ThreadContextReaderContext.Provider>,
      ),
    );
    await act(async () => {
      await Promise.resolve();
    });
    const toggle = (): HTMLButtonElement =>
      container.querySelector<HTMLButtonElement>(
        '[data-slot="thread-question-show-context"]',
      )!;

    const shown = (): number =>
      container.querySelectorAll(
        '[data-slot="thread-question-context-message"]',
      ).length;
    expect(shown()).toBe(1);
    expect(toggle().textContent).toBe('Show messages');

    act(() => toggle().click());
    expect(shown()).toBe(2);
    expect(toggle().textContent).toBe('Hide messages');

    act(() => toggle().click());
    expect(shown()).toBe(1);
    expect(reader).toHaveBeenCalledTimes(1);
  });

  it('says so when the thread’s messages cannot be read', async () => {
    act(() =>
      root.render(
        <ThreadContextReaderContext.Provider
          value={stubThreadContextReader(() =>
            Promise.reject(new Error('daemon down')),
          )}>
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={RELAYED_QUESTION}
            requestId="relay-1"
            verdict={null}
            onRespond={vi.fn()}
          />
        </ThreadContextReaderContext.Provider>,
      ),
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      container.querySelector<HTMLElement>(
        '[data-slot="thread-question-context"]',
      )?.dataset.state,
    ).toBe('failed');
  });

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

  it('docked, a relayed plan stands once, under the thread line and above the messages and the question', async () => {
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
    expect(
      pages[0]!.compareDocumentPosition(toggle) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      toggle.compareDocumentPosition(question) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('draws no way into the thread and no messages where the view can neither open the thread nor read it', () => {
    renderCard(RELAYED_QUESTION);
    expect(
      container.querySelector('[data-slot="thread-question-actions"]'),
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

  it('says it is no longer open when it closed with no answer, with no buttons', () => {
    renderCard(RELAYED_QUESTION, { expired: true });
    expect(container.textContent).toContain(
      'No longer open — answered in the chat, or its turn ended.',
    );
    expect(container.textContent).not.toContain('Redis');
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('reads nothing for a closed question on mount, and its messages on Show messages', async () => {
    const reader = vi.fn().mockResolvedValue([
      { seq: 4, role: 'user', text: 'Clear the cache' },
      { seq: 5, role: 'assistant', text: 'Two caches could be meant' },
    ]);
    act(() =>
      root.render(
        <ThreadContextReaderContext.Provider
          value={stubThreadContextReader(reader)}>
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={RELAYED_QUESTION}
            requestId="relay-1"
            verdict={null}
            expired
            onRespond={vi.fn()}
          />
        </ThreadContextReaderContext.Provider>,
      ),
    );
    await act(async () => {
      await Promise.resolve();
    });
    const showMessages = (): HTMLButtonElement =>
      container.querySelector<HTMLButtonElement>(
        '[data-slot="thread-question-show-context"]',
      )!;

    expect(reader).not.toHaveBeenCalled();
    expect(showMessages().textContent).toBe('Show messages');

    act(() => showMessages().click());
    expect(reader).toHaveBeenCalledTimes(1);
    expect(reader).toHaveBeenCalledWith('thread-1', 'req-1');
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      container.querySelectorAll(
        '[data-slot="thread-question-context-message"]',
      ),
    ).toHaveLength(2);
  });

  it.each([
    ['not-delivered', 'Not delivered — the chat no longer waited on this.'],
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

  it('folds an answered one into its question card alone, naming the thread, the question and the answer', () => {
    renderOpenable({ verdict: true, answer: 'Redis' });
    expect(card().dataset.folded).toBe('true');
    expect(card().dataset.state).toBe('answered');
    expect(settledLineOf(container)).toBe(
      'You answered · Billing cache · Redis',
    );
    expect(
      container.querySelector<HTMLElement>('[data-slot="question-card-toggle"]')
        ?.title,
    ).toContain('Which cache should I clear?');
    expect(
      container.querySelector('[data-slot="thread-question-label"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-slot="thread-question-head"]'),
    ).toBeNull();
    expect(button('Open chat')).toBeUndefined();
    expect(
      container.querySelectorAll('[data-slot="question-card-toggle"]'),
    ).toHaveLength(1);
  });

  it('draws the pages a folded answered card was asked about inside its question card, and none for a relay written before attachments', async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () =>
        Promise.resolve([
          {
            artifactId: 'plan',
            version: 1,
            title: 'Plan',
            summary: null,
            key: 'k',
          },
        ]),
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
      attachments: [
        { kind: 'artifact', artifactId: 'plan', title: 'Plan', version: 1 },
      ],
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

  it('opens the whole card with one press and folds it back with the next', () => {
    renderOpenable({ verdict: true, answer: 'Redis' });
    press();
    expect(card().dataset.folded).toBeUndefined();
    expect(slotText('thread-question-label')).toBe('Answered');
    expect(slotText('thread-question-title')).toBe('Billing cache');
    expect(button('Open chat')).toBeDefined();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(slotText('question-card-title')).toBe('Agent asks');

    press();
    expect(card().dataset.folded).toBe('true');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(button('Open chat')).toBeUndefined();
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

  it('still says when the answer did not reach the thread while folded', () => {
    renderOpenable({
      verdict: true,
      answer: 'Redis',
      outcome: 'not-delivered',
    });
    expect(card().dataset.folded).toBe('true');
    expect(container.textContent).toContain(
      'Not delivered — the chat no longer waited on this.',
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
