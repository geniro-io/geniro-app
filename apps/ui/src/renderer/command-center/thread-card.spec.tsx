// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import type { RunStatusKind } from '../chats/run-status';
import {
  ThreadArchiveContext,
  type ThreadArchiveOf,
} from '../components/thread-archive';
import type { ThreadAttention } from '../components/thread-labels';
import { PHONE_TOUCH_REACH_TALL_CLASS } from '../components/ui/touch-reach';
import {
  INACTIVE_CARD_CLASS,
  ThreadCard,
  threadCardHeight,
  type ThreadCardProps,
  type ThreadCardStatus,
} from './thread-card';

const NOW = Date.parse('2026-11-17T12:00:00Z');

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function props(over: Partial<ThreadCardProps> = {}): ThreadCardProps {
  return {
    title: 'Fix the login redirect',
    status: 'working',
    statusText: 'Working',
    attention: 'working',
    project: 'Geniro',
    agentLabel: 'claude',
    isTeam: false,
    face: { kind: 'unknown' },
    pullRequest: null,
    note: null,
    lastMessage: null,
    boardCard: null,
    idleDays: null,
    lastAt: new Date(NOW - 5 * 60_000).toISOString(),
    now: NOW,
    onOpenInChats: vi.fn(),
    ...over,
  };
}

function render(
  over: Partial<ThreadCardProps> = {},
  archiveOf: ThreadArchiveOf | null = null,
): HTMLElement {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <ThreadArchiveContext.Provider value={archiveOf}>
        <ThreadCard {...props(over)} />
      </ThreadArchiveContext.Provider>,
    );
  });
  return container.querySelector<HTMLElement>('[data-slot="thread-card"]')!;
}

describe('ThreadCard — the head', () => {
  it('heads the card with its status glyph, its title and its chip line', () => {
    const el = render();

    expect(el.querySelector('[data-slot="thread-card-head"]')).not.toBeNull();
    expect(
      el.querySelector(
        '[data-slot="thread-card-head"] [data-status="running"]',
      ),
    ).not.toBeNull();
    expect(
      el.querySelector('[data-slot="thread-card-title"]')!.textContent,
    ).toBe('Fix the login redirect');
    expect(
      el.querySelector(
        '[data-slot="thread-card-labels"] [data-slot="thread-card-status"]',
      ),
    ).not.toBeNull();
  });

  it('keeps Open chat, Go to thread and Archive in the footer, off the title line', () => {
    const el = render(
      { runId: 'run-1', onToggleCard: vi.fn() },
      vi.fn<ThreadArchiveOf>(() => vi.fn()),
    );
    const head = el.querySelector('[data-slot="thread-card-head"]')!;
    const actions = el.querySelector('[data-slot="thread-card-actions"]')!;

    for (const slot of [
      'thread-head-open-chat',
      'thread-head-go',
      'thread-head-archive',
    ]) {
      expect(head.querySelector(`[data-slot="${slot}"]`)).toBeNull();
      expect(actions.querySelector(`[data-slot="${slot}"]`)).not.toBeNull();
    }
  });

  it('opens nothing when the card itself is clicked', () => {
    const onToggleCard = vi.fn();
    const onOpenInChats = vi.fn();
    const el = render({ onToggleCard, onOpenInChats });

    act(() => {
      el.click();
    });

    expect(onToggleCard).not.toHaveBeenCalled();
    expect(onOpenInChats).not.toHaveBeenCalled();
    expect(el.getAttribute('role')).toBeNull();
  });

  it('turns the card into its chat from the title and from Open chat', () => {
    const onToggleCard = vi.fn();
    const el = render({ onToggleCard });

    const title = el.querySelector<HTMLButtonElement>(
      '[data-slot="thread-card-title"]',
    )!;
    expect(title.tagName).toBe('BUTTON');
    act(() => {
      title.click();
    });
    expect(onToggleCard).toHaveBeenCalledTimes(1);

    const showChat = el.querySelector<HTMLButtonElement>(
      '[data-slot="thread-head-open-chat"]',
    )!;
    expect(showChat.getAttribute('aria-label')).toBe(
      'Open the chat of Fix the login redirect',
    );
    act(() => {
      showChat.click();
    });
    expect(onToggleCard).toHaveBeenCalledTimes(2);
  });

  it('takes the thread to Chats only from Go to thread', () => {
    const onToggleCard = vi.fn();
    const onOpenInChats = vi.fn();
    const el = render({ onToggleCard, onOpenInChats });

    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="thread-head-go"]',
      )!.click();
    });

    expect(onOpenInChats).toHaveBeenCalledTimes(1);
    expect(onToggleCard).not.toHaveBeenCalled();
  });

  it('draws neither Open chat nor a title button without a card to toggle', () => {
    const el = render({ onToggleCard: undefined });

    expect(el.querySelector('[data-slot="thread-head-open-chat"]')).toBeNull();
    expect(el.querySelector('[data-slot="thread-card-title"]')!.tagName).toBe(
      'SPAN',
    );
    expect(el.querySelector('[data-slot="thread-head-go"]')).not.toBeNull();
  });

  it('draws a flag beside the live state as its glyph alone, between the state and the agent', () => {
    const el = render({
      status: 'monitoring',
      statusText: 'On a monitor',
      attention: 'working',
      flag: 'beside',
    });
    const labels = el.querySelector('[data-slot="thread-card-labels"]')!;
    const flag = labels.querySelector<HTMLElement>(
      '[data-slot="thread-card-flag"]',
    )!;

    expect(
      [...labels.children].map((chip) => chip.getAttribute('data-slot')),
    ).toEqual(['thread-card-status', 'thread-card-flag', 'thread-card-agent']);
    expect(flag.querySelector('svg')).not.toBeNull();
    expect(flag.textContent).toBe('Needs your decision');
    expect(flag.querySelector('.sr-only')!.textContent).toBe(
      'Needs your decision',
    );
    expect(flag.title).toBe('Needs your decision');
  });

  it('cuts the agent chip sooner only while a flag stands beside the live state', () => {
    const agentOf = (el: HTMLElement): string =>
      el.querySelector('[data-slot="thread-card-agent"]')!.className;

    expect(
      agentOf(
        render({
          status: 'monitoring',
          statusText: 'On a monitor',
          attention: 'working',
          flag: 'beside',
        }),
      ),
    ).toContain('max-w-[min(7rem,35%)]');
    expect(agentOf(render())).toContain('max-w-28');
    expect(agentOf(render())).not.toContain('max-w-[min(7rem,35%)]');
  });
});

describe('ThreadCard — project', () => {
  it('draws no project stripe, dot or chip on the card: its block names the project', () => {
    const el = render({ project: 'Geniro', projectColor: 'teal' });

    expect(
      el.querySelector('[data-slot="thread-card-project-stripe"]'),
    ).toBeNull();
    expect(el.querySelector('[data-slot="thread-card-project"]')).toBeNull();
    expect(
      el.querySelector('[data-slot="thread-card-project-dot"]'),
    ).toBeNull();
  });
});

describe('ThreadCard — content', () => {
  it.each<[ThreadCardStatus, string]>([
    ['working', 'Working'],
    ['waiting', 'Awaiting reply'],
    ['idle', 'Idle'],
    ['failed', 'Needs approval'],
    ['done', 'Done'],
  ])(
    'puts the words it is given for the %s status on its chip',
    (status, text) => {
      const el = render({ status, statusText: text });

      const line = el.querySelector<HTMLElement>(
        '[data-slot="thread-card-status"]',
      )!;
      expect(line.textContent).toContain(text);
      expect(el.dataset.status).toBe(status);
    },
  );

  const FAILED_TINT =
    'bg-[image:linear-gradient(var(--destructive-soft),var(--destructive-soft))]';

  it.each<[ThreadAttention, boolean]>([
    ['blocked', true],
    ['working', false],
    ['question', false],
    ['quiet', false],
    ['inactive', false],
    ['done', false],
  ])(
    'grounds a %s card on the opaque card colour, tinted only when failed, with no coloured edge',
    (attention, tinted) => {
      const el = render({ attention });

      expect(el.dataset.attention).toBe(attention);
      expect(el.classList.contains('bg-card')).toBe(true);
      expect(el.classList.contains(FAILED_TINT)).toBe(tinted);
      expect(el.className).not.toMatch(/bg-destructive-soft/);
      expect(el.className).not.toMatch(/border-(destructive|success|warning)/);
    },
  );

  it('offers Answer as a tonal button, not the filled primary', () => {
    const answer = render({
      attention: 'question',
      onAnswer: () => undefined,
    }).querySelector<HTMLElement>('[data-slot="thread-card-answer"]')!;

    expect(answer.className).toContain('bg-accent');
    expect(answer.className).not.toContain('bg-primary');
  });

  it('stretches Answer to a 40px phone press box without growing it', () => {
    const answer = render({
      attention: 'question',
      onAnswer: () => undefined,
    }).querySelector<HTMLElement>('[data-slot="thread-card-answer"]')!;

    expect(answer.className.split(/\s+/)).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_TALL_CLASS.split(' ')),
    );
    expect(answer.className).toContain('max-sm:h-[30px]');
  });

  it('marks only a question card with the straight attention bar', () => {
    expect(
      render({ attention: 'question' }).querySelector(
        '[data-slot="attention-bar"]',
      ),
    ).not.toBeNull();
    expect(
      render({ attention: 'working' }).querySelector(
        '[data-slot="attention-bar"]',
      ),
    ).toBeNull();
  });

  it('dims only a card idle for over a day, never by fading the card and its chips, leaving a done card at full strength', () => {
    const cardOf = (el: HTMLElement): HTMLElement =>
      el.closest<HTMLElement>('[data-slot="thread-card"]') ??
      el.querySelector<HTMLElement>('[data-slot="thread-card"]')!;
    const inactive = cardOf(render({ attention: 'inactive' }));
    expect(
      [...inactive.classList].filter((name) => name.startsWith('opacity-')),
    ).toEqual([]);
    expect(inactive.className).toContain(INACTIVE_CARD_CLASS);
    expect(cardOf(render({ attention: 'done' })).className).not.toContain(
      INACTIVE_CARD_CLASS,
    );
    expect(
      render({ attention: 'done' })
        .querySelector('[data-slot="thread-card-title"]')!
        .classList.contains('text-foreground'),
    ).toBe(true);
  });

  it.each<[ThreadAttention, string, string]>([
    ['question', 'Question for you', 'needs-input'],
    ['blocked', 'Failed', 'failed'],
    ['working', 'Awaiting reply', 'awaiting'],
    ['working', 'Working', 'running'],
    ['done', 'Done', 'completed'],
    ['quiet', 'Idle', 'idle'],
  ])(
    'draws the chat list glyph for a %s card reading "%s"',
    (attention, statusText, glyph) => {
      const el = render({ attention, statusText });

      expect(
        el.querySelector(
          `[data-slot="thread-card-head"] [data-status="${glyph}"]`,
        ),
      ).not.toBeNull();
    },
  );

  it.each<[ThreadAttention, string, RunStatusKind, boolean]>([
    ['working', 'On a monitor', 'monitoring', false],
    ['working', 'Working', 'held', false],
    ['working', 'Working', 'running', true],
  ])(
    'draws the run’s own %s glyph "%s" as %s, spinning: %s',
    (attention, statusText, glyph, spins) => {
      const drawn = render({ attention, statusText, glyph }).querySelector(
        `[data-slot="thread-card-head"] [data-status="${glyph}"]`,
      );

      expect(drawn).not.toBeNull();
      expect(
        drawn!.matches('.spinner-frames') ||
          drawn!.querySelector('.spinner-frames') !== null,
      ).toBe(spins);
    },
  );

  it('lifts a card by its tint on hover, never by a shadow, and shows its actions on hover, focus or touch', () => {
    const el = render({ onToggleCard: vi.fn() });

    expect(el.className).not.toContain('hover:shadow-md');
    expect(el.className).toContain('hover:bg-accent/50');
    const actions = el.querySelector<HTMLElement>(
      '[data-slot="thread-card-actions"]',
    )!;
    expect(actions.className).toContain('opacity-0');
    expect(actions.className).toContain('group-hover:opacity-100');
    expect(actions.className).toContain('group-focus-within:opacity-100');
    expect(actions.className).toContain('pointer-coarse:opacity-100');
  });

  it('folds a long title onto two lines rather than cutting it to one, whole in its tooltip', () => {
    const long = 'A long thread title '.repeat(12).trim();
    const el = render({ title: long });

    const title = el.querySelector<HTMLElement>(
      '[data-slot="thread-card-title"]',
    )!;
    expect(title.classList.contains('line-clamp-2')).toBe(true);
    expect(title.classList.contains('truncate')).toBe(false);
    expect(title.title).toBe(long);
  });

  it('gives the title press a 40px tall box on a phone, its text clamped inside so nothing cuts the box', () => {
    const el = render({ onToggleCard: vi.fn() });

    const title = el.querySelector<HTMLElement>(
      '[data-slot="thread-card-title"]',
    )!;
    const own = [...title.classList];
    expect(own).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_TALL_CLASS.split(' ')),
    );
    expect(own).not.toContain('line-clamp-2');
    expect(own).not.toContain('truncate');
    const text = title.querySelector('[data-slot="thread-card-title-text"]')!;
    expect(text.textContent).toBe(title.textContent);
    expect(text.classList.contains('line-clamp-2')).toBe(true);
  });

  it('runs its labels onto further lines rather than cutting them at the card’s edge', () => {
    const labels = render({
      agentLabel: 'claude',
      boardCard: {
        identifier: 'GEN-412',
        title: 'Fix login',
        status: 'in_progress',
      },
      project: 'Geniro',
    }).querySelector<HTMLElement>('[data-slot="thread-card-labels"]')!;

    expect(labels.classList.contains('flex-wrap')).toBe(true);
    expect(labels.classList.contains('overflow-hidden')).toBe(false);
  });

  it('grows with what it shows, never shorter than the height the graph first lays it out at', () => {
    const view = { note: 'watch billing', lastMessage: 'running tests' };
    const el = render({ ...view, idleDays: 4 });

    expect(el.style.height).toBe('');
    expect(el.style.minHeight).toBe(`${threadCardHeight(view)}px`);
    const bare = threadCardHeight({ note: null, lastMessage: null });
    const oneLine = threadCardHeight({ note: null, lastMessage: 'short' });
    const twoLines = threadCardHeight({
      note: null,
      lastMessage:
        'a longer message that cannot fit on a single line of the card',
    });
    expect(bare).toBeLessThan(oneLine);
    expect(oneLine).toBeLessThan(twoLines);
  });

  it('draws the manager note when there is one, and nothing when there is not', () => {
    const withNote = render({ note: 'Waiting for the CI run' });
    expect(
      withNote.querySelector('[data-slot="thread-card-note"]')!.textContent,
    ).toBe('Waiting for the CI run');

    const without = render({ note: null });
    expect(without.querySelector('[data-slot="thread-card-note"]')).toBeNull();
  });

  it('shows the pull request with its number and state word', () => {
    const el = render({
      pullRequest: { number: 412, state: 'merged', url: null },
    });

    const chip = el.querySelector<HTMLElement>(
      '[data-slot="thread-card-pull-request"]',
    )!;
    expect(chip.textContent).toContain('412');
    expect(chip.textContent).toContain('merged');
  });

  it('draws no pull request chip when the thread has none', () => {
    const el = render({ pullRequest: null });

    expect(
      el.querySelector('[data-slot="thread-card-pull-request"]'),
    ).toBeNull();
  });

  it('labels the agent, or the team by its name, and draws no project chip — never the roster handle', () => {
    const el = render({ agentLabel: 'claude', project: 'Geniro' });

    expect(
      el.querySelector('[data-slot="thread-card-agent"]')!.textContent,
    ).toBe('claude');
    expect(el.querySelector('[data-slot="thread-card-project"]')).toBeNull();
    expect(el.textContent).not.toMatch(/\bt\d+\b/);
    expect(
      render({ agentLabel: 'dev-team', isTeam: true })
        .querySelector('[data-slot="thread-card-agent"]')!
        .getAttribute('title'),
    ).toBe('Team dev-team');
  });

  it('previews the latest message as the thread list does, when there is one', () => {
    expect(
      render({ lastMessage: 'running the test suite' }).querySelector(
        '[data-slot="thread-card-message"]',
      )!.textContent,
    ).toBe('running the test suite');
    expect(
      render({ lastMessage: null }).querySelector(
        '[data-slot="thread-card-message"]',
      ),
    ).toBeNull();
  });

  it('previews it as plain text, with no markdown markers', () => {
    const line = render({
      lastMessage: '**Rebased** on `main` — see [the PR](https://x.test/1)',
    }).querySelector('[data-slot="thread-card-message"]')!;

    expect(line.textContent).toBe('Rebased on main — see the PR');
  });

  it('drops a backtick a cut-off code span left open', () => {
    const line = render({
      lastMessage: 'Told `8bbdf9e6-0a39-4d4d-a…',
    }).querySelector('[data-slot="thread-card-message"]')!;

    expect(line.textContent).toBe('Told 8bbdf9e6-0a39-4d4d-a…');
  });

  it('says when the thread last moved', () => {
    expect(
      render().querySelector('[data-slot="thread-card-time"]')!.textContent,
    ).toBe('5m');
  });

  it('dates a thread older than a week the way the thread list does', () => {
    expect(
      render({ lastAt: '2026-11-02T12:00:00Z', idleDays: 15 }).querySelector(
        '[data-slot="thread-card-time"]',
      )!.textContent,
    ).toBe('Nov 2');
  });

  it('stands as tall as its row asks, but never shorter than its content', () => {
    const own = threadCardHeight({ note: null, lastMessage: null });

    expect(render({ height: own + 40 }).style.minHeight).toBe(`${own + 40}px`);
    expect(render({ height: own - 40 }).style.minHeight).toBe(`${own}px`);
  });

  it('draws no timeline strip', () => {
    expect(render().querySelector('[data-slot="timeline-strip"]')).toBeNull();
  });
});

describe('ThreadCard — labels', () => {
  it('shows the board card it works as a label, and none for a thread without one', () => {
    const label = render({
      boardCard: {
        identifier: 'GEN-412',
        title: 'Fix login',
        status: 'in_progress',
      },
    }).querySelector('[data-slot="thread-card-board-card"]')!;

    expect(label.textContent).toBe('GEN-412');
    expect(label.getAttribute('title')).toContain('In progress');
    expect(
      render({ boardCard: null }).querySelector(
        '[data-slot="thread-card-board-card"]',
      ),
    ).toBeNull();
  });

  it('marks a thread nobody touched for days with a moon by its time, and only such a thread', () => {
    expect(
      render({ idleDays: 6 })
        .querySelector('[data-slot="thread-card-idle"]')!
        .getAttribute('aria-label'),
    ).toBe('Nobody has touched this thread for 6 days');
    expect(
      render({ idleDays: null }).querySelector(
        '[data-slot="thread-card-idle"]',
      ),
    ).toBeNull();
  });
});

describe('ThreadCard — working', () => {
  it('spins the glyph of a working card and draws no second spinner beside it, with no looping border or glow', () => {
    const working = render({ attention: 'working' });
    expect(
      working.querySelector('[data-status="running"].spinner-frames'),
    ).not.toBeNull();
    expect(working.querySelectorAll('[data-slot="spinner"]')).toHaveLength(1);
    expect(working.querySelector('[data-slot="spinner"]')).toBe(
      working.querySelector('[data-status="running"]'),
    );
    expect(working.className).not.toMatch(/cc-running-border|cc-breathe/);
    const asking = render({ attention: 'question', onAnswer: vi.fn() });
    expect(asking.className).not.toMatch(/cc-running-border|cc-breathe/);
  });

  it.each<ThreadAttention>([
    'blocked',
    'question',
    'quiet',
    'inactive',
    'done',
  ])('shows no loader on a %s card', (attention) => {
    expect(
      render({ attention }).querySelector('[data-slot="spinner"]'),
    ).toBeNull();
  });
});

describe('ThreadCard — archive', () => {
  it('archives from the footer icon of any thread the provider offers one for', () => {
    const archive = vi.fn();
    const archiveOf = vi.fn<ThreadArchiveOf>(() => archive);
    const el = render({ runId: 'run-1', attention: 'working' }, archiveOf);

    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="thread-head-archive"]',
      )!.click();
    });

    expect(archiveOf).toHaveBeenCalledWith('run-1');
    expect(archive).toHaveBeenCalledTimes(1);
  });

  it('offers the worded Archive only on a finished thread, as its one archive control, and it archives the same thread', () => {
    const archive = vi.fn();
    const finished = render(
      { runId: 'run-1', attention: 'done' },
      () => archive,
    );

    expect(
      finished.querySelector('[data-slot="thread-head-archive"]'),
    ).toBeNull();
    act(() => {
      finished
        .querySelector<HTMLButtonElement>('[data-slot="thread-card-archive"]')!
        .click();
    });
    expect(archive).toHaveBeenCalledTimes(1);

    const working = render(
      { runId: 'run-1', attention: 'quiet' },
      () => archive,
    );
    expect(
      working.querySelector('[data-slot="thread-card-archive"]'),
    ).toBeNull();
    expect(
      working.querySelector('[data-slot="thread-head-archive"]'),
    ).not.toBeNull();
  });

  it('draws no archive without a provider standing, even on a finished thread', () => {
    const el = render({ runId: 'run-1', attention: 'done' });

    expect(el.querySelector('[data-slot="thread-head-archive"]')).toBeNull();
    expect(el.querySelector('[data-slot="thread-card-archive"]')).toBeNull();
  });

  it('draws no archive for a thread the provider answers null for', () => {
    const el = render({ runId: 'run-1', attention: 'done' }, () => null);

    expect(el.querySelector('[data-slot="thread-head-archive"]')).toBeNull();
    expect(el.querySelector('[data-slot="thread-card-archive"]')).toBeNull();
  });
});
