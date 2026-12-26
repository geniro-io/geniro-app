// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  ThreadArchiveContext,
  type ThreadArchiveOf,
} from '../components/thread-archive';
import { PHONE_TOUCH_REACH_TALL_CLASS } from '../components/ui/touch-reach';
import { ThreadCard, type ThreadCardProps } from './thread-card';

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

  it('says how many goals are proven, and nothing for a thread whose goals have no check', () => {
    const proof = render({
      proof: { proven: 3, counted: 4, state: 'waiting' },
    }).querySelector('[data-slot="thread-card-proof"]');
    expect(proof?.textContent).toBe('3/4proven');
    expect(proof?.getAttribute('title')).toBe('3 of 4 goals proven');
    expect(proof?.querySelector('[data-proof="waiting"]')).not.toBeNull();
    expect(proof?.querySelector('.sr-only')).toBeNull();
    expect(
      render({
        proof: { proven: 3, counted: 4, state: 'waiting' },
        pullRequest: { number: 14292, state: 'open', url: null },
      }).querySelector('[data-slot="thread-card-proof"] .sr-only')?.textContent,
    ).toBe('proven');
    expect(
      render().querySelector('[data-slot="thread-card-proof"]'),
    ).toBeNull();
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
    ).toEqual(['thread-card-state', 'thread-card-agent']);
    expect(
      [...labels.firstElementChild!.children].map((chip) =>
        chip.getAttribute('data-slot'),
      ),
    ).toEqual(['thread-card-status', 'thread-card-flag']);
    expect(flag.querySelector('svg')).not.toBeNull();
    expect(flag.textContent).toBe('Needs your decision');
    expect(flag.querySelector('.sr-only')!.textContent).toBe(
      'Needs your decision',
    );
    expect(flag.title).toBe('Needs your decision');
  });
});

describe('ThreadCard — content', () => {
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
});
