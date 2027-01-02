// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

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
import { ThreadReplyContext } from './thread-reply';
import { ThreadIdentityContext, ThreadOpenContext } from './thread-title';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const PELICAN: ThreadIdentity = {
  title: 'Pelican — fix the login redirect',
  workplace: null,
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

const DONE_IDENTITIES = new Map([
  ['r-pelican', { ...PELICAN, status: { attention: 'done', text: 'Done' } }],
] as const);

function OpensThreads({
  open = vi.fn(),
  children,
}: {
  open?: (runId: string) => void;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ThreadOpenContext.Provider value={open}>
      {children}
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

    it('offers Open chat, which calls the open of the view', () => {
      const opened: string[] = [];
      const el = render(
        <ThreadOpenContext.Provider value={(runId) => opened.push(runId)}>
          <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
        </ThreadOpenContext.Provider>,
      );
      expect(el.querySelector('[data-slot="thread-event-more"]')).toBeNull();
      expect(
        el.querySelector('[data-slot="thread-event-go"]')?.textContent,
      ).toBe('Open chat');

      press(el, 'thread-event-go');
      expect(opened).toEqual(['r-otter']);
    });

    it('offers them on a finished thread only', () => {
      const el = render(
        <OpensThreads>
          <ThreadEventCard kind="sent" runId="r-otter" title="Otter" />
        </OpensThreads>,
      );
      expect(el.querySelector('[data-slot="thread-event-go"]')).toBeNull();
    });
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

describe('ThreadEventCard — the manager chat footer and links', () => {
  function drawDone(text: string | null): HTMLElement {
    const dismissals: ThreadDoneDismissals = {
      through: new Map(),
      finishes: new Map(),
      dismissedAt: new Map(),
      dismiss: vi.fn(),
    };
    const node = (
      <ThreadIdentityContext.Provider value={DONE_IDENTITIES}>
        <OpensThreads>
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
        </OpensThreads>
      </ThreadIdentityContext.Provider>
    );
    return render(node);
  }

  function actionSlots(el: HTMLElement): (string | undefined)[] {
    return [...el.querySelectorAll<HTMLButtonElement>('button')]
      .map((button) => button.dataset.slot)
      .filter(
        (slot) =>
          slot === 'thread-event-archive' ||
          slot === 'thread-event-more' ||
          slot === 'thread-event-go' ||
          slot === 'thread-event-dismiss',
      );
  }

  describe('on a phone', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('keeps the way in on the row and moves Hide and Archive into ⋯', async () => {
      stubPhoneViewport();
      const el = drawDone(null);
      expect(actionSlots(el)).toEqual(['thread-event-go', 'thread-event-more']);
      const labels = await rowMenuLabels(
        el.querySelector<HTMLElement>('[data-slot="thread-event-more"]')!,
      );
      expect(labels).toEqual(['Hide', 'Archive']);
    });
  });
});

describe("ThreadEventCard — a finished thread drawn as the graph's card", () => {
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
          <OpensThreads>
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
          </OpensThreads>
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
    expect(foot.querySelector('[data-slot="thread-event-go"]')).not.toBeNull();
    expect(
      foot.querySelector('[data-slot="thread-event-dismiss"]'),
    ).not.toBeNull();
    expect(el.querySelector('[data-slot="thread-event-actions"]')).toBeNull();
    expect(card(el).lastElementChild).toBe(foot);
  });
});

describe('ThreadEventCard — archive', () => {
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
        old.querySelector('[data-slot="thread-event-settled"]')?.textContent,
      ).toContain('Finished earlier');

      const latest = render(
        <ThreadDoneNewestContext.Provider value={newest}>
          <ThreadEventRow row={DONE_ROW('r-otter', 'new')} seq={9} />
        </ThreadDoneNewestContext.Provider>,
      );
      expect(card(latest).dataset.run).toBe('r-otter');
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
        el.querySelector('[data-slot="thread-event-settled-text"]'),
      ).toBeNull();

      press(el, 'thread-event-settled-toggle');

      const text = el.querySelector(
        '[data-slot="thread-event-settled-text"]',
      )?.textContent;
      expect(text).toContain('First cut ready');
      expect(text).not.toContain('Live report');

      press(el, 'thread-event-settled-toggle');
      expect(
        el.querySelector('[data-slot="thread-event-settled-text"]'),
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
        dismissed.querySelector('[data-slot="thread-event-settled"]'),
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
        archived.querySelector('[data-slot="thread-event-settled"]'),
      ).toBeNull();
      expect(
        archived.querySelector('[data-slot="thread-event-stack"]'),
      ).toBeNull();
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
              <OpensThreads>
                <ThreadEventCard
                  kind="done"
                  runId="r-pelican"
                  title="Pelican"
                  text="Dependencies are still installing."
                  seq={7}
                />
              </OpensThreads>
            </ThreadDoneDismissalsContext.Provider>
          </ThreadArchiveContext.Provider>
        </ThreadIdentityContext.Provider>
      );
    }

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
          el.querySelector('[data-slot="thread-event-go"]'),
        ).not.toBeNull();
        expect(
          el.querySelector('[data-slot="thread-event-dismiss"]'),
        ).toBeNull();
        expect(
          el.querySelector('[data-slot="thread-event-archive"]'),
        ).toBeNull();
      }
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

    it('removes the card on Hide, handing the daemon its thread and row, with no fold left behind', () => {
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
        'Remove this card on every device and keep the chat; its next finish brings a new one',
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

    it('offers no Dismiss where no dismissal is kept, outside the manager chat', () => {
      const el = render(
        <ThreadEventRow row={DONE_ROW('r-otter', 'Finished')} seq={9} />,
      );
      expect(card(el).dataset.run).toBe('r-otter');
      expect(el.querySelector('[data-slot="thread-event-dismiss"]')).toBeNull();
    });
  });
});

describe('ThreadEventRow — a chat’s answer to a Reply', () => {
  const REPLIED: ThreadMessageRow = {
    kind: 'replied',
    replied: {
      runId: 'r-pelican',
      title: 'Pelican',
      handle: 't7',
      text: 'The redirect is fixed',
      inReplyTo: { text: 'How is it going?', at: '2026-11-06T10:00:00.000Z' },
    },
  };

  function drawReplied(identity: ThreadIdentity | null) {
    const open = vi.fn();
    const archive = vi.fn();
    const send = vi.fn(() => Promise.resolve());
    const el = render(
      <ThreadIdentityContext.Provider
        value={new Map(identity === null ? [] : [['r-pelican', identity]])}>
        <OpensThreads open={open}>
          <ThreadArchiveContext.Provider value={() => archive}>
            <ThreadReplyContext.Provider
              value={{ send, upload: () => Promise.resolve('/tmp/upload') }}>
              <ThreadEventRow row={REPLIED} seq={5} />
            </ThreadReplyContext.Provider>
          </ThreadArchiveContext.Provider>
        </OpensThreads>
      </ThreadIdentityContext.Provider>,
    );
    const slot = (name: string) =>
      el.querySelector<HTMLElement>(`[data-slot="${name}"]`);
    return {
      el,
      open,
      archive,
      slot,
      press: (name: string) => act(() => slot(name)!.click()),
    };
  }

  it('says what the chat answered, to which words of the user, and opens the chat', () => {
    const { el, open, slot, press } = drawReplied(PELICAN);
    expect(slot('receipt-verb')?.textContent).toBe('Answered you');
    expect(slot('receipt-name')?.textContent).toBe(PELICAN.title);
    expect(el.querySelector('[data-receipt="detail"]')?.textContent).toBe(
      'How is it going?',
    );
    expect(slot('thread-event-text')?.textContent).toContain(
      'The redirect is fixed',
    );
    press('thread-question-go');
    expect(open).toHaveBeenCalledExactlyOnceWith('r-pelican');
  });

  it('archives the chat with one press, and opens a reply under the answer', () => {
    const { el, archive, slot, press } = drawReplied(PELICAN);
    expect(el.querySelector('textarea')).toBeNull();
    press('thread-event-reply');
    expect(el.querySelector('textarea')).not.toBeNull();
    expect(slot('thread-event-text')).not.toBeNull();
    press('thread-event-archive');
    expect(archive).toHaveBeenCalledTimes(1);
  });

  it('keeps the chat’s status, its flag, its board card and its pull request in sight, and no agent or project', () => {
    const { slot } = drawReplied({
      ...PELICAN,
      status: { attention: 'working', text: 'Working', flag: 'beside' },
    });
    expect(slot('thread-event-status')?.textContent).toBe('Working');
    expect(slot('thread-event-flag')).not.toBeNull();
    expect(slot('thread-event-board-card')?.textContent).toBe('WEB-7');
    expect(slot('thread-event-pull-request-link')?.getAttribute('href')).toBe(
      'https://github.com/acme/app/pull/88',
    );
    expect(slot('thread-event-agent')).toBeNull();
    expect(slot('thread-event-project')).toBeNull();
  });

  it('draws no labels of a chat the view does not know', () => {
    const { slot } = drawReplied(null);
    expect(slot('receipt-name')?.textContent).toBe('Pelican');
    expect(slot('thread-event-labels')).toBeNull();
    expect(slot('thread-event-pull-request')).toBeNull();
  });
});

describe('ThreadEventCard — archived Done card', () => {
  const slot = (el: HTMLElement, name: string) =>
    el.querySelector<HTMLButtonElement>(`[data-slot="${name}"]`);

  function drawDone(
    archived: ThreadArchived | null,
    unarchive: () => void,
    report: string | null = 'Frozen summary',
  ): React.ReactElement {
    return (
      <ThreadArchivedContext.Provider value={archived}>
        <ThreadArchiveContext.Provider value={() => vi.fn()}>
          <ThreadUnarchiveContext.Provider value={() => unarchive}>
            <OpensThreads>
              <ThreadEventCard
                kind="done"
                runId="r-otter"
                title="Otter"
                text={report}
              />
            </OpensThreads>
          </ThreadUnarchiveContext.Provider>
        </ThreadArchiveContext.Provider>
      </ThreadArchivedContext.Provider>
    );
  }

  const archivedRun = (): ThreadArchived =>
    new Map([
      ['r-otter', { archivedAt: '2026-11-20T10:00:00Z', title: 'Otter' }],
    ]);

  it('says a chat is archived, offers Unarchive and no Archive, and opens onto what the chat reported', () => {
    const unarchive = vi.fn();
    const el = render(drawDone(archivedRun(), unarchive));

    expect(slot(el, 'receipt-verb')?.textContent).toBe('Archived');
    expect(
      [
        ...el.querySelectorAll<HTMLElement>(
          '[data-slot="thread-head-archive"], [data-slot="thread-event-archive"], [data-slot="thread-event-unarchive"]',
        ),
      ].map((control) => control.dataset.slot),
    ).toEqual(['thread-event-unarchive']);
    expect(slot(el, 'thread-question-go')).not.toBeNull();

    act(() => slot(el, 'thread-event-unarchive')!.click());
    expect(unarchive).toHaveBeenCalledTimes(1);

    act(() => slot(el, 'thread-event-settled-toggle')!.click());
    expect(slot(el, 'thread-event-settled-text')?.textContent).toContain(
      'Frozen summary',
    );
  });

  it('on a phone keeps Unarchive inside the open row, a chat with no report included', () => {
    stubPhoneViewport();
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const unarchive = vi.fn();
    const el = render(drawDone(archivedRun(), unarchive, null));
    expect(slot(el, 'thread-event-unarchive')).toBeNull();

    act(() => slot(el, 'thread-event-settled-toggle')!.click());
    act(() => slot(el, 'thread-event-unarchive')!.click());
    expect(unarchive).toHaveBeenCalledTimes(1);
  });
});
