// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { isBusyButton } from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import {
  ThreadArchiveContext,
  type ThreadArchiveOf,
} from '../components/thread-archive';
import { TIMELINE_FIXTURE_NOW, timelineFixtures } from './timeline-fixtures';
import {
  isAnswerable,
  type TimelineEvent,
  TimelinePanel,
  type TimelinePanelProps,
} from './timeline-panel';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

const EVENT_AT = new Date('2026-11-17T10:00:00').toISOString();
const BILLING = { threadRunId: 'run-billing', threadTitle: 'Billing export' };
const RELEASE = { threadRunId: 'run-release', threadTitle: 'Release notes' };

/** A timeline row whose id is `<kind>:<itemId>`, as the daemon writes it. */
function eventOf(
  kind: TimelineEvent['kind'],
  itemId: string,
  over: Partial<TimelineEvent> = {},
): TimelineEvent {
  return {
    id: `${kind}:${itemId}`,
    kind,
    at: EVENT_AT,
    threadRunId: null,
    threadTitle: null,
    task: null,
    project: null,
    text: null,
    detail: null,
    awaitingReply: false,
    ...over,
  };
}

function props(over: Partial<TimelinePanelProps> = {}): TimelinePanelProps {
  return {
    events: timelineFixtures(),
    loadingOlder: false,
    answered: true,
    error: null,
    hasMore: true,
    onLoadOlder: vi.fn(),
    onRetry: vi.fn(),
    onShowThread: vi.fn(),
    onReply: vi.fn(),
    openItemIds: new Set(),
    now: TIMELINE_FIXTURE_NOW,
    ...over,
  };
}

/** Draws the panel, inside the archive context when one is given. */
function render(
  over: Partial<TimelinePanelProps> = {},
  archiveOf?: ThreadArchiveOf,
): HTMLElement {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  ({ root, container } = openRoot());
  const panel = <TimelinePanel {...props(over)} />;
  act(() => {
    root!.render(
      archiveOf === undefined ? (
        panel
      ) : (
        <ThreadArchiveContext.Provider value={archiveOf}>
          {panel}
        </ThreadArchiveContext.Provider>
      ),
    );
  });
  return container.querySelector<HTMLElement>(
    '[data-slot="command-center-timeline"]',
  )!;
}

function press(button: HTMLElement): void {
  act(() => {
    button.click();
  });
}

function shownKinds(el: HTMLElement): string[] {
  return [
    ...el.querySelectorAll<HTMLElement>('[data-slot="timeline-event"]'),
  ].map((row) => row.dataset.kind ?? '');
}

function rowsOf(el: HTMLElement, kind: TimelineEvent['kind']): HTMLElement[] {
  return [
    ...el.querySelectorAll<HTMLElement>(
      `[data-slot="timeline-event"][data-kind="${kind}"]`,
    ),
  ];
}

function rowOf(el: HTMLElement, kind: TimelineEvent['kind']): HTMLElement {
  return rowsOf(el, kind)[0]!;
}

function canvasButtonOf(row: HTMLElement, title: string): HTMLButtonElement {
  return row.querySelector<HTMLButtonElement>(
    `button[aria-label="Show ${title} on the canvas"]`,
  )!;
}

function replyButtonOf(row: HTMLElement): HTMLButtonElement | null {
  return row.querySelector<HTMLButtonElement>(
    '[data-slot="timeline-event-reply"]',
  );
}

function archiveButtonOf(row: HTMLElement): HTMLButtonElement | null {
  return row.querySelector<HTMLButtonElement>(
    '[data-slot="timeline-event-archive"]',
  );
}

describe('TimelinePanel — days', () => {
  it('groups the events under Today, Yesterday and the short date of older ones, newest first', () => {
    const el = render();

    const headings = [
      ...el.querySelectorAll('[data-slot="timeline-days"] h3'),
    ].map((h) => h.textContent);
    const shortDate = (day: string): string =>
      new Date(`${day}T12:00:00`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
    expect(headings).toEqual([
      'Today',
      'Yesterday',
      shortDate('2026-11-13'),
      shortDate('2026-11-12'),
    ]);
    const today = el.querySelectorAll(
      '[data-slot="timeline-days"] > li:first-child [data-slot="timeline-event"]',
    );
    expect(today).toHaveLength(8);
  });
});

describe('TimelinePanel — threads and messages', () => {
  it('shows the thread of a row on the canvas when the row is pressed', () => {
    const onShowThread = vi.fn();
    const el = render({ onShowThread });

    press(canvasButtonOf(rowOf(el, 'pull_request'), 'Fix the login redirect'));

    expect(onShowThread).toHaveBeenCalledTimes(1);
    expect(onShowThread).toHaveBeenCalledWith('run-login');
  });

  it('names the pull request by its number', () => {
    const el = render();

    expect(rowOf(el, 'pull_request').textContent).toContain('opened PR #418');
  });

  it('names a GitLab merge request as an MR by its !number', () => {
    const el = render({
      events: [
        eventOf('pull_request', 'mr-run', {
          threadRunId: 'mr-run',
          threadTitle: 'Retry the web client',
          detail: '!42',
        }),
      ],
    });

    expect(rowOf(el, 'pull_request').textContent).toContain('opened MR !42');
  });

  it("names a start request by its card's key, title and project, with no button", () => {
    const el = render({
      events: [
        {
          id: 'evt-x',
          at: new Date('2026-11-17T08:15:00').toISOString(),
          kind: 'start_requested',
          threadRunId: null,
          threadTitle: null,
          task: {
            id: 'card-417',
            identifier: 'GEN-417',
            title: 'Wire the thread-start conductor',
            status: 'backlog',
          },
          project: { id: 'project-app', name: 'Geniro' },
          text: null,
          detail: 'waiting for Start',
          awaitingReply: false,
        },
      ],
    });

    const row = rowOf(el, 'start_requested');
    expect(row.querySelector('button')).toBeNull();
    expect(
      row.querySelector('[data-slot="timeline-task-identifier"]')!.textContent,
    ).toBe('GEN-417');
    expect(
      row.querySelector('[data-slot="timeline-thread-title"]')!.textContent,
    ).toBe('Wire the thread-start conductor');
    expect(
      row.querySelector('[data-slot="timeline-event-meta"]')!.textContent,
    ).toBe('Geniro · Start requested');
    expect(row.textContent).not.toContain('Untitled thread');
  });
});


describe('TimelinePanel — answering from the timeline', () => {
  it('draws Reply only on a question or an approval its thread still waits on', () => {
    const el = render({
      events: [
        eventOf('question', 'item-q1', BILLING),
        eventOf('question', 'item-q2', BILLING),
        eventOf('approval', 'item-a1', BILLING),
        eventOf('thread_message', 'item-q1', BILLING),
      ],
      openItemIds: new Set(['item-q1', 'item-a1']),
    });

    const [asked, answered] = rowsOf(el, 'question');
    expect(replyButtonOf(asked!)).not.toBeNull();
    expect(replyButtonOf(answered!)).toBeNull();
    expect(replyButtonOf(rowOf(el, 'approval'))).not.toBeNull();
    expect(replyButtonOf(rowOf(el, 'thread_message'))).toBeNull();
  });

  it('hands the popover the pressed button and the thread title, and shows no thread', () => {
    const onReply = vi.fn<TimelinePanelProps['onReply']>();
    const onShowThread = vi.fn();
    const el = render({
      events: [eventOf('question', 'item-q1', BILLING)],
      openItemIds: new Set(['item-q1']),
      onReply,
      onShowThread,
    });
    const button = replyButtonOf(rowOf(el, 'question'))!;

    expect(button.getAttribute('aria-label')).toBe('Reply to Billing export');
    press(button);

    expect(onReply).toHaveBeenCalledTimes(1);
    const [runId, anchor, title] = onReply.mock.calls[0]!;
    expect(runId).toBe('run-billing');
    expect(anchor).toBe(button);
    expect(title).toBe('Billing export');
    expect(onShowThread).not.toHaveBeenCalled();
  });
});

describe('TimelinePanel — board card and project', () => {
  const CARD = {
    id: 'card-12',
    identifier: 'GEN-12',
    title: 'Ship the export',
    status: 'in_progress' as const,
  };
  const APP = { id: 'project-app', name: 'Geniro' };

  function metaOf(row: HTMLElement): string | null | undefined {
    return row.querySelector('[data-slot="timeline-event-meta"]')?.textContent;
  }

  it('names a card thread by its key and the card title, and moves the label to a second line', () => {
    const el = render({
      events: [
        eventOf('thread_started', 'card', {
          threadRunId: 'run-card',
          threadTitle: 'Build the export',
          task: CARD,
          project: APP,
        }),
      ],
    });
    const row = rowOf(el, 'thread_started');
    const name = row.querySelector<HTMLElement>(
      '[data-slot="timeline-thread-title"]',
    )!;

    expect(
      row.querySelector('[data-slot="timeline-task-identifier"]')!.textContent,
    ).toBe('GEN-12');
    expect(name.textContent).toBe('Ship the export');
    expect(name.getAttribute('title')).toBe('Ship the export');
    expect(
      row.querySelector('[data-slot="timeline-project"]')!.textContent,
    ).toBe('Geniro');
    expect(metaOf(row)).toBe('Geniro · started');
    expect(row.querySelector('p')!.textContent).not.toContain('started');
  });
});


describe('TimelinePanel — archiving a finished thread', () => {
  it('draws Archive on a finished thread the archive context offers, and on no other row', () => {
    const el = render(
      {
        events: [
          eventOf('outcome', 'board-run', {
            threadRunId: 'board-run',
            threadTitle: 'Release notes',
            detail: 'done',
          }),
          eventOf('outcome', 'off-board', {
            threadRunId: 'off-board',
            threadTitle: 'Billing export',
            detail: 'done',
          }),
          eventOf('pull_request', 'board-run', {
            threadRunId: 'board-run',
            threadTitle: 'Release notes',
            detail: `#${418}`,
          }),
        ],
      },
      (runId) => (runId === 'board-run' ? vi.fn() : null),
    );

    const [onBoard, offBoard] = rowsOf(el, 'outcome');
    expect(archiveButtonOf(onBoard!)).not.toBeNull();
    expect(archiveButtonOf(offBoard!)).toBeNull();
    expect(archiveButtonOf(rowOf(el, 'pull_request'))).toBeNull();
  });

  it('archives the thread when its Archive is pressed, and shows no thread', () => {
    const archive = vi.fn();
    const onShowThread = vi.fn();
    const el = render(
      {
        events: [
          eventOf('outcome', 'board-run', {
            threadRunId: 'board-run',
            threadTitle: 'Release notes',
            detail: 'done',
          }),
        ],
        onShowThread,
      },
      () => archive,
    );

    press(archiveButtonOf(rowOf(el, 'outcome'))!);

    expect(archive).toHaveBeenCalledTimes(1);
    expect(onShowThread).not.toHaveBeenCalled();
  });
});

describe('isAnswerable', () => {
  const open = new Set(['item-q1', 'item-a1']);

  it('is true for a question or an approval whose item the thread still waits on', () => {
    expect(isAnswerable(eventOf('question', 'item-q1'), open)).toBe(true);
    expect(isAnswerable(eventOf('approval', 'item-a1'), open)).toBe(true);
  });
});


describe('TimelinePanel — loading and errors', () => {
  it('asks for older events from Load older', () => {
    const onLoadOlder = vi.fn();
    const el = render({ onLoadOlder });

    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="timeline-load-older"]',
      )!.click();
    });

    expect(onLoadOlder).toHaveBeenCalledTimes(1);
  });

  it('says it is loading, and nothing else, before any event has arrived', () => {
    const el = render({
      events: [],
      answered: false,
      hasMore: false,
    });

    expect(el.querySelector('[data-slot="loading-state"]')?.textContent).toBe(
      'Loading the timeline…',
    );
    expect(el.textContent).not.toContain('Nothing here yet');
    expect(el.querySelector('[data-slot="timeline-days"]')).toBeNull();
  });

  it('shows a failed first read in words with Retry, never as an empty timeline', () => {
    const onRetry = vi.fn();
    const el = render({
      events: [],
      answered: false,
      hasMore: false,
      error: 'Could not load the timeline.',
      onRetry,
    });

    expect(
      el.querySelector('[data-slot="load-failed"]')?.textContent,
    ).toContain('Could not load the timeline.');
    expect(el.textContent).not.toContain('Nothing here yet');
    expect(el.querySelector('[data-slot="loading-state"]')).toBeNull();
    act(() => {
      [...el.querySelectorAll<HTMLButtonElement>('button')]
        .find((button) => button.textContent === 'Retry')!
        .click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

