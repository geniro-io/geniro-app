// @vitest-environment jsdom
import type * as ReactModule from 'react';
import type React from 'react';
import type * as ReactDomClientModule from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ApprovalCardModule from './approval-card';
import type * as ThreadUiMemoryModule from './thread-ui-memory';

// The card's module graph takes seconds to load the first time, more on a loaded
// machine: loaded here, before any test starts, it stays out of the first one's time.
await Promise.all([
  import('react'),
  import('react-dom/client'),
  import('./approval-card'),
  import('./thread-ui-memory'),
]);

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const QUESTIONS = [
  {
    question: 'Keep the letter rule?',
    header: 'Letter',
    options: [{ label: 'Keep it' }, { label: 'Refuse such a letter' }],
  },
  {
    question: 'Is the answer date required?',
    header: 'Date',
    options: [{ label: 'Everywhere' }, { label: 'Only by hand' }],
  },
  {
    question: 'What else?',
    header: 'Else',
    options: [{ label: 'Nothing' }, { label: 'Something' }],
  },
];

let thread = 0;

interface CardOptions {
  runId?: string;
  requestId?: string;
  questions?: unknown;
  verdict?: boolean | null;
  answer?: string;
  expired?: boolean;
  onRespond?: React.ComponentProps<
    typeof ApprovalCardModule.ApprovalCard
  >['onRespond'];
  onSendAsMessage?: React.ComponentProps<
    typeof ApprovalCardModule.ApprovalCard
  >['onSendAsMessage'];
  asker?: string;
  relayedAs?: string;
}

function requestOf({
  runId = `run-${thread}`,
  requestId = 'req-1',
  questions = QUESTIONS,
  relayedAs,
}: CardOptions): Pick<
  React.ComponentProps<typeof ApprovalCardModule.ApprovalCard>,
  'toolName' | 'input' | 'questions' | 'runId' | 'requestId'
> {
  return relayedAs === undefined
    ? {
        toolName: 'ask_user_question',
        input: null,
        questions,
        runId,
        requestId,
      }
    : {
        toolName: 'thread_question',
        input: {
          threadRunId: runId,
          threadRequestId: requestId,
          handle: 'thread-1',
          threadTitle: 'Letters',
          toolName: 'ask_user_question',
          input: null,
          questions,
        },
        runId: 'manager-run',
        requestId: relayedAs,
      };
}

interface AppSession {
  show: (card: CardOptions | null) => HTMLElement;
  act: (work: () => void | Promise<void>) => Promise<void>;
  forgetThread: (runId: string) => void;
  close: () => void;
}

let session: AppSession | null = null;

async function restartApp(): Promise<AppSession> {
  vi.resetModules();
  return startApp();
}

async function startApp(): Promise<AppSession> {
  session?.close();
  const react: typeof ReactModule = await import('react');
  const { createRoot }: typeof ReactDomClientModule =
    await import('react-dom/client');
  const { ApprovalCard }: typeof ApprovalCardModule =
    await import('./approval-card');
  const { forgetThread }: typeof ThreadUiMemoryModule =
    await import('./thread-ui-memory');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  session = {
    show: (card) => {
      react.act(() => {
        root.render(
          card === null
            ? null
            : react.createElement(ApprovalCard, {
                key: card.relayedAs ?? card.requestId ?? 'req-1',
                ...requestOf(card),
                verdict: card.verdict ?? null,
                answer: card.answer ?? null,
                expired: card.expired ?? false,
                onRespond: card.onRespond ?? vi.fn(),
                onSendAsMessage: card.onSendAsMessage,
                asker: card.asker,
              }),
        );
      });
      return container;
    },
    act: async (work) => {
      await react.act(async () => {
        await work();
      });
    },
    forgetThread,
    close: () => {
      react.act(() => root.unmount());
      container.remove();
    },
  };
  return session;
}

beforeEach(() => {
  localStorage.clear();
  thread += 1;
});

afterEach(() => {
  session?.close();
  session = null;
});

const fieldOf = (el: HTMLElement): HTMLTextAreaElement | HTMLInputElement =>
  el.querySelector<HTMLTextAreaElement | HTMLInputElement>(
    '[data-slot="question-card-panel"] textarea, [data-slot="question-card-panel"] input[type="password"]',
  )!;

const tabOf = (el: HTMLElement, label: string): HTMLButtonElement =>
  [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (tab) => tab.textContent?.trim() === label,
  )!;

const controlOf = (el: HTMLElement, label: string): HTMLElement =>
  [...el.querySelectorAll<HTMLElement>('button')].find(
    (node) => node.textContent?.trim() === label,
  )!;

const answeredTabs = (el: HTMLElement): (string | undefined)[] =>
  [...el.querySelectorAll<HTMLElement>('[role="tab"]')].map(
    (tab) => tab.dataset.answered,
  );

async function type(
  app: AppSession,
  el: HTMLElement,
  value: string,
): Promise<void> {
  await app.act(() => {
    const field = fieldOf(el);
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field) as object,
      'value',
    )!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function press(app: AppSession, target: HTMLElement): Promise<void> {
  await app.act(() => target.click());
}

async function pastePicture(
  app: AppSession,
  el: HTMLElement,
  bytes: number,
): Promise<void> {
  await app.act(() => {
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', {
      value: {
        files: [
          new File([new Uint8Array(bytes)], 'shot.png', { type: 'image/png' }),
        ],
        types: ['Files'],
        getData: () => '',
      },
    });
    fieldOf(el).dispatchEvent(paste);
  });
  await app.act(() =>
    vi.waitFor(() => expect(el.querySelectorAll('img')).toHaveLength(1)),
  );
}

async function answerTwo(app: AppSession, el: HTMLElement): Promise<void> {
  await press(app, controlOf(el, 'Keep it'));
  await type(app, el, 'only in the manual form');
}

async function expectAnswersKept(
  app: AppSession,
  el: HTMLElement,
): Promise<void> {
  expect(answeredTabs(el)).toEqual(['true', 'true', 'false']);
  expect(tabOf(el, 'Date').getAttribute('aria-selected')).toBe('true');
  expect(fieldOf(el).value).toBe('only in the manual form');
  const onRespond = vi.fn();
  app.show({ onRespond });
  await press(app, tabOf(el, 'Else'));
  await press(app, controlOf(el, 'Nothing'));
  await press(app, controlOf(el, 'Send answers'));
  expect(onRespond).toHaveBeenCalledTimes(1);
  const answer = String(onRespond.mock.calls[0]![1]);
  expect(answer).toContain('Keep it');
  expect(answer).toContain('only in the manual form');
  expect(answer).toContain('Nothing');
}

describe('an unsent answer on a question card', () => {
  it('is still there after the card leaves the screen and comes back', async () => {
    const app = await startApp();
    const el = app.show({});
    await answerTwo(app, el);

    app.show(null);
    expect(el.querySelector('[data-slot="question-card"]')).toBeNull();
    app.show({});

    await expectAnswersKept(app, el);
  });

  it('is still there after the app restarts', async () => {
    const before = await startApp();
    await answerTwo(before, before.show({}));

    const app = await restartApp();

    await expectAnswersKept(app, app.show({}));
  });

  it('moves to the same questions asked again under a new request', async () => {
    const before = await startApp();
    await answerTwo(before, before.show({ requestId: 'req-1' }));

    const app = await restartApp();
    app.show({ requestId: 'req-1', expired: true });
    const el = app.show({ requestId: 'req-2' });

    expect(answeredTabs(el)).toEqual(['true', 'true', 'false']);
    expect(fieldOf(el).value).toBe('only in the manual form');
  });

  it('never reaches a card with other questions, the same questions of another thread, or options that mean something else', async () => {
    const app = await startApp();
    await answerTwo(app, app.show({}));
    const others: CardOptions[] = [
      {
        requestId: 'other-question',
        questions: [
          { ...QUESTIONS[0], question: 'Drop the letter rule?' },
          ...QUESTIONS.slice(1),
        ],
      },
      { requestId: 'other-thread', runId: 'another-run' },
      {
        requestId: 'other-meaning',
        questions: [
          {
            ...QUESTIONS[0],
            options: [
              { label: 'Keep it', description: 'and delete the old letters' },
              { label: 'Refuse such a letter' },
            ],
          },
          ...QUESTIONS.slice(1),
        ],
      },
    ];
    for (const other of others) {
      const el = app.show(other);
      expect(answeredTabs(el)).toEqual(['false', 'false', 'false']);
      expect(fieldOf(el).value).toBe('');
    }
  });

  it('is gone once the card is answered, so the same questions asked later start empty', async () => {
    const app = await startApp();
    await answerTwo(app, app.show({ requestId: 'req-1' }));
    app.show({ requestId: 'req-1', verdict: true });

    const el = app.show({ requestId: 'req-2' });

    expect(answeredTabs(el)).toEqual(['false', 'false', 'false']);
    const again = await restartApp();
    expect(answeredTabs(again.show({ requestId: 'req-3' }))).toEqual([
      'false',
      'false',
      'false',
    ]);
  });

  it('outlives an earlier card with the same questions that is already answered', async () => {
    const app = await startApp();
    await answerTwo(app, app.show({ requestId: 'req-2' }));

    app.show({ requestId: 'req-1', verdict: true });

    expect(answeredTabs(app.show({ requestId: 'req-2' }))).toEqual([
      'true',
      'true',
      'false',
    ]);
  });

  it('keeps a pasted picture with the question it was pasted into', async () => {
    const app = await startApp();
    const el = app.show({});
    await pastePicture(app, el, 10);
    expect(answeredTabs(el)).toEqual(['true', 'false', 'false']);

    const again = await restartApp();

    expect(answeredTabs(again.show({}))).toEqual(['true', 'false', 'false']);
  });

  it('says a pasted picture was too large to keep, and to paste it again', async () => {
    const app = await startApp();
    await pastePicture(app, app.show({}), 2_500_000);

    const again = await restartApp();
    const el = again.show({});

    expect(answeredTabs(el)).toEqual(['false', 'false', 'false']);
    expect(el.textContent).toContain(
      'A pasted picture was too large to keep. Paste it again.',
    );
    await pastePicture(again, el, 10);
    expect(el.textContent).not.toContain('too large to keep');
  });

  it('is one answer in the thread and on the manager chat card relayed from it', async () => {
    const app = await startApp();
    await answerTwo(app, app.show({}));

    const el = app.show({ relayedAs: 'manager-request' });
    expect(answeredTabs(el)).toEqual(['true', 'true', 'false']);

    app.show({ relayedAs: 'manager-request', verdict: true });
    expect(answeredTabs(app.show({ requestId: 'req-2' }))).toEqual([
      'false',
      'false',
      'false',
    ]);
  });

  it('never writes a card with a secret question to the disk, yet keeps it while the app runs', async () => {
    const app = await startApp();
    const secret = [{ question: 'The password?', options: [], secret: true }];
    const el = app.show({ questions: secret });
    await type(app, el, 'hunter2');
    app.show(null);

    expect(fieldOf(app.show({ questions: secret })).value).toBe('hunter2');
    expect(JSON.stringify({ ...localStorage })).not.toContain('hunter2');
    const again = await restartApp();
    expect(fieldOf(again.show({ questions: secret })).value).toBe('');
  });

  it('goes with its thread once the thread is deleted', async () => {
    const app = await startApp();
    await answerTwo(app, app.show({}));
    app.show(null);

    app.forgetThread(`run-${thread}`);

    expect(JSON.stringify({ ...localStorage })).not.toContain(
      'only in the manual form',
    );
    expect(answeredTabs(app.show({}))).toEqual(['false', 'false', 'false']);
  });
});

describe('the answer a closed question card still holds', () => {
  const COLOUR = [
    {
      question: 'Which colour?\n\nIt goes on **every** button.',
      options: [{ label: 'Blue' }, { label: 'Red' }],
    },
  ];
  const sendButton = (el: HTMLElement): HTMLElement | undefined =>
    controlOf(el, 'Send as a message');

  it.each([
    'the lighter blue',
    'keep:\n(1 image attached)',
    'keep:\n(1 image attached — see the next message)',
  ])(
    'goes out once as a message that quotes its question, picture included: %j',
    async (words) => {
      const app = await startApp();
      const el = app.show({ questions: COLOUR });
      await type(app, el, words);
      await pastePicture(app, el, 3);
      const send = vi.fn();

      app.show({ questions: COLOUR, expired: true, onSendAsMessage: send });
      expect(el.textContent).toContain(words);
      expect(el.querySelectorAll('img')).toHaveLength(1);
      const button = sendButton(el)!;
      await app.act(() => {
        button.click();
        button.click();
      });

      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith({
        text: [
          'My answer to a question that is no longer open:',
          '> Which colour?\n>\n> It goes on **every** button.',
          `${words}\n(1 image attached)`,
        ].join('\n\n'),
        images: [{ mediaType: 'image/png', data: 'AAAA' }],
        clientMessageId: expect.any(String),
      });
      expect(sendButton(el)).toBeUndefined();
      const again = await restartApp();
      expect(
        sendButton(
          again.show({
            questions: COLOUR,
            expired: true,
            onSendAsMessage: send,
          }),
        ),
      ).toBeUndefined();
    },
  );

  it('carries each answered question of a card with several, and who asked', async () => {
    const app = await startApp();
    await answerTwo(app, app.show({}));
    const send = vi.fn();

    const el = app.show({
      expired: true,
      onSendAsMessage: send,
      asker: 'Reviewer',
    });
    await press(app, sendButton(el)!);

    expect(send.mock.calls[0]![0]).toMatchObject({
      text: [
        'My answers to questions from Reviewer that are no longer open:',
        '> Keep the letter rule?',
        'Keep it',
        '> Is the answer date required?',
        'only in the manual form',
      ].join('\n\n'),
      images: [],
    });
  });

  it('is the option clicked when that click was the whole answer and came too late', async () => {
    const app = await startApp();
    const el = app.show({ questions: COLOUR });
    await press(app, controlOf(el, 'Red'));
    const send = vi.fn();

    app.show({ questions: COLOUR, expired: true, onSendAsMessage: send });
    await press(app, sendButton(el)!);

    expect(send.mock.calls[0]![0].text).toMatch(/\n\nRed$/);
  });

  it('stays with the reason when it could not be sent, and goes again as the same message', async () => {
    const app = await startApp();
    const el = app.show({ questions: COLOUR });
    await type(app, el, 'blue');
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error('the thread is archived'))
      .mockResolvedValueOnce(undefined);
    app.show({ questions: COLOUR, expired: true, onSendAsMessage: send });

    await press(app, sendButton(el)!);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'the thread is archived',
    );
    await press(app, sendButton(el)!);

    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    expect(sendButton(el)).toBeUndefined();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Sent');
  });

  it('is offered on the manager chat card relayed from the thread', async () => {
    const app = await startApp();
    await type(app, app.show({ questions: COLOUR }), 'blue');
    const send = vi.fn();

    const el = app.show({
      questions: COLOUR,
      relayedAs: 'manager-request',
      expired: true,
      onSendAsMessage: send,
    });
    await press(app, sendButton(el)!);

    expect(send).toHaveBeenCalledTimes(1);
  });

  it('is never offered twice: not once the same questions are asked again, nor after another window answered', async () => {
    const app = await startApp();
    await type(app, app.show({ questions: COLOUR }), 'blue');
    app.show({ questions: COLOUR, requestId: 'req-2' });
    const closed = {
      questions: COLOUR,
      expired: true,
      onSendAsMessage: vi.fn(),
    };
    expect(sendButton(app.show(closed))).toBeUndefined();

    const el = app.show({ ...closed, requestId: 'req-2' });
    expect(sendButton(el)).toBeDefined();
    const oldValue = localStorage.getItem('geniro.questionDrafts');
    await app.act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'geniro.questionDrafts',
          oldValue,
          newValue: '{}',
        }),
      );
    });
    expect(sendButton(el)).toBeUndefined();
  });

  it('is still offered on one card after another drew the first version as answered, once it was changed since', async () => {
    const app = await startApp();
    const lose = (): Promise<void> => Promise.reject(new Error('lost'));
    const el = app.show({ questions: COLOUR, onRespond: lose });
    await type(app, el, 'blue');
    await press(app, controlOf(el, 'Send answer'));
    await type(app, el, 'dark blue');

    app.show({
      questions: COLOUR,
      relayedAs: 'manager-request',
      verdict: true,
      answer: 'blue',
    });
    const closed = {
      questions: COLOUR,
      expired: true,
      onSendAsMessage: vi.fn(),
    };
    expect(sendButton(app.show(closed))).toBeDefined();
    expect(el.textContent).toContain('dark blue');

    app.show({
      questions: COLOUR,
      relayedAs: 'manager-request',
      verdict: false,
    });
    expect(sendButton(app.show(closed))).toBeUndefined();
  });

  it('is not offered on an answered card, one with a secret question, or one that holds no answer', async () => {
    const app = await startApp();
    const onSendAsMessage = vi.fn();
    const secret = [{ question: 'The password?', options: [], secret: true }];
    await type(app, app.show({ questions: secret }), 'hunter2');
    const el = app.show({ questions: secret, expired: true, onSendAsMessage });
    expect(sendButton(el)).toBeUndefined();
    expect(el.textContent).not.toContain('hunter2');

    app.show({ questions: COLOUR });
    app.show({ questions: COLOUR, expired: true, onSendAsMessage });
    expect(sendButton(el)).toBeUndefined();

    await type(app, app.show({ questions: COLOUR }), 'blue');
    app.show({ questions: COLOUR, verdict: true, onSendAsMessage });
    app.show({ questions: COLOUR, expired: true, onSendAsMessage });
    expect(sendButton(el)).toBeUndefined();
  });
});
