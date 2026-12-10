// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
import { rowMenuLabels } from '../__tests__/row-menu';
import {
  ThreadArchiveContext,
  type ThreadArchiveOf,
  ThreadUnarchiveContext,
} from '../components/thread-archive';
import type { ThreadIdentity } from '../components/thread-head';
import {
  type ThreadArchived,
  ThreadArchivedContext,
  type ThreadDoneDismissals,
  ThreadDoneDismissalsContext,
  ThreadDoneNewestContext,
  ThreadFinishKeysContext,
  ThreadReportsContext,
} from './thread-done-context';
import { ThreadEventCard, ThreadEventRow } from './thread-event-card';
import type { ThreadMessageRow } from './thread-message-payload';
import {
  type ThreadDestinations,
  ThreadDestinationsContext,
  ThreadIdentityContext,
  ThreadOpenContext,
} from './thread-title';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const PELICAN: ThreadIdentity = {
  title: 'Pelican — fix the login redirect',
  face: { kind: 'agent', icon: 'terminal', name: 'claude' },
  pullRequest: {
    number: 88,
    state: 'open',
    url: 'https://github.com/acme/app/pull/88',
  },
  status: { attention: 'working', text: 'Working' },
  agentLabel: 'claude',
  isTeam: false,
  boardCard: { identifier: 'WEB-7', title: 'Login redirect', status: 'todo' },
  project: 'Web',
  projectColor: 'teal',
};

const IDENTITIES = new Map([['r-pelican', PELICAN]]);

const DONE_IDENTITIES = new Map([
  ['r-pelican', { ...PELICAN, status: { attention: 'done', text: 'Done' } }],
] as const);

function CommandCenterThreads({
  open = vi.fn(),
  destinations = { openChat: vi.fn(), popOut: vi.fn(), goToPage: vi.fn() },
  children,
}: {
  open?: (runId: string) => void;
  destinations?: ThreadDestinations;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ThreadOpenContext.Provider value={open}>
      <ThreadDestinationsContext.Provider value={destinations}>
        {children}
      </ThreadDestinationsContext.Provider>
    </ThreadOpenContext.Provider>
  );
}

function card(el: HTMLElement): HTMLElement {
  const found = el.querySelector<HTMLElement>(
    '[data-slot="thread-event-card"]',
  );
  if (found === null) {
    throw new Error('no thread event card');
  }
  return found;
}

describe('ThreadEventCard', () => {
  it('heads a known thread as its node on the graph does: face, title, pull request, status, agent, board card and project dot', () => {
    const el = render(
      <ThreadIdentityContext.Provider value={IDENTITIES}>
        <ThreadEventCard
          kind="received"
          runId="r-pelican"
          title="Pelican"
          text="hi"
        />
      </ThreadIdentityContext.Provider>,
    );
    const article = card(el);
    expect(article.className).not.toContain('border-l-');
    expect(article.dataset.color).toBe('teal');
    expect(
      el.querySelector('[data-slot="thread-event-title"]')?.textContent,
    ).toBe('Pelican — fix the login redirect');
    expect(
      el.querySelector<HTMLElement>('[data-slot="thread-event-face"]')?.dataset
        .face,
    ).toBe('agent');
    expect(
      el.querySelector('[data-slot="thread-event-status"]')?.textContent,
    ).toBe('Working');
    expect(
      el.querySelector('[data-slot="thread-event-pull-request"]')?.textContent,
    ).toContain(`#${88}`);
    expect(
      el.querySelector('[data-slot="thread-event-board-card"]')?.textContent,
    ).toBe('WEB-7');
    expect(
      el.querySelector('[data-slot="thread-event-agent"]')?.textContent,
    ).toBe('claude');
    expect(
      el.querySelector('[data-slot="thread-event-project"]')?.textContent,
    ).toBe('Web');
    expect(
      el.querySelector<HTMLElement>('[data-slot="thread-event-project-dot"]')
        ?.dataset.color,
    ).toBe('teal');
  });

  it("opens a finished thread's pull request from its label, at the pull request's own address", () => {
    const el = render(
      <ThreadIdentityContext.Provider value={DONE_IDENTITIES}>
        <ThreadEventCard kind="done" runId="r-pelican" title="Pelican" />
      </ThreadIdentityContext.Provider>,
    );

    const link = el.querySelector<HTMLAnchorElement>(
      '[data-slot="thread-event-pull-request-link"]',
    );
    expect(link?.getAttribute('href')).toBe(
      'https://github.com/acme/app/pull/88',
    );
    expect(
      link?.querySelector('[data-slot="thread-event-pull-request"]')
        ?.textContent,
    ).toContain(`#${88}`);
  });

  it('draws a pull request whose address is unknown as a plain label, and none for a thread without one', () => {
    const unknown = render(
      <ThreadEventCard
        kind="done"
        runId="r-otter"
        title="Otter"
        pullRequest={146}
      />,
    );
    expect(
      unknown.querySelector('[data-slot="thread-event-pull-request"]')
        ?.textContent,
    ).toContain(`#${146}`);
    expect(
      unknown.querySelector('[data-slot="thread-event-pull-request-link"]'),
    ).toBeNull();

    const none = render(
      <ThreadEventCard kind="done" runId="r-otter" title="Otter" />,
    );
    expect(
      none.querySelector('[data-slot="thread-event-pull-request"]'),
    ).toBeNull();
  });

  it('spans the transcript column rather than stopping short of it', () => {
    const article = card(
      render(
        <ThreadEventCard kind="received" runId="r-x" title="X" text="hi" />,
      ),
    );
    expect(article.classList).toContain('w-full');
    expect(article.className).not.toMatch(/\bmax-w-|\bself-start\b/);
  });

  it('draws a thread the view does not know neutrally, under the title the row recorded', () => {
    const el = render(
      <ThreadEventCard kind="received" runId="r-otter" title="Otter" />,
    );
    const article = card(el);
    expect(article.dataset.color).toBeUndefined();
    expect(
      el.querySelector('[data-slot="thread-event-title"]')?.textContent,
    ).toBe('Otter');
    expect(
      el.querySelector<HTMLElement>('[data-slot="thread-event-face"]')?.dataset
        .face,
    ).toBe('unknown');
    expect(el.querySelector('[data-slot="thread-event-labels"]')).toBeNull();
    expect(el.querySelector('[data-slot="thread-event-agent"]')).toBeNull();
    expect(el.querySelector('[data-slot="thread-event-project"]')).toBeNull();
  });

  it('opens the thread from its title where the view can', () => {
    const opened: string[] = [];
    const el = render(
      <ThreadOpenContext.Provider value={(runId) => opened.push(runId)}>
        <ThreadEventCard kind="sent" runId="r-otter" title="Otter" />
      </ThreadOpenContext.Provider>,
    );
    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="thread-event-title"]',
      )?.click();
    });
    expect(opened).toEqual(['r-otter']);
  });

  describe('the presses into the thread of a finished card', () => {
    const press = (el: HTMLElement, name: string): void => {
      act(() => {
        el.querySelector<HTMLButtonElement>(`[data-slot="${name}"]`)?.click();
      });
    };

    it('with destinations, Open chat opens in the chat window, New popup pops out from the top of the card and Go to thread goes to its page', async () => {
      const open = vi.fn();
      const destinations = {
        openChat: vi.fn(),
        popOut: vi.fn(),
        goToPage: vi.fn(),
      };
      const el = render(
        <CommandCenterThreads open={open} destinations={destinations}>
          <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
        </CommandCenterThreads>,
      );
      const labels = ['open-chat', 'go'].map(
        (name) =>
          el.querySelector(`[data-slot="thread-event-${name}"]`)?.textContent,
      );
      expect(labels).toEqual(['Open chat', 'Go to thread']);

      press(el, 'thread-event-open-chat');
      expect(destinations.openChat).toHaveBeenCalledExactlyOnceWith('r-otter');
      expect(open).not.toHaveBeenCalled();

      press(el, 'thread-event-new-popup');
      expect(destinations.popOut).toHaveBeenCalledExactlyOnceWith('r-otter');
      expect(destinations.goToPage).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();

      press(el, 'thread-event-go');
      expect(destinations.goToPage).toHaveBeenCalledExactlyOnceWith('r-otter');
      expect(open).not.toHaveBeenCalled();
    });

    it('on a phone, where Open chat has no window, opens the thread in place through the view', () => {
      const open = vi.fn();
      const el = render(
        <CommandCenterThreads
          open={open}
          destinations={{ openChat: null, popOut: null, goToPage: vi.fn() }}>
          <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
        </CommandCenterThreads>,
      );

      press(el, 'thread-event-open-chat');
      expect(open).toHaveBeenCalledExactlyOnceWith('r-otter');
    });

    it('draws no New popup where the view cannot pop a thread out', () => {
      const el = render(
        <CommandCenterThreads
          destinations={{ openChat: vi.fn(), popOut: null, goToPage: vi.fn() }}>
          <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
        </CommandCenterThreads>,
      );
      expect(
        el.querySelector('[data-slot="thread-event-new-popup"]'),
      ).toBeNull();
      expect(el.querySelector('[data-slot="thread-event-more"]')).toBeNull();
      expect(
        el.querySelector('[data-slot="thread-event-open-chat"]'),
      ).not.toBeNull();
      expect(el.querySelector('[data-slot="thread-event-go"]')).not.toBeNull();
    });

    it('without destinations, offers only Go to thread, which calls the open of the view', () => {
      const opened: string[] = [];
      const el = render(
        <ThreadOpenContext.Provider value={(runId) => opened.push(runId)}>
          <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
        </ThreadOpenContext.Provider>,
      );
      expect(
        el.querySelector('[data-slot="thread-event-open-chat"]'),
      ).toBeNull();
      expect(el.querySelector('[data-slot="thread-event-more"]')).toBeNull();
      expect(
        el.querySelector('[data-slot="thread-event-go"]')?.textContent,
      ).toBe('Go to thread');

      press(el, 'thread-event-go');
      expect(opened).toEqual(['r-otter']);
    });

    it('offers them on a finished thread only', () => {
      const el = render(
        <CommandCenterThreads>
          <ThreadEventCard kind="sent" runId="r-otter" title="Otter" />
        </CommandCenterThreads>,
      );
      for (const name of ['open-chat', 'popup', 'go']) {
        expect(
          el.querySelector(`[data-slot="thread-event-${name}"]`),
        ).toBeNull();
      }
    });

    it('draws none where the view cannot open a thread', () => {
      const el = render(
        <ThreadEventCard kind="done" runId="r-otter" title="Otter" />,
      );
      for (const name of ['open-chat', 'popup', 'go']) {
        expect(
          el.querySelector(`[data-slot="thread-event-${name}"]`),
        ).toBeNull();
      }
    });
  });

  it('labels each kind by what happened', () => {
    const labels = (['sent', 'received', 'woken', 'done'] as const).map(
      (kind) => {
        const el = render(
          <ThreadEventCard kind={kind} runId="r-otter" title="Otter" />,
        );
        return el.querySelector('[data-slot="thread-event-label"]')
          ?.textContent;
      },
    );
    expect(labels).toEqual([
      'Message to',
      'Message from',
      'Woken by a message from',
      'Done',
    ]);
  });

  it('quotes the message a received one answers, labelled, with the whole excerpt as its title', () => {
    const el = render(
      <ThreadEventCard
        kind="received"
        runId="r-otter"
        title="Otter"
        inReplyTo="Can you take the **backfill**?"
        text="Yes, on it."
      />,
    );
    const quote = el.querySelector<HTMLElement>(
      '[data-slot="thread-event-reply-to"]',
    );
    expect(quote?.textContent).toContain('In reply to your message');
    expect(quote?.title).toBe('Can you take the backfill?');
    expect(
      el.querySelector('[data-slot="thread-event-text"]')?.textContent,
    ).toContain('Yes, on it.');
  });
});

describe('ThreadEventRow', () => {
  it('draws each received message as one quiet line of its own', () => {
    const el = render(
      <ThreadEventRow
        row={{
          kind: 'received',
          messages: [
            {
              id: 'm1',
              fromRunId: 'r-pelican',
              fromTitle: 'Pelican',
              fromMember: null,
              text: 'hi there',
              inReplyTo: null,
            },
            {
              id: 'm2',
              fromRunId: 'r-otter',
              fromTitle: 'Otter',
              fromMember: 'Backend Engineer',
              text: 'the migration is in',
              inReplyTo: { text: 'status?', at: '2026-11-06T10:00:00.000Z' },
            },
          ],
        }}
      />,
    );
    expect(el.querySelector('[data-slot="thread-event-card"]')).toBeNull();
    const lines = el.querySelectorAll<HTMLElement>(
      '[data-slot="thread-event-line"]',
    );
    expect([...lines].map((line) => line.dataset.run)).toEqual([
      'r-pelican',
      'r-otter',
    ]);
    expect(lines[0]?.textContent).toBe('From “Pelican” — hi there');
    expect(lines[1]?.textContent).toBe(
      'From “Otter” · Backend Engineer — the migration is in',
    );
    expect(lines[1]?.getAttribute('title')).toContain(
      'In reply to your message: status?',
    );
    expect(lines[0]?.getAttribute('title')).toBe('hi there');
  });

  it('shows a sent message with its text and what became of it', () => {
    const el = render(
      <ThreadEventRow
        row={{
          kind: 'sent',
          sent: {
            toRunId: 'r-otter',
            title: 'Otter',
            outcome: 'waiting',
            reason: 'running_turn',
            text: 'Please rebase on main.',
          },
        }}
      />,
    );
    expect(card(el).dataset.kind).toBe('sent');
    expect(
      el.querySelector('[data-slot="thread-event-text"]')?.textContent,
    ).toContain('Please rebase on main.');
    expect(
      el.querySelector('[data-slot="thread-event-outcome"]')?.textContent,
    ).toBe('Waits for the turn running there to end');
  });

  it('draws a sent row written before the text was kept as the header and outcome alone', () => {
    const el = render(
      <ThreadEventRow
        row={{
          kind: 'sent',
          sent: {
            toRunId: 'r-otter',
            title: 'Otter',
            outcome: 'woken',
            reason: null,
            text: null,
          },
        }}
      />,
    );
    expect(el.querySelector('[data-slot="thread-event-text"]')).toBeNull();
    expect(
      el.querySelector('[data-slot="thread-event-outcome"]')?.textContent,
    ).toBe('Started a turn there');
  });

  it('draws the message as markdown, not as its raw source', () => {
    const el = render(
      <ThreadEventCard
        kind="received"
        runId="r-otter"
        title="Otter"
        text={'Batch is **staged**; run `verify` next.'}
      />,
    );
    const body = el.querySelector('[data-slot="thread-event-text"]')!;
    expect(body.querySelector('strong')?.textContent).toBe('staged');
    expect(body.querySelector('code')?.textContent).toBe('verify');
    expect(body.textContent).not.toContain('**');
  });

  it('folds a long message behind Show more, and Show more unfolds it', () => {
    const long = Array.from({ length: 30 }, (_, i) => `- step ${i + 1}`).join(
      '\n',
    );
    const el = render(
      <ThreadEventCard
        kind="received"
        runId="r-otter"
        title="Otter"
        text={long}
      />,
    );
    const body = el.querySelector<HTMLElement>(
      '[data-slot="thread-event-text"]',
    )!;
    expect(body.dataset.clamped).toBe('true');
    const toggle = el.querySelector<HTMLButtonElement>(
      '[data-slot="thread-event-text-toggle"]',
    )!;
    expect(toggle.textContent).toContain('Show more');

    act(() => toggle.click());

    expect(body.dataset.clamped).toBeUndefined();
    expect(toggle.textContent).toContain('Show less');
    expect(body.textContent).toContain('step 30');
  });

  it('shows a short message with a picture whole, with no Show more', () => {
    const el = render(
      <ThreadEventCard
        kind="received"
        runId="r-otter"
        title="Otter"
        text={'Coverage:\n\n![Coverage by module](/tmp/coverage.png)'}
      />,
    );
    const body = el.querySelector<HTMLElement>(
      '[data-slot="thread-event-text"]',
    )!;
    expect(body.dataset.clamped).toBeUndefined();
    expect(
      el.querySelector('[data-slot="thread-event-text-toggle"]'),
    ).toBeNull();
    expect(body.querySelector('[data-slot^="markdown-image"]')).not.toBeNull();
    expect(body.textContent).not.toContain('![');
  });

  it('shows a finished thread with its handle, pull request and what it reported', () => {
    const el = render(
      <ThreadEventRow
        row={{
          kind: 'done',
          done: [
            {
              runId: 'r-otter',
              title: 'Otter',
              handle: 't22',
              summary: 'PRI-10 cancelled; PR #146 closed.',
              pullRequest: 146,
            },
            {
              runId: 'r-elves',
              title: 'Elves',
              handle: 't23',
              summary: null,
              pullRequest: null,
            },
          ],
        }}
      />,
    );
    expect(card(el).dataset.kind).toBe('done');
    expect(
      el.querySelector('[data-slot="thread-event-handle"]')?.textContent,
    ).toBe('t22');
    expect(
      el.querySelector('[data-slot="thread-event-pull-request"]')?.textContent,
    ).toBe(`#${146}`);
    expect(
      el.querySelector('[data-slot="thread-event-text"]')?.textContent,
    ).toContain('PRI-10 cancelled');
  });

  it('draws one card for each thread a batched done row names', () => {
    const el = render(
      <ThreadEventRow
        row={{
          kind: 'done',
          done: [
            {
              runId: 'r-otter',
              title: 'Otter',
              handle: 't22',
              summary: null,
              pullRequest: null,
            },
            {
              runId: 'r-elves',
              title: 'Elves',
              handle: 't23',
              summary: null,
              pullRequest: null,
            },
          ],
        }}
      />,
    );
    const cards = el.querySelectorAll<HTMLElement>(
      '[data-slot="thread-event-card"]',
    );
    expect([...cards].map((c) => c.dataset.run)).toEqual([
      'r-otter',
      'r-elves',
    ]);
  });
});

describe('ThreadEventCard in the manager chat', () => {
  it('keeps the node head and no footer row in the manager chat', () => {
    const el = render(
      <ThreadIdentityContext.Provider value={DONE_IDENTITIES}>
        <CommandCenterThreads>
          <ThreadEventCard kind="done" runId="r-pelican" title="Pelican" />
        </CommandCenterThreads>
      </ThreadIdentityContext.Provider>,
    );
    expect(el.querySelector('[data-slot="thread-event-head"]')).not.toBeNull();
    expect(el.querySelector('[data-slot="transcript-card-footer"]')).toBeNull();
    expect(
      el.querySelector('[data-slot="thread-event-open-chat"]'),
    ).not.toBeNull();
  });
});

describe('ThreadEventCard — the manager chat footer and links', () => {
  const ADDRESS =
    'https://docs.example.com/atlas/crawler/queue-design/revision-four/retry-budget-and-backoff-table';

  function drawDone(
    text: string | null,
    popOut: ((runId: string) => void) | null = vi.fn(),
  ): HTMLElement {
    const dismissals: ThreadDoneDismissals = {
      through: new Map(),
      finishes: new Map(),
      dismissedAt: new Map(),
      dismiss: vi.fn(),
    };
    const node = (
      <ThreadIdentityContext.Provider value={DONE_IDENTITIES}>
        <CommandCenterThreads
          destinations={{ openChat: vi.fn(), popOut, goToPage: vi.fn() }}>
          <ThreadDoneDismissalsContext.Provider value={dismissals}>
            <ThreadArchiveContext.Provider value={() => vi.fn()}>
              <ThreadEventCard
                kind="done"
                runId="r-pelican"
                title="Pelican"
                seq={5}
                text={text}
              />
            </ThreadArchiveContext.Provider>
          </ThreadDoneDismissalsContext.Provider>
        </CommandCenterThreads>
      </ThreadIdentityContext.Provider>
    );
    return render(node);
  }

  function actionSlots(el: HTMLElement): (string | undefined)[] {
    return [...el.querySelectorAll<HTMLButtonElement>('button')]
      .map((button) => button.dataset.slot)
      .filter(
        (slot) =>
          slot === 'thread-event-new-popup' ||
          slot === 'thread-event-archive' ||
          slot === 'thread-event-open-chat' ||
          slot === 'thread-event-more' ||
          slot === 'thread-event-go' ||
          slot === 'thread-event-dismiss',
      );
  }

  function addressLink(el: HTMLElement): HTMLAnchorElement {
    const link = [...el.querySelectorAll<HTMLAnchorElement>('a')].find(
      (anchor) => anchor.getAttribute('href') === ADDRESS,
    );
    if (link === undefined) {
      throw new Error('no link to the address');
    }
    return link;
  }

  it('puts New popup at the top of the Done card, and the two ways in, Dismiss and Archive in its foot, with no ⋯', () => {
    const el = drawDone(null);
    expect(actionSlots(el)).toEqual([
      'thread-event-new-popup',
      'thread-event-open-chat',
      'thread-event-go',
      'thread-event-dismiss',
      'thread-event-archive',
    ]);
    expect(el.querySelector('[data-slot="thread-event-more"]')).toBeNull();
  });

  it('draws no aside on the title line when there is no New popup window and no archive icon', () => {
    const el = drawDone(null, null);
    expect(el.querySelector('[data-slot="thread-event-aside"]')).toBeNull();
  });

  describe('on a phone', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('keeps the two ways in on the row and moves Dismiss and Archive into ⋯, with no New popup', async () => {
      stubPhoneViewport();
      const el = drawDone(null, null);
      expect(actionSlots(el)).toEqual([
        'thread-event-open-chat',
        'thread-event-go',
        'thread-event-more',
      ]);
      const labels = await rowMenuLabels(
        el.querySelector<HTMLElement>('[data-slot="thread-event-more"]')!,
      );
      expect(labels).toEqual(['Dismiss', 'Archive']);
    });
  });

  it('keeps the whole address as the link text in the manager chat', () => {
    const el = drawDone(`Design note: ${ADDRESS}`);
    expect(addressLink(el).textContent).toBe(ADDRESS);
  });
});

describe("ThreadEventCard — a finished thread drawn as the graph's card", () => {
  const CREW: ThreadIdentity = {
    ...PELICAN,
    face: {
      kind: 'team',
      total: 4,
      people: [
        { key: 'lead', name: 'Lead' },
        { key: 'senior', name: 'Senior Engineer' },
        { key: 'qa', name: 'QA' },
      ],
    },
    isTeam: true,
    agentLabel: 'Dev Team',
  };

  it("heads it with the node's full head: the title folds onto two lines instead of being cut beside the labels", () => {
    const el = render(
      <ThreadIdentityContext.Provider value={DONE_IDENTITIES}>
        <ThreadEventCard kind="done" runId="r-pelican" title="Pelican" />
      </ThreadIdentityContext.Provider>,
    );
    const head = el.querySelector<HTMLElement>(
      '[data-slot="thread-event-head"]',
    )!;
    expect(head.dataset.compact).toBeUndefined();
    const title = el.querySelector('[data-slot="thread-event-title"]')!;
    expect(title.className).toContain('line-clamp-2');
    expect(title.className).not.toContain('truncate');
    expect(
      title.parentElement?.contains(
        el.querySelector('[data-slot="thread-event-project"]'),
      ),
    ).toBe(false);
  });

  it('says Done once, in its event line, with no status chip in its head', () => {
    const finished: ThreadIdentity = {
      ...PELICAN,
      status: { attention: 'done', text: 'Done' },
    };
    const el = render(
      <ThreadIdentityContext.Provider
        value={new Map([['r-pelican', finished]])}>
        <ThreadEventCard kind="done" runId="r-pelican" title="Pelican" />
      </ThreadIdentityContext.Provider>,
    );

    expect(el.querySelector('[data-slot="thread-event-status"]')).toBeNull();
    expect(el.textContent?.match(/Done/g)).toHaveLength(1);
    expect(
      el.querySelector('[data-slot="thread-event-project"]'),
    ).not.toBeNull();
  });

  it('keeps the one-line head on every other event', () => {
    const el = render(
      <ThreadIdentityContext.Provider value={IDENTITIES}>
        <ThreadEventCard kind="received" runId="r-pelican" title="Pelican" />
      </ThreadIdentityContext.Provider>,
    );
    expect(
      el.querySelector<HTMLElement>('[data-slot="thread-event-head"]')?.dataset
        .compact,
    ).toBe('true');
  });

  it("shows a team thread's members' faces, as its node does", () => {
    const el = render(
      <ThreadIdentityContext.Provider value={new Map([['r-crew', CREW]])}>
        <ThreadEventCard kind="done" runId="r-crew" title="Crew" />
      </ThreadIdentityContext.Provider>,
    );
    const face = el.querySelector<HTMLElement>(
      '[data-slot="thread-event-face"]',
    )!;
    expect(face.dataset.face).toBe('team');
    expect(face.dataset.size).toBe('md');
    expect(face.getAttribute('aria-label')).toBe('4 members');
  });

  it('puts the time it finished and its actions in a foot, Archive worded with its icon', () => {
    const el = render(
      <ThreadDoneDismissalsContext.Provider
        value={{
          through: new Map(),
          finishes: new Map(),
          dismissedAt: new Map(),
          dismiss: vi.fn(),
        }}>
        <ThreadArchiveContext.Provider value={() => vi.fn()}>
          <CommandCenterThreads>
            <ThreadIdentityContext.Provider value={DONE_IDENTITIES}>
              <ThreadEventCard
                kind="done"
                runId="r-pelican"
                title="Pelican"
                text="Merged."
                at="2026-11-26T09:00:00Z"
                seq={9}
              />
            </ThreadIdentityContext.Provider>
          </CommandCenterThreads>
        </ThreadArchiveContext.Provider>
      </ThreadDoneDismissalsContext.Provider>,
    );
    const foot = el.querySelector<HTMLElement>(
      '[data-slot="thread-event-foot"]',
    )!;
    expect(
      foot
        .querySelector('[data-slot="thread-event-time"]')
        ?.getAttribute('title'),
    ).toContain('2026');
    const archive = foot.querySelector<HTMLElement>(
      '[data-slot="thread-event-archive"]',
    )!;
    expect(archive.textContent).toBe('Archive');
    expect(archive.querySelector('svg')).not.toBeNull();
    expect(
      foot.querySelector('[data-slot="thread-event-open-chat"]'),
    ).not.toBeNull();
    expect(
      foot.querySelector('[data-slot="thread-event-dismiss"]'),
    ).not.toBeNull();
    expect(el.querySelector('[data-slot="thread-event-actions"]')).toBeNull();
    expect(card(el).lastElementChild).toBe(foot);
  });
});

describe('ThreadEventCard — archive', () => {
  const ARCHIVE_CONTROLS =
    '[data-slot="thread-head-archive"], [data-slot="thread-event-archive"], [data-slot="thread-event-unarchive"]';

  it.each(['sent', 'received', 'woken'] as const)(
    'heads a %s event with the archive icon of its thread as its one archive control',
    (kind) => {
      const el = render(
        <ThreadArchiveContext.Provider value={() => vi.fn()}>
          <ThreadEventCard kind={kind} runId="r-otter" title="Otter" />
        </ThreadArchiveContext.Provider>,
      );

      expect(
        [...el.querySelectorAll<HTMLElement>(ARCHIVE_CONTROLS)].map(
          (control) => control.dataset.slot,
        ),
      ).toEqual(['thread-head-archive']);
    },
  );

  it('offers a finished thread one Archive control, the worded button, and no head icon beside it', () => {
    const el = render(
      <ThreadArchiveContext.Provider value={() => vi.fn()}>
        <ThreadIdentityContext.Provider value={DONE_IDENTITIES}>
          <ThreadEventCard kind="done" runId="r-pelican" title="Pelican" />
        </ThreadIdentityContext.Provider>
      </ThreadArchiveContext.Provider>,
    );

    expect(
      [...el.querySelectorAll<HTMLElement>(ARCHIVE_CONTROLS)].map(
        (control) => control.dataset.slot,
      ),
    ).toEqual(['thread-event-archive']);
  });

  it('draws the Archive button on a finished thread only, and archives its thread from it', () => {
    const archive = vi.fn();
    const archiveOf = vi.fn<ThreadArchiveOf>(() => archive);
    const done = render(
      <ThreadArchiveContext.Provider value={archiveOf}>
        <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
      </ThreadArchiveContext.Provider>,
    );

    act(() => {
      done
        .querySelector<HTMLButtonElement>('[data-slot="thread-event-archive"]')!
        .click();
    });

    expect(archiveOf).toHaveBeenCalledWith('r-otter');
    expect(archive).toHaveBeenCalledTimes(1);

    const sent = render(
      <ThreadArchiveContext.Provider value={archiveOf}>
        <ThreadEventCard kind="sent" runId="r-otter" title="Otter" />
      </ThreadArchiveContext.Provider>,
    );
    expect(sent.querySelector('[data-slot="thread-event-archive"]')).toBeNull();
  });

  it('archives its thread from the head icon of any event', () => {
    const archive = vi.fn();
    const el = render(
      <ThreadArchiveContext.Provider value={() => archive}>
        <ThreadEventCard kind="received" runId="r-otter" title="Otter" />
      </ThreadArchiveContext.Provider>,
    );

    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="thread-head-archive"]',
      )!.click();
    });

    expect(archive).toHaveBeenCalledTimes(1);
  });

  it('draws no archive without a provider standing, even on a finished thread', () => {
    const el = render(
      <ThreadEventCard kind="done" runId="r-otter" title="Otter" />,
    );

    expect(el.querySelector('[data-slot="thread-head-archive"]')).toBeNull();
    expect(el.querySelector('[data-slot="thread-event-archive"]')).toBeNull();
  });

  it('draws no archive for a thread the provider answers null for', () => {
    const el = render(
      <ThreadArchiveContext.Provider value={() => null}>
        <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
      </ThreadArchiveContext.Provider>,
    );

    expect(el.querySelector('[data-slot="thread-head-archive"]')).toBeNull();
    expect(el.querySelector('[data-slot="thread-event-archive"]')).toBeNull();
  });

  describe('a finished thread', () => {
    const DONE_ROW = (
      runId: string,
      summary: string | null,
    ): ThreadMessageRow => ({
      kind: 'done',
      done: [
        { runId, title: 'Otter', handle: 't22', summary, pullRequest: null },
      ],
    });

    function press(el: HTMLElement, slot: string): void {
      act(() => {
        el.querySelector<HTMLButtonElement>(`[data-slot="${slot}"]`)!.click();
      });
    }

    it('draws the full card only in the newest row of its thread, an older row folded to one line', () => {
      const newest = new Map([['r-otter', 9]]);
      const old = render(
        <ThreadDoneNewestContext.Provider value={newest}>
          <ThreadEventRow row={DONE_ROW('r-otter', 'old')} seq={3} />
        </ThreadDoneNewestContext.Provider>,
      );
      expect(old.querySelector('[data-slot="thread-event-card"]')).toBeNull();
      expect(
        old.querySelector('[data-slot="thread-event-earlier-line"]')
          ?.textContent,
      ).toContain('Finished earlier');

      const latest = render(
        <ThreadDoneNewestContext.Provider value={newest}>
          <ThreadEventRow row={DONE_ROW('r-otter', 'new')} seq={9} />
        </ThreadDoneNewestContext.Provider>,
      );
      expect(card(latest).dataset.run).toBe('r-otter');
    });

    it("keeps an earlier finish's label and time whole, the thread's title giving way", () => {
      const el = render(
        <ThreadDoneNewestContext.Provider value={new Map([['r-otter', 9]])}>
          <ThreadEventRow
            row={DONE_ROW('r-otter', 'old')}
            seq={3}
            at="2026-12-04T10:00:00Z"
          />
        </ThreadDoneNewestContext.Provider>,
      );
      const title = el.querySelector(
        '[data-slot="thread-event-earlier-title"]',
      );
      const label = el.querySelector(
        '[data-slot="thread-event-earlier-label"]',
      );
      const time = el.querySelector(
        '[data-slot="thread-event-earlier-line"] time',
      );
      expect(label?.textContent).toBe('Finished earlier');
      expect(label?.className).toContain('shrink-0');
      expect(label?.className).not.toContain('truncate');
      expect(time?.className).toContain('shrink-0');
      expect(time?.className).not.toContain('truncate');
      expect(title?.className).toContain('min-w-0');
      expect(title?.className).toContain('truncate');
    });

    it('opens an earlier finish onto what it reported then, never the live report', () => {
      const el = render(
        <ThreadReportsContext.Provider
          value={new Map([['r-otter', 'Live report from the thread']])}>
          <ThreadDoneNewestContext.Provider value={new Map([['r-otter', 9]])}>
            <ThreadEventRow
              row={DONE_ROW('r-otter', 'First cut ready')}
              seq={3}
            />
          </ThreadDoneNewestContext.Provider>
        </ThreadReportsContext.Provider>,
      );
      expect(
        el.querySelector('[data-slot="thread-event-earlier-text"]'),
      ).toBeNull();

      press(el, 'thread-event-earlier-line');

      const text = el.querySelector(
        '[data-slot="thread-event-earlier-text"]',
      )?.textContent;
      expect(text).toContain('First cut ready');
      expect(text).not.toContain('Live report');

      press(el, 'thread-event-earlier-line');
      expect(
        el.querySelector('[data-slot="thread-event-earlier-text"]'),
      ).toBeNull();
    });

    it('draws nothing for an earlier finish the user dismissed or of a thread archived since', () => {
      const dismissed = render(
        <ThreadDoneDismissalsContext.Provider
          value={{
            through: new Map([['r-otter', 3]]),
            finishes: new Map(),
            dismissedAt: new Map(),
            dismiss: vi.fn(),
          }}>
          <ThreadDoneNewestContext.Provider value={new Map([['r-otter', 9]])}>
            <ThreadEventRow row={DONE_ROW('r-otter', 'old')} seq={3} />
          </ThreadDoneNewestContext.Provider>
        </ThreadDoneDismissalsContext.Provider>,
      );
      expect(
        dismissed.querySelector('[data-slot="thread-event-earlier-line"]'),
      ).toBeNull();
      expect(
        dismissed.querySelector('[data-slot="thread-event-stack"]'),
      ).toBeNull();

      const archived = render(
        <ThreadArchivedContext.Provider
          value={
            new Map([
              [
                'r-otter',
                { archivedAt: '2026-12-04T12:00:00.000Z', title: 'Otter' },
              ],
            ])
          }>
          <ThreadDoneNewestContext.Provider value={new Map([['r-otter', 9]])}>
            <ThreadEventRow row={DONE_ROW('r-otter', 'old')} seq={3} />
          </ThreadDoneNewestContext.Provider>
        </ThreadArchivedContext.Provider>,
      );
      expect(
        archived.querySelector('[data-slot="thread-event-earlier-line"]'),
      ).toBeNull();
      expect(
        archived.querySelector('[data-slot="thread-event-stack"]'),
      ).toBeNull();
    });

    it('shows the live report in place of the frozen summary, and the frozen one without it', () => {
      const live = render(
        <ThreadReportsContext.Provider
          value={new Map([['r-otter', 'Live report from the thread']])}>
          <ThreadEventCard
            kind="done"
            runId="r-otter"
            title="Otter"
            text="Frozen summary"
          />
        </ThreadReportsContext.Provider>,
      );
      const text = live.querySelector(
        '[data-slot="thread-event-text"]',
      )?.textContent;
      expect(text).toContain('Live report from the thread');
      expect(text).not.toContain('Frozen summary');

      const frozen = render(
        <ThreadReportsContext.Provider value={new Map()}>
          <ThreadEventCard
            kind="done"
            runId="r-otter"
            title="Otter"
            text="Frozen summary"
          />
        </ThreadReportsContext.Provider>,
      );
      expect(
        frozen.querySelector('[data-slot="thread-event-text"]')?.textContent,
      ).toContain('Frozen summary');
    });

    function DoneCardOf({
      identity,
    }: {
      identity: ThreadIdentity;
    }): React.JSX.Element {
      const archiveOf: ThreadArchiveOf = () => vi.fn();
      return (
        <ThreadIdentityContext.Provider
          value={new Map([['r-pelican', identity]])}>
          <ThreadArchiveContext.Provider value={archiveOf}>
            <ThreadDoneDismissalsContext.Provider
              value={finishDismissals(new Map())}>
              <CommandCenterThreads>
                <ThreadEventCard
                  kind="done"
                  runId="r-pelican"
                  title="Pelican"
                  text="Dependencies are still installing."
                  seq={7}
                />
              </CommandCenterThreads>
            </ThreadDoneDismissalsContext.Provider>
          </ThreadArchiveContext.Provider>
        </ThreadIdentityContext.Provider>
      );
    }

    it('reads Working again, with its live status, Open chat and no Dismiss or Archive, while the thread is back at work', () => {
      const el = render(<DoneCardOf identity={PELICAN} />);
      expect(card(el).dataset.kind).toBe('resumed');
      expect(card(el).textContent).toContain('Working again');
      expect(card(el).textContent).not.toContain('Done');
      expect(
        el.querySelector('[data-slot="thread-event-status"]')?.textContent,
      ).toBe('Working');
      expect(
        el.querySelector('[data-slot="thread-event-open-chat"]'),
      ).not.toBeNull();
      expect(el.querySelector('[data-slot="thread-event-dismiss"]')).toBeNull();
      expect(el.querySelector('[data-slot="thread-event-archive"]')).toBeNull();
    });

    it('reads Needs you while the thread that went back to work asks the user or waits on an approval, and Failed once it failed', () => {
      const cases = [
        [
          { attention: 'question', text: 'Question for you' },
          'resumed-waiting',
          'Needs you',
        ],
        [
          { attention: 'blocked', text: 'Needs approval' },
          'resumed-waiting',
          'Needs you',
        ],
        [{ attention: 'blocked', text: 'Failed' }, 'resumed-failed', 'Failed'],
      ] as const;
      for (const [status, kind, label] of cases) {
        const el = render(<DoneCardOf identity={{ ...PELICAN, status }} />);
        expect(card(el).dataset.kind).toBe(kind);
        expect(card(el).textContent).toContain(label);
        expect(card(el).textContent).not.toContain('Done');
        expect(
          el.querySelector('[data-slot="thread-event-status"]')?.textContent,
        ).toBe(status.text);
        expect(
          el.querySelector('[data-slot="thread-event-open-chat"]'),
        ).not.toBeNull();
        expect(
          el.querySelector('[data-slot="thread-event-dismiss"]'),
        ).toBeNull();
        expect(
          el.querySelector('[data-slot="thread-event-archive"]'),
        ).toBeNull();
      }
    });

    it('stays Done, with Dismiss and Archive, while the board reads the thread done, idle or in review', () => {
      for (const status of [
        { attention: 'done', text: 'Done' },
        { attention: 'quiet', text: 'In review' },
        { attention: 'inactive', text: 'Idle' },
      ] as const) {
        const el = render(<DoneCardOf identity={{ ...PELICAN, status }} />);
        expect(card(el).dataset.kind).toBe('done');
        expect(
          el.querySelector('[data-slot="thread-event-status"]'),
        ).toBeNull();
        expect(
          el.querySelector('[data-slot="thread-event-dismiss"]'),
        ).not.toBeNull();
        expect(
          el.querySelector('[data-slot="thread-event-archive"]'),
        ).not.toBeNull();
      }
    });

    it('keeps a Done card whose thread the board does not know yet as it is', () => {
      const el = render(
        <ThreadFinishKeysContext.Provider value={new Map()}>
          <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
        </ThreadFinishKeysContext.Provider>,
      );
      expect(card(el).dataset.kind).toBe('done');
    });

    function Dismissable({
      initial = new Map(),
      seq,
      newest,
      onDismiss = () => undefined,
    }: {
      initial?: ReadonlyMap<string, number>;
      seq: number;
      newest: ReadonlyMap<string, number>;
      onDismiss?: (runId: string, seq: number | null) => void;
    }): React.ReactElement {
      const [through, setThrough] = useState(initial);
      const dismissals: ThreadDoneDismissals = {
        through,
        finishes: new Map(),
        dismissedAt: new Map(),
        dismiss: (runId, dismissedSeq) => {
          onDismiss(runId, dismissedSeq);
          if (dismissedSeq !== null) {
            setThrough(new Map(through).set(runId, dismissedSeq));
          }
        },
      };
      return (
        <ThreadDoneDismissalsContext.Provider value={dismissals}>
          <ThreadDoneNewestContext.Provider value={newest}>
            <ThreadEventRow row={DONE_ROW('r-otter', 'Finished')} seq={seq} />
          </ThreadDoneNewestContext.Provider>
        </ThreadDoneDismissalsContext.Provider>
      );
    }

    function finishDismissals(
      finishes: ReadonlyMap<string, string | null>,
      dismiss: ThreadDoneDismissals['dismiss'] = vi.fn(),
    ): ThreadDoneDismissals {
      return { through: new Map(), finishes, dismissedAt: new Map(), dismiss };
    }

    it("draws nothing for the newest row while the board names the finish dismissed from the gallery, and the card again for the thread's next finish", () => {
      const row = (finishKey: string): HTMLElement =>
        render(
          <ThreadDoneDismissalsContext.Provider
            value={finishDismissals(new Map([['r-otter', 'fk-1']]))}>
            <ThreadFinishKeysContext.Provider
              value={new Map([['r-otter', finishKey]])}>
              <ThreadDoneNewestContext.Provider
                value={new Map([['r-otter', 20]])}>
                <ThreadEventRow
                  row={DONE_ROW('r-otter', 'Finished')}
                  seq={20}
                />
              </ThreadDoneNewestContext.Provider>
            </ThreadFinishKeysContext.Provider>
          </ThreadDoneDismissalsContext.Provider>,
        );

      expect(
        row('fk-1').querySelector('[data-slot="thread-event-card"]'),
      ).toBeNull();
      expect(card(row('fk-2')).dataset.run).toBe('r-otter');
    });

    it('dismisses the finish itself from a card with no row, as the gallery draws it, once the board names the finish', () => {
      const dismiss = vi.fn();
      const withFinish = render(
        <ThreadDoneDismissalsContext.Provider
          value={finishDismissals(new Map(), dismiss)}>
          <ThreadFinishKeysContext.Provider
            value={new Map([['r-otter', 'fk-1']])}>
            <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
          </ThreadFinishKeysContext.Provider>
        </ThreadDoneDismissalsContext.Provider>,
      );
      press(withFinish, 'thread-event-dismiss');
      expect(dismiss).toHaveBeenCalledWith('r-otter', null);

      const unknown = render(
        <ThreadDoneDismissalsContext.Provider
          value={finishDismissals(new Map(), dismiss)}>
          <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
        </ThreadDoneDismissalsContext.Provider>,
      );
      expect(
        unknown.querySelector('[data-slot="thread-event-dismiss"]'),
      ).toBeNull();
    });

    it('removes the card on Dismiss, handing the daemon its thread and row, with no fold left behind', () => {
      const dismissed: [string, number | null][] = [];
      const el = render(
        <Dismissable
          seq={9}
          newest={new Map([['r-otter', 9]])}
          onDismiss={(runId, seq) => dismissed.push([runId, seq])}
        />,
      );
      expect(
        el
          .querySelector('[data-slot="thread-event-dismiss"]')
          ?.getAttribute('title'),
      ).toBe(
        "Remove this card on every device; the thread's next finish brings a new one",
      );

      press(el, 'thread-event-dismiss');

      expect(dismissed).toEqual([['r-otter', 9]]);
      expect(el.querySelector('[data-slot="thread-event-card"]')).toBeNull();
      expect(
        el.querySelector('[data-slot="thread-event-dismissed"]'),
      ).toBeNull();
    });

    it('draws nothing for a card the daemon says was dismissed, on any device', () => {
      const el = render(
        <Dismissable
          initial={new Map([['r-otter', 9]])}
          seq={9}
          newest={new Map([['r-otter', 9]])}
        />,
      );
      expect(el.querySelector('[data-slot="thread-event-card"]')).toBeNull();
    });

    it("draws the thread's next finish as a new card after its last one was dismissed", () => {
      const el = render(
        <Dismissable
          initial={new Map([['r-otter', 9]])}
          seq={14}
          newest={new Map([['r-otter', 14]])}
        />,
      );
      expect(card(el).dataset.run).toBe('r-otter');
      expect(
        el.querySelector('[data-slot="thread-event-dismiss"]'),
      ).not.toBeNull();
    });

    it('offers no Dismiss where no dismissal is kept, outside the manager chat', () => {
      const el = render(
        <ThreadEventRow row={DONE_ROW('r-otter', 'Finished')} seq={9} />,
      );
      expect(card(el).dataset.run).toBe('r-otter');
      expect(el.querySelector('[data-slot="thread-event-dismiss"]')).toBeNull();
    });

    it('offers Dismiss on a finished thread only', () => {
      const sent = render(
        <ThreadEventCard kind="sent" runId="r-otter" title="Otter" />,
      );
      expect(
        sent.querySelector('[data-slot="thread-event-dismiss"]'),
      ).toBeNull();
    });
  });
});

describe('ThreadEventCard — archived Done card', () => {
  const slot = (el: HTMLElement, name: string) =>
    el.querySelector<HTMLButtonElement>(`[data-slot="${name}"]`);

  function drawDone(
    archived: ThreadArchived | null,
    unarchive: () => void,
  ): React.ReactElement {
    return (
      <ThreadArchivedContext.Provider value={archived}>
        <ThreadArchiveContext.Provider value={() => vi.fn()}>
          <ThreadUnarchiveContext.Provider value={() => unarchive}>
            <CommandCenterThreads>
              <ThreadEventCard
                kind="done"
                runId="r-otter"
                title="Otter"
                text="Frozen summary"
              />
            </CommandCenterThreads>
          </ThreadUnarchiveContext.Provider>
        </ThreadArchiveContext.Provider>
      </ThreadArchivedContext.Provider>
    );
  }

  it('shows the Archived badge and Unarchive, no Archive and no summary, and unarchives through the provided action', () => {
    const unarchive = vi.fn();
    const el = render(
      drawDone(
        new Map([
          ['r-otter', { archivedAt: '2026-11-20T10:00:00Z', title: 'Otter' }],
        ]),
        unarchive,
      ),
    );

    expect(
      el.querySelector('[data-slot="thread-archived-badge"]')?.textContent,
    ).toBe('Archived');
    expect(
      [
        ...el.querySelectorAll<HTMLElement>(
          '[data-slot="thread-head-archive"], [data-slot="thread-event-archive"], [data-slot="thread-event-unarchive"]',
        ),
      ].map((control) => control.dataset.slot),
    ).toEqual(['thread-event-unarchive']);
    expect(slot(el, 'thread-event-open-chat')).not.toBeNull();
    expect(el.querySelector('[data-slot="thread-event-text"]')).toBeNull();
    expect(
      el.querySelector('[data-slot="thread-event-archived"]')?.className,
    ).toContain('opacity-70');

    act(() => slot(el, 'thread-event-unarchive')!.click());
    expect(unarchive).toHaveBeenCalledTimes(1);
  });

  it('draws no action row when it offers no way in: no thread to open and no Unarchive', () => {
    const el = render(
      <ThreadArchivedContext.Provider
        value={
          new Map([
            ['r-otter', { archivedAt: '2026-11-20T10:00:00Z', title: 'Otter' }],
          ])
        }>
        <ThreadEventCard
          kind="done"
          runId="r-otter"
          title="Otter"
          text="Frozen summary"
        />
      </ThreadArchivedContext.Provider>,
    );
    expect(
      el.querySelector('[data-slot="thread-event-archived"]'),
    ).not.toBeNull();
    expect(el.querySelector('[data-slot="thread-event-actions"]')).toBeNull();
  });

  it('names the thread by the title the daemon reads now, not the one its Done row recorded', () => {
    const el = render(
      <ThreadArchivedContext.Provider
        value={
          new Map([
            [
              'r-otter',
              {
                archivedAt: '2026-11-20T10:00:00Z',
                title: 'Restore the otter page',
              },
            ],
          ])
        }>
        <ThreadEventCard
          kind="done"
          runId="r-otter"
          title="QA-D5. This is a scripted test. Do not read or change files…"
        />
      </ThreadArchivedContext.Provider>,
    );

    const line = el.querySelector('[data-slot="thread-event-archived"]');
    expect(line?.textContent).toContain('Restore the otter page');
    expect(line?.textContent).not.toContain('This is a scripted test');
  });

  it('flips back to the whole card when the same card sees the map change to null', () => {
    let setMap: (next: ThreadArchived) => void = () => undefined;
    function Flip(): React.ReactElement {
      const [map, set] = useState<ThreadArchived>(
        new Map([
          ['r-otter', { archivedAt: '2026-11-20T10:00:00Z', title: 'Otter' }],
        ]),
      );
      setMap = set;
      return drawDone(map, vi.fn());
    }
    const el = render(<Flip />);
    expect(
      el.querySelector('[data-slot="thread-archived-badge"]'),
    ).not.toBeNull();

    act(() => setMap(new Map([['r-otter', null]])));
    expect(el.querySelector('[data-slot="thread-archived-badge"]')).toBeNull();
    expect(
      [
        ...el.querySelectorAll<HTMLElement>(
          '[data-slot="thread-head-archive"], [data-slot="thread-event-archive"], [data-slot="thread-event-unarchive"]',
        ),
      ].map((control) => control.dataset.slot),
    ).toEqual(['thread-event-archive']);
    expect(
      el.querySelector('[data-slot="thread-event-text"]')?.textContent,
    ).toContain('Frozen summary');
  });

  it('does not dim a thread the map has not read yet', () => {
    const el = render(drawDone(new Map(), vi.fn()));
    expect(el.querySelector('[data-slot="thread-event-archived"]')).toBeNull();
  });
});
