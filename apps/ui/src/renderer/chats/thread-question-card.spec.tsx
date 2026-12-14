// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import { openFold, pressFold } from '../__tests__/receipt';
import {
  bareThreadIdentity,
  type ThreadIdentity,
} from '../components/thread-head';
import { CardLayoutProvider } from '../components/transcript-card';
import type { DaemonApis } from '../daemon-api';
import type { RunStatusEvent } from '../daemon-client';
import { ApprovalCard } from './approval-card';
import { THREAD_QUESTION_CARD } from './geniro-tool';
import { PROPOSE_PLAN } from './plan-card';
import {
  deliverRelayedImages,
  readThreadQuestionRelay,
  type ThreadQuestionRelay,
  threadQuestionRelayOfRow,
} from './thread-question-card';
import { ThreadContextReaderContext } from './thread-question-context';
import {
  type ThreadDestinations,
  ThreadDestinationsContext,
  ThreadIdentityContext,
  ThreadOpenContext,
} from './thread-title';
import { ThreadUiMemoryContext } from './thread-ui-memory';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const RELAYED_PERMISSION = {
  threadRunId: 'thread-1',
  threadIsTeam: false,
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

const RELAYED_PLAN = {
  ...RELAYED_PERMISSION,
  toolName: PROPOSE_PLAN,
  input: {
    title: 'Make the queue test deterministic',
    steps: [{ title: 'Reproduce it' }],
  },
};

const DESTINATIONS: ThreadDestinations = {
  openChat: vi.fn(),
  popOut: vi.fn(),
  goToPage: vi.fn(),
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const slotText = (name: string): string | null | undefined =>
  container.querySelector(`[data-slot="${name}"]`)?.textContent;

const button = (label: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent === label,
  );

const askedLines = (): HTMLElement[] => [
  ...container.querySelectorAll<HTMLElement>(
    '[data-slot="thread-question-asked"]',
  ),
];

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
  it('reads the relayed request off the row, and refuses one with no handle', () => {
    expect(readThreadQuestionRelay(RELAYED_QUESTION)).toEqual({
      threadRunId: 'thread-1',
      threadIsTeam: false,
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

  it('names the thread a row relays — where a picture sent with the answer goes — and no thread for any other row', () => {
    expect(
      threadQuestionRelayOfRow({
        id: 'relay-1',
        toolName: THREAD_QUESTION_CARD,
        input: { ...RELAYED_QUESTION, threadIsTeam: true },
      }),
    ).toMatchObject({ threadRunId: 'thread-1', threadIsTeam: true });
    expect(
      threadQuestionRelayOfRow({
        id: 'req-1',
        toolName: 'AskUserQuestion',
        input: RELAYED_QUESTION,
      }),
    ).toBeNull();
  });

  it('spans the transcript column rather than stopping short of it', () => {
    renderCard(RELAYED_QUESTION);
    const card = container.querySelector<HTMLElement>(
      '[data-slot="thread-question-card"]',
    )!;
    expect(card.classList).toContain('w-full');
    expect(card.className).not.toMatch(/\bmax-w-|\bself-start\b/);
  });

  it('offers Open chat where the view can open the thread, and shows the messages before the question expanded at once', async () => {
    const opened: string[] = [];
    const openChat = vi.fn();
    const reader = vi.fn().mockResolvedValue([
      { seq: 4, role: 'user', text: 'Clear the cache' },
      { seq: 5, role: 'assistant', text: 'Two caches could be meant' },
    ]);
    act(() =>
      root.render(
        <ThreadOpenContext.Provider value={(runId) => opened.push(runId)}>
          <ThreadDestinationsContext.Provider
            value={{ ...DESTINATIONS, openChat }}>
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
          </ThreadDestinationsContext.Provider>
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
        .querySelector<HTMLButtonElement>(
          '[data-slot="thread-question-open-chat"]',
        )!
        .click(),
    );
    expect(openChat).toHaveBeenCalledExactlyOnceWith('thread-1');
    expect(opened).toEqual([]);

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

  it('docked, a card folded in the transcript still draws its plan once', async () => {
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
    const draw = async (layout: 'chat' | 'docked'): Promise<void> => {
      await act(async () => {
        root.render(
          <ThreadUiMemoryContext.Provider value="manager-folded-plan">
            <CardLayoutProvider value={layout}>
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
                  requestId="relay-folded"
                  verdict={null}
                  onRespond={vi.fn()}
                />
              </ThreadContextReaderContext.Provider>
            </CardLayoutProvider>
          </ThreadUiMemoryContext.Provider>,
        );
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
    };
    await draw('chat');
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-slot="question-card-toggle"]')!
        .click(),
    );
    await draw('docked');

    expect(
      container.querySelectorAll('[data-slot="question-attachment"]'),
    ).toHaveLength(1);
    localStorage.clear();
  });

  it('docked, a card of two questions counts them after the thread name', () => {
    const twoQuestions = {
      ...RELAYED_QUESTION,
      questions: [
        ...RELAYED_QUESTION.questions,
        {
          question: 'Which region?',
          header: 'Region',
          options: [
            { label: 'EU', description: 'Frankfurt' },
            { label: 'US', description: 'Virginia' },
          ],
          multiSelect: false,
        },
      ],
    };
    act(() =>
      root.render(
        <CardLayoutProvider value="docked">
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={twoQuestions}
            requestId="relay-2"
            verdict={null}
            onRespond={vi.fn()}
          />
        </CardLayoutProvider>,
      ),
    );
    const heads = container.querySelectorAll(
      '[data-slot="thread-question-head"]',
    );
    expect(heads).toHaveLength(1);
    expect(heads[0]!.textContent).toContain('· 2 questions');
  });
  it('docked, the ways into the thread are icon buttons named by their tooltips', () => {
    const openChat = vi.fn();
    act(() =>
      root.render(
        <CardLayoutProvider value="docked">
          <ThreadOpenContext.Provider value={() => undefined}>
            <ThreadDestinationsContext.Provider
              value={{ ...DESTINATIONS, openChat }}>
              <ApprovalCard
                toolName={THREAD_QUESTION_CARD}
                input={RELAYED_QUESTION}
                requestId="relay-1"
                verdict={null}
                onRespond={vi.fn()}
              />
            </ThreadDestinationsContext.Provider>
          </ThreadOpenContext.Provider>
        </CardLayoutProvider>,
      ),
    );
    for (const slot of [
      'thread-question-open-chat',
      'thread-question-go',
      'thread-question-new-popup',
    ]) {
      const button = container.querySelector<HTMLButtonElement>(
        '[data-slot="' + slot + '"]',
      );
      expect(button?.tagName).toBe('BUTTON');
      expect(button?.textContent).toBe('');
      expect(button?.getAttribute('aria-label')).toBeTruthy();
      expect(button?.getAttribute('title')).toBeTruthy();
    }
    act(() =>
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="thread-question-open-chat"]',
        )!
        .click(),
    );
    expect(openChat).toHaveBeenCalledExactlyOnceWith('thread-1');
  });

  it('docked, a relayed plan is headed by the thread line, its own header under it', () => {
    act(() =>
      root.render(
        <CardLayoutProvider value="docked">
          <ThreadOpenContext.Provider value={() => undefined}>
            <ThreadDestinationsContext.Provider value={DESTINATIONS}>
              <ApprovalCard
                toolName={THREAD_QUESTION_CARD}
                input={RELAYED_PLAN}
                requestId="relay-4"
                verdict={null}
                onRespond={vi.fn()}
              />
            </ThreadDestinationsContext.Provider>
          </ThreadOpenContext.Provider>
        </CardLayoutProvider>,
      ),
    );
    const card = container.querySelector<HTMLElement>(
      '[data-slot="thread-question-card"]',
    )!;
    const head = card.querySelector<HTMLElement>(
      '[data-slot="thread-question-head"]',
    )!;
    expect(head.textContent).toContain('Billing cache');
    for (const slot of [
      'thread-question-open-chat',
      'thread-question-go',
      'thread-question-new-popup',
    ]) {
      expect(card.querySelector(`[data-slot="${slot}"]`)).not.toBeNull();
    }
    const planHeader = [...card.querySelectorAll<HTMLElement>('*')].find(
      (el) => el.textContent === 'Agent proposes a plan',
    )!;
    expect(planHeader).toBeDefined();
    expect(
      head.compareDocumentPosition(planHeader) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      card.querySelectorAll('[data-slot="thread-question-head"]'),
    ).toHaveLength(1);
  });

  it('docked, a relayed permission is headed by the same thread line, its ways in ahead of the buttons', () => {
    act(() =>
      root.render(
        <CardLayoutProvider value="docked">
          <ThreadOpenContext.Provider value={() => undefined}>
            <ThreadDestinationsContext.Provider value={DESTINATIONS}>
              <ApprovalCard
                toolName={THREAD_QUESTION_CARD}
                input={RELAYED_PERMISSION}
                requestId="relay-3"
                verdict={null}
                onRespond={vi.fn()}
              />
            </ThreadDestinationsContext.Provider>
          </ThreadOpenContext.Provider>
        </CardLayoutProvider>,
      ),
    );
    const card = container.querySelector<HTMLElement>(
      '[data-slot="thread-question-card"]',
    )!;
    const head = container.querySelector<HTMLElement>(
      '[data-slot="thread-question-head"]',
    )!;
    expect(card.contains(head)).toBe(true);
    expect(head.dataset.compact).toBe('true');
    expect(head.textContent).toContain('Billing cache');
    for (const slot of [
      'thread-question-open-chat',
      'thread-question-go',
      'thread-question-new-popup',
    ]) {
      expect(card.querySelector(`[data-slot="${slot}"]`)).not.toBeNull();
    }
    expect(
      head.compareDocumentPosition(button('Approve')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('draws no Open chat and no messages where the view can neither open the thread nor read it', () => {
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

  it('heads the thread’s own question with the thread, and says it waits on the user', () => {
    renderCard(RELAYED_QUESTION);
    const card = container.querySelector<HTMLElement>(
      '[data-slot="thread-question-card"]',
    )!;
    expect(card.dataset.state).toBe('waiting');
    expect(slotText('thread-question-label')).toBe('Question for you');
    expect(slotText('thread-question-handle')).toBe('t3');
    expect(slotText('thread-question-title')).toBe('Billing cache');
    expect(slotText('thread-question-waiting')).toBe('Waiting on you');
    expect(container.textContent).toContain('Which cache should I clear?');
  });

  it('heads it as the thread’s node on the graph does where the view knows the thread', () => {
    const opened: string[] = [];
    act(() =>
      root.render(
        <ThreadOpenContext.Provider value={(runId) => opened.push(runId)}>
          <ThreadIdentityContext.Provider
            value={
              new Map([
                [
                  'thread-1',
                  {
                    ...bareThreadIdentity('Billing cache — clear the layer'),
                    face: { kind: 'agent', icon: 'terminal', name: 'claude' },
                    status: { attention: 'question', text: 'Question for you' },
                    agentLabel: 'claude',
                    project: 'Web',
                    projectColor: 'teal',
                  } satisfies ThreadIdentity,
                ],
              ])
            }>
            <ApprovalCard
              toolName={THREAD_QUESTION_CARD}
              input={RELAYED_QUESTION}
              requestId="relay-1"
              verdict={null}
              onRespond={vi.fn()}
            />
          </ThreadIdentityContext.Provider>
        </ThreadOpenContext.Provider>,
      ),
    );
    expect(slotText('thread-question-title')).toBe(
      'Billing cache — clear the layer',
    );
    expect(
      container.querySelector<HTMLElement>('[data-slot="thread-question-face"]')
        ?.dataset.face,
    ).toBe('agent');
    expect(slotText('thread-question-status')).toBe('Question for you');
    expect(slotText('thread-question-project')).toBe('Web');
    expect(
      container.querySelector('[data-slot="thread-question-card"]')!.className,
    ).not.toContain('border-warning');
    act(() =>
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="thread-question-title"]',
        )!
        .click(),
    );
    expect(opened).toEqual(['thread-1']);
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
    act(() => button('Deny')!.click());
    expect(onRespond).toHaveBeenCalledWith(false);
  });

  it('says it is no longer open when it closed with no answer, with no buttons', () => {
    renderCard(RELAYED_QUESTION, { expired: true });
    expect(container.textContent).toContain(
      'No longer open — answered in the thread, or its turn ended.',
    );
    expect(container.textContent).not.toContain('Redis');
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('names a closed question by its header and its first line only', () => {
    renderCard(
      {
        ...RELAYED_QUESTION,
        questions: [
          {
            ...RELAYED_QUESTION.questions[0]!,
            question:
              'Which cache should I clear?\nThe shared one or the local copy?',
          },
        ],
      },
      { expired: true },
    );
    const [line] = askedLines();
    expect(line?.textContent).toContain('Cache');
    expect(line?.textContent).toContain('Which cache should I clear?');
    expect(line?.textContent).not.toContain(
      'The shared one or the local copy?',
    );
    expect(line?.title).toBe('Cache · Which cache should I clear?');
  });

  it('ends a closed question’s line with how many more the same answer asks', () => {
    renderCard(
      {
        ...RELAYED_QUESTION,
        questions: [
          ...RELAYED_QUESTION.questions,
          {
            question: 'Restart the worker too?',
            header: 'Worker',
            options: RELAYED_QUESTION.questions[0]!.options,
            multiSelect: false,
          },
        ],
      },
      { expired: true },
    );
    expect(askedLines()[0]?.title).toBe(
      'Cache · Which cache should I clear? (+1 more)',
    );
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

  it('tells two closed questions of one thread apart by their own lines', () => {
    act(() =>
      root.render(
        <>
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={RELAYED_QUESTION}
            requestId="relay-1"
            verdict={null}
            expired
            onRespond={vi.fn()}
          />
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={{
              ...RELAYED_QUESTION,
              questions: [
                {
                  question: 'Restart the worker too?',
                  header: 'Worker',
                  options: RELAYED_QUESTION.questions[0]!.options,
                  multiSelect: false,
                },
              ],
            }}
            requestId="relay-2"
            verdict={null}
            expired
            onRespond={vi.fn()}
          />
        </>,
      ),
    );
    expect(askedLines().map((line) => line.title)).toEqual([
      'Cache · Which cache should I clear?',
      'Worker · Restart the worker too?',
    ]);
  });

  it('draws no asked line for a closed relayed permission', () => {
    renderCard(RELAYED_PERMISSION, { expired: true });
    expect(askedLines()).toHaveLength(0);
  });

  it('says when an answer did not reach the thread', () => {
    renderCard(RELAYED_PERMISSION, {
      verdict: true,
      outcome: 'not-delivered',
    });
    expect(container.textContent).toContain(
      'Not delivered — the thread no longer waited on this.',
    );
  });

  it('keeps the question answerable, with the page marked unavailable, when the thread’s page listing cannot be read', async () => {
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
    expect(chip?.getAttribute('data-state')).toBe('unavailable');
    expect(chip?.textContent).toContain('Plan');
    expect(chip?.querySelector('button')).toBeNull();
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
    act(() => button('Deny')!.click());
    expect(onRespond).toHaveBeenCalledWith(false);
  });

  it('says nothing more when the answer was delivered', () => {
    renderCard(RELAYED_PERMISSION, { verdict: true, outcome: 'delivered' });
    expect(container.textContent).not.toContain('Not delivered');
  });

  it('stops saying the thread waits once the card is answered, declined or closed', () => {
    renderCard(RELAYED_PERMISSION, { verdict: true, outcome: 'delivered' });
    openFold(container);
    expect(slotText('thread-question-label')).toBe('Answered');
    expect(
      container.querySelector('[data-slot="thread-question-waiting"]'),
    ).toBeNull();

    renderCard(RELAYED_PERMISSION, { verdict: false });
    openFold(container);
    expect(slotText('thread-question-label')).toBe('Declined');

    renderCard(RELAYED_QUESTION, { expired: true });
    expect(slotText('thread-question-label')).toBe('No longer open');
    expect(
      container.querySelector('[data-slot="thread-question-waiting"]'),
    ).toBeNull();
  });
});

describe('the presses into the thread of a relayed question', () => {
  const pressSlot = (name: string): void =>
    act(() =>
      container
        .querySelector<HTMLButtonElement>(`[data-slot="${name}"]`)!
        .click(),
    );

  function draw(
    open: ((runId: string) => void) | null,
    destinations: ThreadDestinations | null,
  ): void {
    act(() =>
      root.render(
        <ThreadOpenContext.Provider value={open}>
          <ThreadDestinationsContext.Provider value={destinations}>
            <ApprovalCard
              toolName={THREAD_QUESTION_CARD}
              input={RELAYED_QUESTION}
              requestId="relay-1"
              verdict={null}
              onRespond={vi.fn()}
            />
          </ThreadDestinationsContext.Provider>
        </ThreadOpenContext.Provider>,
      ),
    );
  }

  it('with destinations, Open chat opens in the chat window, New popup pops out from its top and Go to thread goes to the page, each with the thread', () => {
    const open = vi.fn();
    const destinations = {
      openChat: vi.fn(),
      popOut: vi.fn(),
      goToPage: vi.fn(),
    };
    draw(open, destinations);

    pressSlot('thread-question-open-chat');
    expect(destinations.openChat).toHaveBeenCalledExactlyOnceWith('thread-1');
    expect(open).not.toHaveBeenCalled();

    pressSlot('thread-question-new-popup');
    expect(destinations.popOut).toHaveBeenCalledExactlyOnceWith('thread-1');
    expect(open).not.toHaveBeenCalled();

    pressSlot('thread-question-go');
    expect(destinations.goToPage).toHaveBeenCalledExactlyOnceWith('thread-1');
    expect(open).not.toHaveBeenCalled();
  });

  it('on a phone, where Open chat has no window, opens the thread in place through the view', () => {
    const open = vi.fn();
    draw(open, { openChat: null, popOut: null, goToPage: vi.fn() });

    pressSlot('thread-question-open-chat');
    expect(open).toHaveBeenCalledExactlyOnceWith('thread-1');
  });

  it('draws no New popup where the view cannot pop a thread out', () => {
    draw(vi.fn(), { openChat: vi.fn(), popOut: null, goToPage: vi.fn() });
    expect(button('Open chat')).toBeDefined();
    expect(button('Go to thread')).toBeDefined();
    expect(
      container.querySelector('[data-slot="thread-question-new-popup"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-slot="thread-question-more"]'),
    ).toBeNull();
  });

  it('without destinations, offers only Go to thread, which calls the open of the view', () => {
    const open = vi.fn();
    draw(open, null);
    expect(button('Open chat')).toBeUndefined();
    expect(button('New popup')).toBeUndefined();

    pressSlot('thread-question-go');
    expect(open).toHaveBeenCalledExactlyOnceWith('thread-1');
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
          <ThreadDestinationsContext.Provider value={DESTINATIONS}>
            <ApprovalCard
              toolName={THREAD_QUESTION_CARD}
              input={input}
              requestId="relay-1"
              verdict={null}
              onRespond={vi.fn()}
              {...over}
            />
          </ThreadDestinationsContext.Provider>
        </ThreadOpenContext.Provider>,
      ),
    );
  }

  it('folds an answered one into its question card alone, naming the thread, the question and the answer', () => {
    renderOpenable({ verdict: true, answer: 'Redis' });
    expect(card().dataset.folded).toBe('true');
    expect(card().dataset.state).toBe('answered');
    expect(slotText('question-card-title')).toBe('Question from Billing cache');
    expect(slotText('question-card-summary')).toBe('✓ answered · Redis');
    expect(
      container.querySelector<HTMLElement>(
        '[data-slot="question-card-summary"]',
      )?.title,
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

  it('draws an open relay’s pages once, above its messages and its question, in the order asked, with no link in a header line', async () => {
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
          {
            artifactId: 'notes',
            version: 1,
            title: 'Notes',
            summary: null,
            key: 'k2',
          },
        ]),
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
                  artifactId: 'notes',
                  title: 'Notes',
                  version: 1,
                },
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
            onRespond={vi.fn()}
          />
        </ThreadContextReaderContext.Provider>,
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    const pages = [
      ...card().querySelectorAll<HTMLElement>(
        '[data-slot="question-attachment"]',
      ),
    ];
    expect(
      pages.map((chip) => [
        chip.querySelector('button')?.getAttribute('aria-label'),
        chip.getAttribute('data-state'),
      ]),
    ).toEqual([
      ['Notes, version 1', 'available'],
      ['Plan, version 1', 'available'],
    ]);
    expect(
      card().querySelector('[data-slot="question-pages-head-link"]'),
    ).toBeNull();
    const context = card().querySelector(
      '[data-slot="thread-question-context"]',
    )!;
    const question = card().querySelector('[data-slot="question-card"]')!;
    expect(
      pages[1]!.compareDocumentPosition(context) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      context.compareDocumentPosition(question) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(card().querySelector('iframe')).toBeNull();

    act(() =>
      card()
        .querySelector<HTMLButtonElement>('[data-slot="question-card-toggle"]')!
        .click(),
    );
    expect(
      card()
        .querySelector('[data-slot="question-card"]')
        ?.getAttribute('data-collapsed'),
    ).toBe('true');
  });

  it('keeps every page of an answered relay as a chip under its folded card', async () => {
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
          {
            artifactId: 'notes',
            version: 1,
            title: 'Notes',
            summary: null,
            key: 'k2',
          },
        ]),
    });
    await act(async () => {
      root.render(
        <ThreadContextReaderContext.Provider value={reader}>
          <ThreadOpenContext.Provider value={() => undefined}>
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
                  {
                    kind: 'artifact',
                    artifactId: 'notes',
                    title: 'Notes',
                    version: 1,
                  },
                ],
              }}
              requestId="relay-1"
              verdict={true}
              answer="Redis"
              onRespond={vi.fn()}
            />
          </ThreadOpenContext.Provider>
        </ThreadContextReaderContext.Provider>,
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(card().dataset.folded).toBe('true');
    const chips = [
      ...card().querySelectorAll<HTMLElement>(
        '[data-slot="question-attachment"] button',
      ),
    ];
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      'Plan, version 1',
      'Notes, version 1',
    ]);
    expect(card().querySelector('iframe')).toBeNull();
  });

  it('draws the pages of an open card as compact cards, never an embedded page, and opens one full screen on a press', async () => {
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
              moreAttachments: 0,
            }}
            requestId="relay-1"
            verdict={null}
            onRespond={vi.fn()}
          />
        </ThreadContextReaderContext.Provider>,
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    const chip = card().querySelector<HTMLButtonElement>(
      '[data-slot="question-attachment"] button',
    );
    expect(chip?.getAttribute('aria-label')).toBe('Plan, version 1');
    expect(document.querySelector('iframe')).toBeNull();

    act(() => chip!.click());
    expect(
      document.querySelector('iframe')?.closest('dialog, [role="dialog"]'),
    ).not.toBeNull();
  });

  it('draws a card closed with no answer its pages as compact cards, with no link in its head, loading no page', async () => {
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
            expired
            onRespond={vi.fn()}
          />
        </ThreadContextReaderContext.Provider>,
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(container.textContent).toContain('No longer open');
    expect(
      card().querySelector('[data-slot="question-pages-head-link"]'),
    ).toBeNull();
    const chips = card().querySelectorAll('[data-slot="question-attachment"]');
    expect(chips).toHaveLength(1);
    expect(chips[0]?.getAttribute('data-state')).toBe('available');
    const asked = card().querySelector('[data-slot="thread-question-asked"]')!;
    const toggle = card().querySelector(
      '[data-slot="thread-question-show-context"]',
    )!;
    expect(
      chips[0]!.compareDocumentPosition(toggle) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      toggle.compareDocumentPosition(asked) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(card().querySelector('iframe')).toBeNull();
  });

  it('draws no page for a relay its thread asked with another tool, whatever pages it stores', async () => {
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
    await act(async () => {
      root.render(
        <ThreadContextReaderContext.Provider value={reader}>
          <ApprovalCard
            toolName={THREAD_QUESTION_CARD}
            input={{
              ...RELAYED_QUESTION,
              toolName: 'AskUserQuestion',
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
            expired
            onRespond={vi.fn()}
          />
        </ThreadContextReaderContext.Provider>,
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(container.textContent).toContain('No longer open');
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

  it('folds a declined one the same way', () => {
    renderOpenable({ verdict: false });
    expect(card().dataset.folded).toBe('true');
    expect(slotText('question-card-summary')).toBe('✗ declined');
  });

  it('still says when the answer did not reach the thread while folded', () => {
    renderOpenable({
      verdict: true,
      answer: 'Redis',
      outcome: 'not-delivered',
    });
    expect(card().dataset.folded).toBe('true');
    expect(container.textContent).toContain(
      'Not delivered — the thread no longer waited on this.',
    );
  });

  it('leaves a pending one open with the thread around it, and folds all of it on a press', () => {
    renderOpenable({});
    expect(card().dataset.folded).toBeUndefined();
    expect(slotText('thread-question-waiting')).toBe('Waiting on you');
    expect(button('Open chat')).toBeDefined();
    expect(slotText('question-card-title')).toBe('Agent asks');

    press();
    expect(card().dataset.folded).toBe('true');
    expect(button('Open chat')).toBeUndefined();
  });

  it('leaves one closed with no answer open, as an expired question card is', () => {
    renderOpenable({ expired: true });
    expect(card().dataset.folded).toBeUndefined();
    expect(slotText('thread-question-title')).toBe('Billing cache');
    expect(container.textContent).toContain('No longer open');
  });

  it('folds a relayed permission once answered; one press opens it and a second folds it again', () => {
    renderOpenable({ verdict: true }, RELAYED_PERMISSION);
    expect(card().dataset.folded).toBe('true');
    expect(
      container.querySelector('[data-slot="settled-card-summary"]')
        ?.textContent,
    ).toContain('You approved');
    pressFold(card());
    expect(card().dataset.folded).toBeUndefined();
    expect(slotText('thread-question-label')).toBe('Answered');
    expect(container.textContent).toContain('rm -rf build');
    pressFold(card());
    expect(card().dataset.folded).toBe('true');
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
    root = createRoot(container);
    act(() => root.render(view));
    expect(card().dataset.folded).toBeUndefined();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });
});

describe('deliverRelayedImages', () => {
  const IMAGES = [{ mediaType: 'image/png' as const, data: 'iVBO' }];
  const RELAY: ThreadQuestionRelay = {
    threadRunId: 'thread-1',
    threadIsTeam: false,
    handle: 't3',
    threadTitle: 'Billing cache',
    toolName: 'AskUserQuestion',
    input: {},
  };
  const busy = (): Error =>
    new Error(
      'daemon POST /v1/chats/thread-1/messages failed (409): ' +
        '{"statusCode":409,"code":"RUN_BUSY",' +
        '"message":"a turn is already in progress for this run",' +
        '"fullMessage":"[RUN_BUSY] a turn is already in progress for this run",' +
        '"fields":[]}',
    );

  function harness(): {
    apis: Pick<DaemonApis, 'chats' | 'teams'>;
    sendChatMessage: ReturnType<typeof vi.fn>;
    sendTeamRunMessage: ReturnType<typeof vi.fn>;
    announce: (event: Partial<RunStatusEvent>) => void;
    watchers: () => number;
    client: { onRunStatus: (l: (e: RunStatusEvent) => void) => () => void };
  } {
    const listeners = new Set<(event: RunStatusEvent) => void>();
    const sendChatMessage = vi.fn();
    const sendTeamRunMessage = vi.fn();
    return {
      apis: {
        chats: { sendChatMessage },
        teams: { sendTeamRunMessage },
      } as unknown as Pick<DaemonApis, 'chats' | 'teams'>,
      sendChatMessage,
      sendTeamRunMessage,
      announce: (event) => {
        for (const listener of [...listeners]) {
          listener({ runId: 'thread-1', status: null, ...event });
        }
      },
      watchers: () => listeners.size,
      client: {
        onRunStatus: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
    };
  }

  const flush = (): Promise<void> =>
    act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

  it('sends the pictures to the thread once its answer turn settles when that turn refused them', async () => {
    const h = harness();
    h.sendChatMessage.mockRejectedValueOnce(busy()).mockResolvedValueOnce({});
    const onError = vi.fn();

    deliverRelayedImages(RELAY, IMAGES, h.apis, h.client, onError);
    await flush();
    expect(h.sendChatMessage).toHaveBeenCalledTimes(1);

    h.announce({ status: 'running' });
    h.announce({ runId: 'other-run', status: 'completed' });
    h.announce({ status: 'cancelled' });
    await flush();
    expect(h.sendChatMessage).toHaveBeenCalledTimes(1);

    h.announce({ status: 'completed' });
    await flush();
    expect(h.sendChatMessage).toHaveBeenCalledTimes(2);
    expect(h.sendChatMessage).toHaveBeenLastCalledWith({
      runId: 'thread-1',
      sendMessageDto: { text: '', images: IMAGES },
    });
    expect(h.watchers()).toBe(0);
    expect(onError).not.toHaveBeenCalled();
  });

  it("sends a team thread's pictures through the team route", async () => {
    const h = harness();
    h.sendTeamRunMessage.mockResolvedValueOnce({});

    deliverRelayedImages(
      { ...RELAY, threadIsTeam: true },
      IMAGES,
      h.apis,
      h.client,
      vi.fn(),
    );
    await flush();

    expect(h.sendTeamRunMessage).toHaveBeenCalledWith({
      runId: 'thread-1',
      sendMessageDto: { text: '', images: IMAGES },
    });
    expect(h.sendChatMessage).not.toHaveBeenCalled();
  });

  it('reports any other refusal at once and waits for nothing', async () => {
    const h = harness();
    const refusal = new Error(
      'daemon POST /v1/chats/thread-1/messages failed (404): gone',
    );
    h.sendChatMessage.mockRejectedValueOnce(refusal);
    const onError = vi.fn();

    deliverRelayedImages(RELAY, IMAGES, h.apis, h.client, onError);
    await flush();

    expect(onError).toHaveBeenCalledWith(refusal);
    expect(h.watchers()).toBe(0);
  });
});
