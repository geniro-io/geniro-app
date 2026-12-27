// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../../shared/contracts';
import { boardCard } from '../__fixtures__/board-cards';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { pressRowMenuItem, rowMenuLabels } from '../__tests__/row-menu';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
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
import { ThreadArchiveContext } from '../components/thread-archive';
import type { ThreadIdentity } from '../components/thread-head';
import { CardLayoutProvider } from '../components/transcript-card';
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

async function draw(
  card: AttentionCard,
  runId: string,
  setup: Setup = {},
): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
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
        <ThreadOpenContext.Provider value={vi.fn()}>
          <ThreadReplyContext.Provider value={reply}>
            <ThreadArchiveContext.Provider value={() => vi.fn()}>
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

describe('the Inbox thread card, as the user meets it', () => {
  it('a decision card shows Needs decision, its summary, what it needs from the user, and exactly one primary button, Reply', async () => {
    const el = await draw(
      decisionCard(
        'r-decision',
        'Decide whether to add the ship label to PR #412.',
        'The badge fix is merged.',
      ),
      'r-decision',
    );

    expect(slot(el, 'inbox-card-status').textContent).toContain(
      'Needs decision',
    );
    expect(slot(el, 'inbox-card-what-happened').textContent).toContain(
      'The badge fix is merged.',
    );
    expect(slot(el, 'inbox-card-needs-you').textContent).toContain(
      'Decide whether to add the ship label to PR #412.',
    );
    const primary = slot(el, 'inbox-card-primary');
    expect(primary.querySelectorAll('button')).toHaveLength(1);
    expect(slot(primary, 'inbox-card-reply').textContent).toContain('Reply');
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

  it('Reply opens the reply box inside the card, and sending what is typed calls the thread sender with its run id and text', async () => {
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
    expect(box.closest('[data-slot="inbox-thread-card"]')).not.toBeNull();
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

  it("an open reply box takes the primary Reply's place and closes from its own button, keeping the draft", async () => {
    const el = await draw(
      decisionCard(
        'r-open',
        'Decide on the ship label.',
        'The badge is merged.',
      ),
      'r-open',
    );

    act(() => {
      slot(slot(el, 'inbox-card-primary'), 'inbox-card-reply').click();
    });
    const box = slot(el, 'inbox-card-reply-box');
    expect(el.querySelector('[data-slot="inbox-card-primary"]')).toBeNull();
    expect(el.querySelector('[data-slot="inbox-card-reply"]')).toBeNull();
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
    const reply = slot(slot(el, 'inbox-card-primary'), 'inbox-card-reply');
    act(() => {
      reply.click();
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
    const go = slot(el, 'inbox-card-go');
    expect(more.className).toContain('bg-accent');
    expect(go.className).toContain('bg-accent');
    expect(more.className).toContain('h-[52px]');
    expect(go.className).toContain('h-[52px]');
  });

  it('on a phone, a finished card leads with Reply, keeps Go to thread on the row, and puts Dismiss and Archive behind ⋯', async () => {
    stubPhoneViewport();
    const dismiss = vi.fn();
    const el = await draw(finishedCard('p-1'), 'p-1', { dismiss });
    expect(slot(el, 'inbox-card-primary').textContent).toContain('Reply');
    expect(
      [
        ...slot(el, 'inbox-card-row').querySelectorAll<HTMLButtonElement>(
          'button',
        ),
      ].map((node) => node.dataset.slot),
    ).toEqual(['inbox-card-go', 'inbox-card-more']);
    expect(el.querySelector('[data-slot="inbox-card-apart"]')).toBeNull();
    expect(await rowMenuLabels(slot(el, 'inbox-card-more'))).toEqual([
      'Dismiss',
      'Archive',
    ]);

    await pressRowMenuItem(slot(el, 'inbox-card-more'), 'Dismiss');
    expect(dismiss).toHaveBeenCalledExactlyOnceWith('p-1', null);
  });

  it.each([
    ['a saved agent’s chat', 'agent'],
    ['a chat that became a team', 'chat'],
  ] as const)(
    'offers Retry on %s unless the daemon says it would refuse it',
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

  it('a solo failed card leads with Retry and keeps Dismiss apart; a team run has no Retry, leads with Reply and keeps Dismiss apart too', async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    const solo = await draw(failedCard('f-1'), 'f-1', { onRetry });
    const primary = slot(solo, 'inbox-card-primary');
    expect(primary.querySelectorAll('button')).toHaveLength(1);
    expect(slot(primary, 'inbox-card-retry').textContent).toContain('Retry');
    expect(
      slot(slot(solo, 'inbox-card-apart'), 'inbox-card-dismiss').textContent,
    ).toContain('Dismiss');
    expect(
      slot(slot(solo, 'inbox-card-row'), 'inbox-card-archive').textContent,
    ).toContain('Archive');

    const team = await draw(failedCard('f-2', 'team-1'), 'f-2', { onRetry });
    expect(team.querySelector('[data-slot="inbox-card-retry"]')).toBeNull();
    expect(
      slot(slot(team, 'inbox-card-primary'), 'inbox-card-reply').textContent,
    ).toContain('Reply');
    expect(
      slot(slot(team, 'inbox-card-apart'), 'inbox-card-dismiss').textContent,
    ).toContain('Dismiss');
  });
});
