// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../../shared/contracts';
import { boardCard } from '../__fixtures__/board-cards';
import { questionRequest } from '../__fixtures__/open-requests';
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
  type ThreadDestinations,
  ThreadDestinationsContext,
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

const WORKING_THREAD: ThreadIdentity = {
  title: 'Otter — ship the badge',
  face: { kind: 'agent', icon: 'terminal', name: 'claude' },
  pullRequest: {
    number: 412,
    state: 'open',
    url: 'https://github.com/acme/app/pull/412',
  },
  status: { attention: 'working', text: 'Working' },
  agentLabel: 'claude',
  isTeam: false,
  boardCard: { identifier: 'WEB-7', title: 'Badge', status: 'todo' },
  project: 'Web',
  projectColor: 'teal',
};

type BoardCardOptions = NonNullable<Parameters<typeof boardCard>[1]>;

interface Setup {
  destinations?: ThreadDestinations;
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
          <ThreadDestinationsContext.Provider
            value={
              setup.destinations ?? {
                openChat: vi.fn(),
                popOut: vi.fn(),
                goToPage: vi.fn(),
              }
            }>
            <ThreadReplyContext.Provider value={reply}>
              <ThreadArchiveContext.Provider value={() => vi.fn()}>
                <ThreadDoneDismissalsContext.Provider value={dismissals}>
                  <ThreadFinishKeysContext.Provider
                    value={new Map([[runId, `fk-${runId}`]])}>
                    <ThreadIdentityContext.Provider value={identities}>
                      <ThreadContextReaderContext.Provider
                        value={
                          setup.pages === undefined
                            ? null
                            : readerOf(setup.pages)
                        }>
                        <AttentionCardBody
                          card={card}
                          onAnswer={() => undefined}
                          onRetry={setup.onRetry}
                        />
                      </ThreadContextReaderContext.Provider>
                    </ThreadIdentityContext.Provider>
                  </ThreadFinishKeysContext.Provider>
                </ThreadDoneDismissalsContext.Provider>
              </ThreadArchiveContext.Provider>
            </ThreadReplyContext.Provider>
          </ThreadDestinationsContext.Provider>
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
): AttentionCard {
  const card = boardCard(runId, {
    status: 'failed',
    title: 'Flaky e2e',
    ...options,
  });
  return {
    key: `failed:${runId}`,
    at: null,
    kind: 'failed',
    card: { ...card, run: { ...card.run, teamId } },
  };
}

function page(
  artifactId: string,
  kind: string | null,
  title: string,
  seq: number,
): object {
  return {
    artifactId,
    version: 1,
    title,
    summary: null,
    key: `key-${artifactId}`,
    at: '2026-11-28T10:05:00.000Z',
    seq,
    kind,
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

  it('a finished card with needsYou "" reads No action needed from you, with Archive as its primary', async () => {
    const el = await draw(
      finishedCard('r-finished', {
        outcome: { summary: 'The badge shipped.', needsYou: '' },
      }),
      'r-finished',
    );

    expect(slot(el, 'inbox-card-no-action').textContent).toContain(
      'No action needed from you',
    );
    expect(el.querySelector('[data-slot="inbox-card-needs-you"]')).toBeNull();
    const primary = slot(el, 'inbox-card-primary');
    expect(primary.querySelectorAll('button')).toHaveLength(1);
    expect(slot(primary, 'inbox-card-archive').textContent).toContain(
      'Archive',
    );
  });

  it('a finished card whose outcome has no needsYou draws neither needs-you nor no-action', async () => {
    const el = await draw(
      finishedCard('r-silent', { outcome: { summary: 'The badge shipped.' } }),
      'r-silent',
    );

    expect(slot(el, 'inbox-card-status').textContent).toContain('Finished');
    expect(slot(el, 'inbox-card-what-happened').textContent).toContain(
      'The badge shipped.',
    );
    expect(el.querySelector('[data-slot="inbox-card-needs-you"]')).toBeNull();
    expect(el.querySelector('[data-slot="inbox-card-no-action"]')).toBeNull();
  });

  it('a finished card whose outcome a later turn outdated draws the newest report and no needs-you, no-action or your-reply', async () => {
    const el = await draw(
      finishedCard('r-outdated', {
        outcome: {
          summary: 'Waiting on review.',
          needsYou: 'Add the ship label once it is approved.',
        },
        report: 'Merged and cleaned up.',
        outcomeOutdated: true,
      }),
      'r-outdated',
    );

    expect(slot(el, 'inbox-card-what-happened').textContent).toContain(
      'Merged and cleaned up.',
    );
    expect(slot(el, 'inbox-card-what-happened').textContent).not.toContain(
      'Waiting on review.',
    );
    expect(el.querySelector('[data-slot="inbox-card-needs-you"]')).toBeNull();
    expect(el.querySelector('[data-slot="inbox-card-no-action"]')).toBeNull();
    expect(el.querySelector('[data-slot="inbox-card-your-reply"]')).toBeNull();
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

  it('a short marked answer needs no toggle, and unmarked news after it stands under it in one line', async () => {
    const el = await draw(
      finishedCard('r-short', {
        report: 'Yes, done.',
        answered: true,
        later: '**The deploy failed** on the last step.\n\nMore below.',
      }),
      'r-short',
    );

    const section = slot(el, 'inbox-card-what-happened');
    expect(section.textContent).toContain('Yes, done.');
    expect(
      section.querySelector('[data-slot="inbox-card-summary-toggle"]'),
    ).toBeNull();
    expect(slot(el, 'inbox-card-later').textContent).toBe(
      'Since then:The deploy failed on the last step.',
    );
  });

  it('the main page comes first and is tagged Main; each page names its kind; one page carries no Main tag', async () => {
    const el = await draw(
      finishedCard('r-pages', {
        outcome: { summary: 'The badge shipped.', mainPage: 'acc-1' },
      }),
      'r-pages',
      {
        pages: [
          page('plan-1', 'plan', 'Plan for the badge', 4),
          page('acc-1', 'acceptance', 'Acceptance of the badge', 5),
        ],
      },
    );
    const pages = [
      ...slot(el, 'inbox-card-pages').querySelectorAll<HTMLElement>(
        '[data-slot="artifact-card"]',
      ),
    ];
    const [main, other] = pages;
    expect(pages).toHaveLength(2);
    expect(
      main?.querySelector('[data-slot="artifact-compact-main"]')?.textContent,
    ).toBe('Main');
    expect(main?.getAttribute('aria-label')).toContain('Acceptance report');
    expect(
      other?.querySelector('[data-slot="artifact-compact-main"]'),
    ).toBeNull();
    expect(other?.getAttribute('aria-label')).toContain('Plan');

    const lone = await draw(
      finishedCard('r-lone', { outcome: { summary: 'The badge shipped.' } }),
      'r-lone',
      { pages: [page('notes-1', null, 'Loose notes', 3)] },
    );
    const only = [
      ...slot(lone, 'inbox-card-pages').querySelectorAll<HTMLElement>(
        '[data-slot="artifact-card"]',
      ),
    ];
    const [single] = only;
    expect(only).toHaveLength(1);
    expect(single?.getAttribute('aria-label')).toContain('Loose notes');
    expect(
      single?.querySelector('[data-slot="artifact-compact-main"]'),
    ).toBeNull();
  });

  it.each([
    ['names no main page', null],
    ['names a page it never published', 'gone-1'],
  ])(
    'when the agent %s, the newest of several pages comes first, tagged Main',
    async (_case, mainPage) => {
      const el = await draw(
        finishedCard('r-newest', {
          outcome: { summary: 'The badge shipped.', mainPage },
        }),
        'r-newest',
        {
          pages: [
            page('acc-2', 'acceptance', 'Acceptance, second pass', 7),
            page('plan-1', 'plan', 'Plan for the badge', 4),
          ],
        },
      );
      const [first, second] = [
        ...slot(el, 'inbox-card-pages').querySelectorAll<HTMLElement>(
          '[data-slot="artifact-card"]',
        ),
      ];
      expect(
        first?.querySelector('[data-slot="artifact-compact-main"]'),
      ).not.toBeNull();
      expect(first?.getAttribute('aria-label')).toContain(
        'Acceptance, second pass',
      );
      expect(
        second?.querySelector('[data-slot="artifact-compact-main"]'),
      ).toBeNull();
    },
  );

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

  it('Dismiss on a finished card sits in the apart group, not the row, and dismisses the finish itself', async () => {
    const dismiss = vi.fn();
    const el = await draw(
      finishedCard('r-dismiss', {
        outcome: { summary: 'The badge shipped.', needsYou: '' },
      }),
      'r-dismiss',
      { dismiss },
    );

    const apart = slot(el, 'inbox-card-apart');
    const row = el.querySelector<HTMLElement>('[data-slot="inbox-card-row"]');
    expect(
      row?.querySelector('[data-slot="inbox-card-dismiss"]') ?? null,
    ).toBeNull();
    act(() => {
      slot(apart, 'inbox-card-dismiss').click();
    });
    expect(dismiss).toHaveBeenCalledExactlyOnceWith('r-dismiss', null);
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

  it('where Reply sits in the row, the open box hides the primary and the row Reply alone closes it', async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    const cards: [AttentionCard, string][] = [
      [
        finishedCard('r-row-finished', {
          outcome: { summary: 'The badge shipped.', needsYou: '' },
        }),
        'r-row-finished',
      ],
      [failedCard('r-row-failed'), 'r-row-failed'],
    ];
    for (const [card, runId] of cards) {
      const el = await draw(card, runId, { onRetry });
      const reply = slot(slot(el, 'inbox-card-row'), 'inbox-card-reply');
      expect(reply.getAttribute('aria-expanded')).toBe('false');

      act(() => {
        reply.click();
      });
      const box = slot(el, 'inbox-card-reply-box');
      expect(el.querySelector('[data-slot="inbox-card-primary"]')).toBeNull();
      expect(
        box.querySelector('[data-slot="inbox-card-reply-close"]'),
      ).toBeNull();
      expect(
        el.querySelectorAll('[data-slot="inbox-card-reply"]'),
      ).toHaveLength(1);
      expect(reply.getAttribute('aria-expanded')).toBe('true');

      act(() => {
        reply.click();
      });
      expect(el.querySelector('[data-slot="inbox-card-reply-box"]')).toBeNull();
      expect(
        slot(el, 'inbox-card-primary').querySelectorAll('button'),
      ).toHaveLength(1);
    }
  });

  it('the row and the apart action stay drawn while the reply field has focus, so the next tap lands where the finger is', async () => {
    const el = await draw(
      finishedCard('r-focus', {
        outcome: { summary: 'The badge shipped.', needsYou: '' },
      }),
      'r-focus',
    );
    act(() => {
      slot(slot(el, 'inbox-card-row'), 'inbox-card-reply').click();
    });
    const field = slot(el, 'inbox-card-reply-box').querySelector('textarea')!;
    act(() => field.focus());
    expect(document.activeElement).toBe(field);

    const footer = el.querySelector<HTMLElement>(
      '[data-actions="inbox-card"]',
    )!;
    const hiddenOnFocus = [footer, ...footer.querySelectorAll<HTMLElement>('*')]
      .flatMap((node) => [...node.classList])
      .filter((name) => /focus[^:]*\]?.*:hidden$/.test(name));
    expect(hiddenOnFocus).toEqual([]);
    expect(
      slot(el, 'inbox-card-row').contains(slot(el, 'inbox-card-open-chat')),
    ).toBe(true);
    expect(
      slot(slot(el, 'inbox-card-apart'), 'inbox-card-dismiss'),
    ).toBeTruthy();
  });

  it('the status line holds New popup after the age, and the row names the two ways into the thread, then Archive, with no ⋯ on a wide screen', async () => {
    const card = decisionCard(
      'r-labels',
      'Decide on the ship label.',
      'The badge is merged.',
    );
    const without = await draw(card, 'r-labels', {
      destinations: { openChat: vi.fn(), popOut: null, goToPage: vi.fn() },
    });
    expect(
      [
        ...slot(without, 'inbox-card-row').querySelectorAll<HTMLButtonElement>(
          'button',
        ),
      ].map((node) => node.textContent?.trim()),
    ).toEqual(['Open chat', 'Go to thread', 'Archive']);
    expect(
      without.querySelector('[data-slot="inbox-card-new-popup"]'),
    ).toBeNull();
    expect(without.querySelector('[data-slot="inbox-card-more"]')).toBeNull();

    const withPopOut = await draw(card, 'r-labels', {
      destinations: { openChat: vi.fn(), popOut: vi.fn(), goToPage: vi.fn() },
    });
    expect(
      [
        ...slot(
          withPopOut,
          'inbox-card-row',
        ).querySelectorAll<HTMLButtonElement>('button'),
      ].map((node) => node.dataset.slot),
    ).toEqual(['inbox-card-open-chat', 'inbox-card-go', 'inbox-card-archive']);
    expect(
      slot(withPopOut, 'inbox-card-status').contains(
        slot(withPopOut, 'inbox-card-new-popup'),
      ),
    ).toBe(true);
    expect(
      withPopOut.querySelector('[data-slot="inbox-card-more"]'),
    ).toBeNull();
  });

  it.each([
    {
      name: 'finished',
      card: finishedCard('r-order'),
      row: ['inbox-card-reply', 'inbox-card-open-chat', 'inbox-card-go'],
    },
    {
      name: 'needs-decision',
      card: decisionCard('r-order', 'Decide on the label.', 'Merged.'),
      row: ['inbox-card-open-chat', 'inbox-card-go', 'inbox-card-archive'],
    },
    {
      name: 'solo failed',
      card: failedCard('r-order'),
      row: ['inbox-card-reply', 'inbox-card-open-chat', 'inbox-card-go'],
    },
    {
      name: 'team failed',
      card: failedCard('r-order', 'team-1'),
      row: ['inbox-card-open-chat', 'inbox-card-go', 'inbox-card-archive'],
    },
  ])(
    'a $name card on a wide screen orders its row Reply, Open chat, Go to thread and the rest, with no ⋯',
    async ({ card, row }) => {
      const el = await draw(card, 'r-order', {
        onRetry: () => Promise.resolve(),
      });
      expect(
        [
          ...slot(el, 'inbox-card-row').querySelectorAll<HTMLButtonElement>(
            'button',
          ),
        ].map((node) => node.dataset.slot),
      ).toEqual(row);
      expect(el.querySelector('[data-slot="inbox-card-more"]')).toBeNull();
    },
  );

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

  it('New popup on the status line pops the thread out', async () => {
    const popOut = vi.fn();
    const el = await draw(
      decisionCard(
        'r-pop',
        'Decide on the ship label.',
        'The badge is merged.',
      ),
      'r-pop',
      { destinations: { openChat: vi.fn(), popOut, goToPage: vi.fn() } },
    );
    act(() => {
      slot(el, 'inbox-card-new-popup').click();
    });
    expect(popOut).toHaveBeenCalledExactlyOnceWith('r-pop');
  });

  it('on a phone, a finished card leads with Reply, keeps Open chat and Go to thread on the row, and puts Dismiss and Archive behind ⋯', async () => {
    stubPhoneViewport();
    const dismiss = vi.fn();
    const el = await draw(finishedCard('p-1'), 'p-1', {
      dismiss,
      destinations: { openChat: null, popOut: null, goToPage: vi.fn() },
    });
    expect(slot(el, 'inbox-card-primary').textContent).toContain('Reply');
    expect(
      [
        ...slot(el, 'inbox-card-row').querySelectorAll<HTMLButtonElement>(
          'button',
        ),
      ].map((node) => node.dataset.slot),
    ).toEqual(['inbox-card-open-chat', 'inbox-card-go', 'inbox-card-more']);
    expect(el.querySelector('[data-slot="inbox-card-apart"]')).toBeNull();
    expect(el.querySelector('[data-slot="inbox-card-new-popup"]')).toBeNull();
    expect(await rowMenuLabels(slot(el, 'inbox-card-more'))).toEqual([
      'Dismiss',
      'Archive',
    ]);

    await pressRowMenuItem(slot(el, 'inbox-card-more'), 'Dismiss');
    expect(dismiss).toHaveBeenCalledExactlyOnceWith('p-1', null);
  });

  it('draws no action slot when no New popup window can open', async () => {
    const el = await draw(finishedCard('p-2'), 'p-2', {
      destinations: { openChat: vi.fn(), popOut: null, goToPage: vi.fn() },
    });
    expect(el.querySelector('[data-slot="inbox-card-status"]')).not.toBeNull();
    expect(el.querySelector('[data-slot="inbox-card-action"]')).toBeNull();
  });

  it('a solo failed card leads with Retry and keeps Archive apart; a team run has no Retry, leads with Reply and has no apart action', async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    const solo = await draw(failedCard('f-1'), 'f-1', { onRetry });
    const primary = slot(solo, 'inbox-card-primary');
    expect(primary.querySelectorAll('button')).toHaveLength(1);
    expect(slot(primary, 'inbox-card-retry').textContent).toContain('Retry');
    expect(
      slot(slot(solo, 'inbox-card-apart'), 'inbox-card-archive').textContent,
    ).toContain('Archive');

    const team = await draw(failedCard('f-2', 'team-1'), 'f-2', { onRetry });
    expect(team.querySelector('[data-slot="inbox-card-retry"]')).toBeNull();
    expect(
      slot(slot(team, 'inbox-card-primary'), 'inbox-card-reply').textContent,
    ).toContain('Reply');
    expect(
      team.querySelectorAll('[data-slot="inbox-card-apart"] button'),
    ).toHaveLength(0);
  });

  it("a failed card's What happened says why the thread failed, never the user's own message, and is left out when no error says", async () => {
    const said = await draw(
      failedCard('f-why', null, {
        activity: 'Sync the price table from the vendor feed.',
        failure: 'Run interrupted — the CLI exited with code 1.',
      }),
      'f-why',
    );
    const happened = slot(said, 'inbox-card-what-happened');
    expect(happened.textContent).toContain(
      'Run interrupted — the CLI exited with code 1.',
    );
    expect(said.textContent).not.toContain('Sync the price table');

    const silent = await draw(
      failedCard('f-silent', null, {
        activity: 'Sync the price table from the vendor feed.',
      }),
      'f-silent',
    );
    expect(
      silent.querySelector('[data-slot="inbox-card-what-happened"]'),
    ).toBeNull();
    expect(silent.textContent).not.toContain('Sync the price table');
  });

  it('a finished card keeps its own actions whatever the live status says; the board takes it out while the thread works', async () => {
    const el = await draw(
      finishedCard('r-working', { outcome: { summary: 'The badge shipped.' } }),
      'r-working',
      { identity: WORKING_THREAD },
    );

    expect(
      slot(slot(el, 'inbox-card-primary'), 'inbox-card-archive').textContent,
    ).toContain('Archive');
    expect(slot(el, 'inbox-card-reply').textContent).toContain('Reply');
    expect(slot(el, 'inbox-card-dismiss').textContent).toContain('Dismiss');
  });

  it('a question card still draws its own answer UI, under a Question status line', async () => {
    const el = await draw(
      {
        key: 'request:q:q-1',
        at: null,
        kind: 'question',
        request: questionRequest('q', 'q-1', {
          title: 'Fix the login redirect',
        }),
      },
      'q',
    );

    expect(el.querySelector('[data-slot="question-card"]')).not.toBeNull();
    expect(slot(el, 'inbox-card-status').textContent).toContain('Question');
  });

  it('a question card shows its age once, in the status line, and none beside Decline', async () => {
    const el = await draw(
      {
        key: 'request:q:q-2',
        at: null,
        kind: 'question',
        request: questionRequest('q', 'q-2', {
          title: 'Fix the login redirect',
        }),
      },
      'q',
    );

    expect(el.querySelectorAll('[data-slot="inbox-card-age"]')).toHaveLength(1);
    expect(el.querySelector('[data-slot="transcript-card-age"]')).toBeNull();
    expect(el.querySelectorAll('time')).toHaveLength(1);
  });
});
