// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../../shared/contracts';
import { boardCard } from '../__fixtures__/board-cards';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { pressRowMenuItem, rowMenuLabels } from '../__tests__/row-menu';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import { writeStoredQueueState } from '../chats/queued-message-store';
import {
  type ThreadDoneDismissals,
  ThreadDoneDismissalsContext,
  ThreadFinishKeysContext,
} from '../chats/thread-done-context';
import {
  ThreadContextReaderContext,
  threadContextReaderOf,
} from '../chats/thread-question-context';
import {
  ThreadReplyContext,
  type ThreadReplySender,
} from '../chats/thread-reply';
import {
  ThreadIdentityContext,
  ThreadOpenContext,
} from '../chats/thread-title';
import { ASK_AFTER_MS } from '../chats/use-suggested-reply';
import { ThreadArchiveContext } from '../components/thread-archive';
import type { ThreadIdentity } from '../components/thread-head';
import { CardLayoutProvider } from '../components/transcript-card';
import type { DaemonApis } from '../daemon-api';
import { AttentionCardBody } from './attention-card';
import type { AttentionCard } from './use-attention-cards';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

stubResizeObserver();

const HANDLE: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'launch-token',
  version: '1.0.0',
  startedAt: '2026-11-28T00:00:00.000Z',
};

type BoardCardOptions = NonNullable<Parameters<typeof boardCard>[1]>;

interface Setup {
  reply?: ThreadReplySender | null;
  dismiss?: ThreadDoneDismissals['dismiss'];
  identity?: ThreadIdentity;
  pages?: readonly object[];
  onRetry?: (runId: string) => Promise<void>;
  archive?: () => void;
  open?: (runId: string) => void;
}

const mounted: { root: Root; container: HTMLElement }[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function slot(scope: ParentNode, name: string): HTMLElement {
  const found = scope.querySelector<HTMLElement>(`[data-slot="${name}"]`);
  if (found === null) {
    throw new Error(`no data-slot="${name}" drawn`);
  }
  return found;
}

function readerOf(
  pages: readonly object[],
): ReturnType<typeof threadContextReaderOf> {
  return threadContextReaderOf(
    {
      listRunItems: vi.fn(),
      listCallMessages: vi.fn(),
      readLocalImage: vi.fn(),
      readLocalFile: vi.fn(),
      readArtifactAnswers: vi.fn(),
      saveArtifactAnswers: vi.fn(),
      readRunArtifacts: vi.fn().mockResolvedValue({ artifacts: pages }),
    },
    HANDLE,
  );
}

function mount(): { root: Root; container: HTMLElement } {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  return { root, container };
}

const type = (field: HTMLTextAreaElement, value: string): Promise<void> =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

/** Draws the card, or draws it again into a container an earlier call returned. */
async function draw(
  card: AttentionCard,
  runId: string,
  setup: Setup = {},
  into?: HTMLElement,
): Promise<HTMLElement> {
  const { root, container } =
    mounted.find((entry) => entry.container === into) ?? mount();
  const dismissals: ThreadDoneDismissals = {
    through: new Map(),
    finishes: new Map(),
    dismissedAt: new Map(),
    dismiss: setup.dismiss ?? vi.fn(),
  };
  const reply =
    setup.reply === undefined
      ? {
          send: vi.fn(() => Promise.resolve()),
          upload: vi.fn(() => Promise.resolve('')),
        }
      : setup.reply;
  const identities = new Map<string, ThreadIdentity>(
    setup.identity === undefined ? [] : [[runId, setup.identity]],
  );
  await act(async () => {
    root.render(
      <CardLayoutProvider value="gallery">
        <ThreadOpenContext.Provider value={setup.open ?? vi.fn()}>
          <ThreadReplyContext.Provider value={reply}>
            <ThreadArchiveContext.Provider
              value={() => setup.archive ?? vi.fn()}>
              <ThreadDoneDismissalsContext.Provider value={dismissals}>
                <ThreadFinishKeysContext.Provider
                  value={new Map([[runId, `fk-${runId}`]])}>
                  <ThreadIdentityContext.Provider value={identities}>
                    <ThreadContextReaderContext.Provider
                      value={
                        setup.pages === undefined ? null : readerOf(setup.pages)
                      }>
                      <AttentionCardBody
                        card={card}
                        onAnswer={() => undefined}
                        onCloseItem={() => undefined}
                        onRetry={setup.onRetry}
                      />
                    </ThreadContextReaderContext.Provider>
                  </ThreadIdentityContext.Provider>
                </ThreadFinishKeysContext.Provider>
              </ThreadDoneDismissalsContext.Provider>
            </ThreadArchiveContext.Provider>
          </ThreadReplyContext.Provider>
        </ThreadOpenContext.Provider>
      </CardLayoutProvider>,
    );
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
  return container;
}

function finishedCard(
  runId: string,
  options: BoardCardOptions = {},
): AttentionCard {
  return {
    key: `finished:${runId}`,
    at: null,
    kind: 'finished',
    card: boardCard(runId, {
      column: 'done',
      title: 'Otter — ship the badge',
      ...options,
    }),
  };
}

function decisionCard(
  runId: string,
  needsYou: string,
  summary: string,
): AttentionCard {
  return {
    key: `finished:${runId}`,
    at: null,
    kind: 'decision',
    card: boardCard(runId, {
      column: 'done',
      title: 'Otter — ship the badge',
      outcome: { summary, needsYou },
    }),
  };
}

function failedCard(
  runId: string,
  teamId: string | null = null,
  options: BoardCardOptions = {},
  led: { teamOrigin?: 'agent' | 'chat'; retryRefused?: boolean } = {},
): AttentionCard {
  const card = boardCard(runId, {
    status: 'failed',
    title: 'Flaky e2e',
    ...options,
  });
  const { teamOrigin = null, retryRefused } = led;
  return {
    key: `failed:${runId}`,
    at: null,
    kind: 'failed',
    card: {
      ...card,
      run: { ...card.run, teamId, teamOrigin },
      ...(retryRefused === undefined ? {} : { retryRefused }),
    },
  };
}

const mainOf = (el: HTMLElement): (string | null)[] =>
  [...el.querySelectorAll('[data-form="main"]')].map(
    (button) => button.textContent,
  );

const rowSlotsOf = (el: HTMLElement): (string | undefined)[] =>
  [
    ...slot(el, 'inbox-card-row').querySelectorAll<HTMLButtonElement>('button'),
  ].map((node) => node.dataset.slot);

describe('the Inbox thread card, as the user meets it', () => {
  it('a decision card says what it needs from the user before its summary, with exactly one main button, Reply', async () => {
    const el = await draw(
      decisionCard(
        'r-decision',
        'Decide whether to add the ship label to PR #412.',
        'The badge fix is merged.',
      ),
      'r-decision',
    );

    const why = slot(el, 'inbox-card-needs-you');
    const summary = slot(el, 'inbox-card-what-happened');
    expect(why.textContent).toContain(
      'Decide whether to add the ship label to PR #412.',
    );
    expect(summary.textContent).toContain('The badge fix is merged.');
    expect(
      why.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(mainOf(el)).toEqual(['Reply']);
  });

  it('a finished card whose agent marked an answer shows that answer whole on the card, and keeps the decision', async () => {
    const answer = Array.from(
      { length: 60 },
      (_, n) => `Line ${n}: what the change does.`,
    ).join('\n\n');
    const el = await draw(
      finishedCard('r-answer', {
        outcome: {
          summary: 'The recorded summary.',
          needsYou: 'Decide whether to merge PR #412.',
        },
        report: answer,
        answered: true,
      }),
      'r-answer',
    );

    const section = slot(el, 'inbox-card-what-happened');
    expect(section.querySelector('h4')?.textContent).toBe('Answer');
    expect(section.textContent).not.toContain('The recorded summary.');
    expect(el.querySelector('[data-slot="inbox-card-report"]')).toBeNull();
    const summary = slot(section, 'inbox-card-summary');
    expect(summary.dataset.clamped).toBe('true');
    const toggle = slot(section, 'inbox-card-summary-toggle');
    expect(toggle.textContent).toContain('Show full answer');
    act(() => toggle.click());
    expect(summary.dataset.clamped).toBeUndefined();
    expect(summary.textContent).toContain('Line 59: what the change does.');
    expect(slot(el, 'inbox-card-needs-you').textContent).toContain(
      'Decide whether to merge PR #412.',
    );
    expect(el.querySelector('[data-slot="inbox-card-later"]')).toBeNull();
  });

  it('a report longer than three lines is folded behind Show full report and unfolds on a press; a report equal to the summary is not drawn', async () => {
    const report = [
      'The badge is in the footer.',
      'Tests pass on the branch.',
      'Checked the wide and the narrow layout.',
      'Screenshots are with the report.',
      'Nothing else changed.',
      'Ready for a look.',
    ].join('\n');
    const el = await draw(
      finishedCard('r-report', {
        outcome: { summary: 'The badge shipped.' },
        agentReport: report,
      }),
      'r-report',
    );

    expect(slot(el, 'inbox-card-report').dataset.clamped).toBe('true');
    expect(slot(el, 'inbox-card-report-toggle').textContent).toContain(
      'Show full report',
    );
    act(() => {
      slot(el, 'inbox-card-report-toggle').click();
    });
    expect(slot(el, 'inbox-card-report-toggle').textContent).toContain(
      'Show less',
    );
    expect(slot(el, 'inbox-card-report').dataset.clamped).not.toBe('true');

    const same = await draw(
      finishedCard('r-same', {
        outcome: { summary: 'The badge shipped.' },
        agentReport: 'The badge shipped.',
      }),
      'r-same',
    );
    expect(same.querySelector('[data-slot="inbox-card-report"]')).toBeNull();
  });

  it('Reply opens the reply box over the buttons, and sending what is typed calls the thread sender with its run id and text', async () => {
    const send = vi.fn(() => Promise.resolve());
    const el = await draw(
      decisionCard(
        'r-reply',
        'Decide on the ship label.',
        'The badge is merged.',
      ),
      'r-reply',
      { reply: { send, upload: vi.fn(() => Promise.resolve('')) } },
    );

    act(() => {
      slot(el, 'inbox-card-reply').click();
    });
    const box = slot(el, 'inbox-card-reply-box');
    expect(box.closest('[data-slot="attention-card-foot"]')).not.toBeNull();
    const field = box.querySelector<HTMLTextAreaElement>('textarea');
    expect(field).not.toBeNull();
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(field, 'Try the retry flag');
      field!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const sendButton = [
      ...box.querySelectorAll<HTMLButtonElement>('button'),
    ].find((button) =>
      /^Send/.test(
        button.getAttribute('aria-label') ?? button.textContent ?? '',
      ),
    );
    expect(sendButton).toBeDefined();
    await act(async () => {
      sendButton!.click();
      await Promise.resolve();
    });
    expect(send).toHaveBeenCalledExactlyOnceWith('r-reply', {
      text: 'Try the retry flag',
      clientMessageId: expect.any(String),
    });
  });

  it('an open reply box leaves the row in its place and closes from its own button, keeping the draft', async () => {
    const el = await draw(
      decisionCard(
        'r-open',
        'Decide on the ship label.',
        'The badge is merged.',
      ),
      'r-open',
    );

    act(() => {
      slot(el, 'inbox-card-reply').click();
    });
    const box = slot(el, 'inbox-card-reply-box');
    expect(slot(el, 'inbox-card-reply').getAttribute('aria-expanded')).toBe(
      'true',
    );
    const field = box.querySelector<HTMLTextAreaElement>('textarea')!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(field, 'Half a thought');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });

    act(() => {
      slot(box, 'inbox-card-reply-close').click();
    });
    expect(el.querySelector('[data-slot="inbox-card-reply-box"]')).toBeNull();
    act(() => {
      slot(el, 'inbox-card-reply').click();
    });
    expect(
      slot(el, 'inbox-card-reply-box').querySelector('textarea')!.value,
    ).toBe('Half a thought');
  });

  it('on a phone, the ⋯ trigger of the row is a filled tile as tall as the buttons beside it', async () => {
    stubPhoneViewport();
    const el = await draw(
      decisionCard('r-tile', 'Decide on the label.', 'Merged.'),
      'r-tile',
    );
    const more = slot(el, 'inbox-card-more');
    const archive = slot(el, 'inbox-card-archive');
    expect(more.className).toContain('max-sm:bg-accent');
    expect(archive.className).toContain('max-sm:bg-accent');
    expect(more.className).toContain('max-sm:h-touch');
    expect(archive.className).toContain('max-sm:h-touch');
  });

  it('on a phone, a decision is taken off Needs you from the row, without opening or archiving the chat', async () => {
    stubPhoneViewport();
    const dismiss = vi.fn();
    const archive = vi.fn();
    const open = vi.fn();
    const el = await draw(
      decisionCard('p-3', 'Say which label.', 'Shipped.'),
      'p-3',
      { dismiss, archive, open },
    );
    expect(rowSlotsOf(el)).toEqual([
      'inbox-card-reply',
      'inbox-card-dismiss',
      'inbox-card-more',
      'inbox-card-archive',
    ]);
    act(() => slot(el, 'inbox-card-dismiss').click());
    expect(dismiss).toHaveBeenCalledExactlyOnceWith('p-3', null);
    expect(archive).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it.each([['finished', () => finishedCard('p-1')]])(
    'on a phone, a %s card leads with Reply, archives from the row, and puts Hide and Open chat behind ⋯',
    async (_kind, make) => {
      stubPhoneViewport();
      const dismiss = vi.fn();
      const archive = vi.fn();
      const open = vi.fn();
      const el = await draw(make(), 'p-1', { dismiss, archive, open });
      expect(mainOf(el)).toEqual(['Reply']);
      expect(rowSlotsOf(el)).toEqual([
        'inbox-card-reply',
        'inbox-card-more',
        'inbox-card-archive',
      ]);
      expect(await rowMenuLabels(slot(el, 'inbox-card-more'))).toEqual([
        'Hide',
        'Open chat',
      ]);

      act(() => slot(el, 'inbox-card-archive').click());
      expect(archive).toHaveBeenCalledTimes(1);

      await pressRowMenuItem(slot(el, 'inbox-card-more'), 'Hide');
      expect(dismiss).toHaveBeenCalledExactlyOnceWith('p-1', null);

      expect(open).not.toHaveBeenCalled();
      await pressRowMenuItem(slot(el, 'inbox-card-more'), 'Open chat');
      expect(open).toHaveBeenCalledExactlyOnceWith('p-1');
    },
  );

  it('on a phone, a failed card keeps Try again, Reply and Open chat on the row', async () => {
    stubPhoneViewport();
    const el = await draw(failedCard('p-2'), 'p-2', {
      onRetry: vi.fn(() => Promise.resolve()),
    });
    expect(rowSlotsOf(el)).toEqual([
      'inbox-card-retry',
      'inbox-card-reply',
      'inbox-card-more',
      'inbox-card-go',
    ]);
  });

  it.each([
    ['a saved agent’s chat', 'agent'],
    ['a chat that became a team', 'chat'],
  ] as const)(
    'offers Try again on %s unless the daemon says it would refuse it',
    async (_what, teamOrigin) => {
      const onRetry = vi.fn(() => Promise.resolve());
      const led = await draw(
        failedCard('l-1', `${teamOrigin}:x`, {}, { teamOrigin }),
        'l-1',
        { onRetry },
      );
      expect(
        led.querySelector('[data-slot="inbox-card-retry"]'),
      ).not.toBeNull();

      const refused = await draw(
        failedCard(
          'l-2',
          `${teamOrigin}:x`,
          {},
          { teamOrigin, retryRefused: true },
        ),
        'l-2',
        { onRetry },
      );
      expect(
        refused.querySelector('[data-slot="inbox-card-retry"]'),
      ).toBeNull();
    },
  );

  it('a solo failed card leads with Try again; a team run has none and leads with Reply; both keep Archive and Hide apart', async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    const solo = await draw(failedCard('f-1'), 'f-1', { onRetry });
    expect(mainOf(solo)).toEqual(['Try again']);
    expect(slot(solo, 'inbox-card-archive').textContent).toBe('Archive');
    expect(slot(solo, 'inbox-card-dismiss').textContent).toBe('Hide');

    const team = await draw(failedCard('f-2', 'team-1'), 'f-2', { onRetry });
    expect(mainOf(team)).toEqual(['Reply']);
    expect(slot(team, 'inbox-card-dismiss').textContent).toBe('Hide');
  });
});

describe("a suggested reply in an Inbox card's Reply", () => {
  const quiet = (): (() => void) => () => undefined;

  function suggestingSender() {
    const heard = { changed: () => {}, lost: () => {} };
    const api = {
      suggestReply: vi.fn().mockResolvedValue({
        status: 'ready',
        id: 'sr_1',
        text: 'Merge it',
        reason: null,
        afterSeq: 3,
      }),
      reportSuggestedReply: vi
        .fn<DaemonApis['suggestedReplies']['reportSuggestedReply']>()
        .mockResolvedValue({ counted: true }),
    };
    return {
      send: vi.fn(() => Promise.resolve()),
      upload: vi.fn(() => Promise.resolve('')),
      heard,
      suggestions: {
        api,
        client: {
          onReconnect: quiet,
          onDisconnect: (listener: () => void) => {
            heard.lost = listener;
            return () => {};
          },
          onSuggestedRepliesChanged: (listener: () => void) => {
            heard.changed = listener;
            return () => {};
          },
          onSuggestedReplyClosed: quiet,
        },
      },
    };
  }

  const pause = (): Promise<void> =>
    act(
      () =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, ASK_AFTER_MS + 100);
        }),
    );

  async function openReply(
    card: AttentionCard,
    runId: string,
  ): Promise<{
    el: HTMLElement;
    sender: ReturnType<typeof suggestingSender>;
    field: HTMLTextAreaElement;
  }> {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const sender = suggestingSender();
    const el = await draw(card, runId, { reply: sender });
    await act(async () => {
      slot(el, 'inbox-card-reply').click();
    });
    return {
      el,
      sender,
      field: slot(el, 'inbox-card-reply-box').querySelector('textarea')!,
    };
  }

  const press = async (
    field: HTMLTextAreaElement,
    key: string,
  ): Promise<void> => {
    await act(async () => {
      field.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          code: key,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  };

  it.each([
    ['finished', () => finishedCard('r-done')],
    ['decision', () => decisionCard('r-done', 'Say which label.', 'Shipped.')],
  ])(
    'asks once for a %s card, takes it on Tab and sends it on the Enter after',
    async (_kind, make) => {
      const { el, sender, field } = await openReply(make(), 'r-done');
      await pause();

      expect(
        sender.suggestions.api.suggestReply,
      ).toHaveBeenCalledExactlyOnceWith(
        { runId: 'r-done' },
        { signal: expect.any(AbortSignal) },
      );
      expect(slot(el, 'suggested-reply').textContent).toContain('Merge it');
      await press(field, 'Tab');
      expect(field.value).toBe('Merge it');
      expect(sender.send).not.toHaveBeenCalled();

      await press(field, 'Enter');
      expect(sender.send).toHaveBeenCalledExactlyOnceWith('r-done', {
        text: 'Merge it',
        clientMessageId: expect.any(String),
      });
      expect(
        sender.suggestions.api.reportSuggestedReply.mock.calls.map(
          ([{ reportSuggestedReplyDto }]) => reportSuggestedReplyDto.outcome,
        ),
      ).toEqual(['shown', 'used', 'sent_as_is']);
    },
  );

  function teamAtWork(runId: string, rootsWorking: number): AttentionCard {
    const card = decisionCard(runId, 'Say which label.', 'Shipped.');
    if (card.kind !== 'decision') {
      throw new Error('expected a decision card');
    }
    return {
      ...card,
      card: {
        ...card.card,
        run: {
          ...card.card.run,
          teamId: 'team-1',
          status: 'running',
          rootsWorking,
        },
      },
    };
  }

  it('asks from a team whose lead has replied while its members work', async () => {
    const { sender } = await openReply(teamAtWork('r-team', 0), 'r-team');
    await pause();

    expect(sender.suggestions.api.suggestReply).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a failed team thread', () => failedCard('r-fail', 'team-1')],
    ['a team whose lead is at work', () => teamAtWork('r-fail', 1)],
    [
      'a chat back at work',
      () => finishedCard('r-fail', { status: 'running' }),
    ],
  ])('asks nothing from %s', async (_name, make) => {
    const { el, sender } = await openReply(make(), 'r-fail');
    await pause();

    expect(sender.suggestions.api.suggestReply).not.toHaveBeenCalled();
    expect(el.querySelector('[data-slot="suggested-reply"]')).toBeNull();
  });

  it.each([
    ['a paused queue', true, 0],
    ['no queue', false, 1],
  ])('reads a thread with %s as it opens', async (_name, queued, asks) => {
    if (queued) {
      writeStoredQueueState({
        queues: {
          'r-queued': [{ id: 'q1', text: 'also the tests', images: [] }],
        },
        paused: new Set(['r-queued']),
        sending: {},
      });
    }
    const { sender } = await openReply(finishedCard('r-queued'), 'r-queued');
    await pause();

    expect(sender.suggestions.api.suggestReply).toHaveBeenCalledTimes(asks);
  });

  it('asks nothing of a field the user left before the pause passed', async () => {
    const { sender, field } = await openReply(finishedCard('r-left'), 'r-left');
    await act(async () => field.blur());
    await pause();

    expect(sender.suggestions.api.suggestReply).not.toHaveBeenCalled();
    await act(async () => field.focus());
    await pause();
    expect(sender.suggestions.api.suggestReply).toHaveBeenCalledTimes(1);
  });

  async function shownThenLeft(runId: string) {
    const opened = await openReply(finishedCard(runId), runId);
    await pause();
    await act(async () => opened.field.blur());
    expect(slot(opened.el, 'suggested-reply').textContent).toContain(
      'Merge it',
    );
    return opened;
  }

  it('takes a shown reply away when suggestions are switched off while focus is off the field', async () => {
    const { el, sender } = await shownThenLeft('r-off');
    sender.suggestions.api.suggestReply.mockResolvedValue({
      status: 'none',
      id: null,
      text: null,
      reason: 'off',
      afterSeq: 3,
    });
    await act(async () => sender.heard.changed());
    await pause();

    expect(el.querySelector('[data-slot="suggested-reply"]')).toBeNull();
  });

  it('keeps a ready reply while the daemon is out of reach', async () => {
    const { el, sender } = await shownThenLeft('r-away');
    await act(async () => {
      sender.heard.lost();
      sender.heard.changed();
    });
    await pause();

    expect(slot(el, 'suggested-reply').textContent).toContain('Merge it');
    expect(sender.suggestions.api.suggestReply).toHaveBeenCalledTimes(1);
  });

  const outcomesOf = (sender: ReturnType<typeof suggestingSender>): string[] =>
    sender.suggestions.api.reportSuggestedReply.mock.calls.map(
      ([{ reportSuggestedReplyDto }]) => reportSuggestedReplyDto.outcome,
    );

  const closeInbox = (): void => {
    const { root, container } = mounted.pop()!;
    act(() => root.unmount());
    container.remove();
  };

  async function reopen(
    card: AttentionCard,
    runId: string,
    sender: ReturnType<typeof suggestingSender>,
  ): Promise<HTMLTextAreaElement> {
    const el = await draw(card, runId, { reply: sender });
    return slot(el, 'inbox-card-reply-box').querySelector('textarea')!;
  }

  async function takeAndClose(
    runId: string,
  ): Promise<ReturnType<typeof suggestingSender>> {
    const { sender, field } = await openReply(finishedCard(runId), runId);
    await pause();
    await press(field, 'Tab');
    closeInbox();
    return sender;
  }

  it.each([
    ['as it was', null, 'sent_as_is'],
    ['rewritten', 'Merge it tomorrow', 'sent_edited'],
  ])(
    'counts a reply taken before the Inbox closed and sent %s after',
    async (_how, rewritten, outcome) => {
      const runId = `r-${outcome}`;
      const sender = await takeAndClose(runId);
      const field = await reopen(finishedCard(runId), runId, sender);
      expect(sender.send).not.toHaveBeenCalled();
      if (rewritten !== null) {
        await type(field, rewritten);
      }
      await press(field, 'Enter');

      expect(sender.send).toHaveBeenCalledTimes(1);
      expect(outcomesOf(sender)).toEqual(['shown', 'used', outcome]);
    },
  );

  it('counts nothing as sent when the reply taken was erased and the Reply opened again on other words', async () => {
    const { sender, field } = await openReply(
      finishedCard('r-erased'),
      'r-erased',
    );
    await pause();
    await press(field, 'Tab');
    await type(field, '');
    closeInbox();

    const el = await draw(finishedCard('r-erased'), 'r-erased', {
      reply: sender,
    });
    await act(async () => slot(el, 'inbox-card-reply').click());
    const again = slot(el, 'inbox-card-reply-box').querySelector('textarea')!;
    await type(again, 'Hold it until Monday');
    await press(again, 'Enter');

    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(outcomesOf(sender)).toEqual(['shown', 'used']);
  });

  it('counts a reply on its way as sent, though the field was erased for the next words meanwhile', async () => {
    const { sender, field } = await openReply(finishedCard('r-out'), 'r-out');
    await pause();
    await press(field, 'Tab');
    let land!: () => void;
    sender.send.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        land = resolve;
      }),
    );
    await press(field, 'Enter');
    await type(field, '');
    await type(field, 'And tell me when it is out');
    await act(async () => land());

    expect(outcomesOf(sender)).toEqual(['shown', 'used', 'sent_as_is']);
    await press(field, 'Enter');
    expect(sender.send).toHaveBeenCalledTimes(2);
    expect(outcomesOf(sender)).toEqual(['shown', 'used', 'sent_as_is']);
  });

  it('counts it once when the send is refused and retried from the Not sent card', async () => {
    const sender = await takeAndClose('r-refused');
    sender.send.mockRejectedValueOnce(new Error('the thread refused it'));
    await press(
      await reopen(finishedCard('r-refused'), 'r-refused', sender),
      'Enter',
    );
    expect(outcomesOf(sender)).toEqual(['shown', 'used']);
    closeInbox();

    const finished = finishedCard('r-refused');
    if (finished.kind !== 'finished') {
      throw new Error('expected a finished card');
    }
    const notSent: AttentionCard = {
      key: 'unsent-reply:r-refused',
      at: null,
      kind: 'unsent-reply',
      card: finished.card,
    };
    await press(await reopen(notSent, 'r-refused', sender), 'Enter');

    expect(sender.send).toHaveBeenCalledTimes(2);
    expect(sender.send.mock.calls[1]).toEqual(sender.send.mock.calls[0]);
    expect(outcomesOf(sender)).toEqual(['shown', 'used', 'sent_as_is']);
  });
});

describe('a decision whose thread is still working', () => {
  const ask = { message: 'Try the build.', seq: 4 };
  const card = (
    column: 'working' | 'done',
    status: string,
    runId = 'r-still',
  ): AttentionCard => ({
    key: `finished:${runId}`,
    at: null,
    kind: 'decision',
    card: boardCard(runId, {
      column,
      status,
      flag: ask,
      finishKey: `fk-${runId}`,
    }),
  });
  const note = (el: HTMLElement): string | null =>
    el.querySelector('[data-slot="inbox-card-still"]')?.textContent ?? null;
  const pressReply = (el: HTMLElement): Promise<void> =>
    act(async () => slot(el, 'inbox-card-reply').click());

  it('says the user can decide now or later, and keeps a short line once the reply box is open', async () => {
    const el = await draw(card('working', 'running'), 'r-still');

    expect(note(el)).toBe('Still working — decide now or later');

    await pressReply(el);
    expect(note(el)).toBe('Still working');
  });

  it('takes the short line away once the thread finishes, without touching the reply being typed', async () => {
    const el = await draw(card('working', 'running', 'r-typing'), 'r-typing');
    await pressReply(el);
    const field = el.querySelector('textarea')!;
    await act(async () => field.focus());
    await type(field, 'Looks good');
    expect(note(el)).toBe('Still working');

    await draw(card('done', 'completed', 'r-typing'), 'r-typing', {}, el);

    expect(note(el)).toBeNull();
    expect(el.querySelector('textarea')).toBe(field);
    expect(field.value).toBe('Looks good');
    expect(document.activeElement).toBe(field);
  });

  it('says nothing of it once the thread finished', async () => {
    expect(note(await draw(card('done', 'completed'), 'r-still'))).toBeNull();
  });
});
