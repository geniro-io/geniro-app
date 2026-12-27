// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import type * as remoteRemoteSessionModule from '../remote/remote-session';
import { ChatHeader } from './chat-header';
import type { ChatPlace } from './chat-place-menu';
import { systemChatActions } from './system-chat-actions';

const remote = vi.hoisted(() => ({ value: false }));

vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteRemoteSessionModule>()),
  isRemoteRuntime: () => remote.value,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

afterEach(() => {
  remote.value = false;
  localStorage.clear();
  vi.unstubAllGlobals();
});

const baseProps = {
  label: 'Review team',
  status: 'running' as const,
  lastActivityAt: new Date(Date.now() - 60_000).toISOString(),
};

/** Makes every media query match: a phone, for `useNarrowViewport`. */
function stubPhoneViewport(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

function openMenu(el: HTMLElement): void {
  act(() => {
    el.querySelector<HTMLButtonElement>(
      '[data-slot="chat-header-menu"]',
    )!.click();
  });
}

const labelOf = (row: Element): string =>
  row.querySelector('[data-slot="menu-item-label"]')?.textContent ??
  row.textContent ??
  '';

function menuRows(el: HTMLElement): HTMLElement[] {
  openMenu(el);
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
}

function sheetRows(el: HTMLElement): HTMLButtonElement[] {
  openMenu(el);
  return [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[data-slot="composer-panel-row"]',
    ),
  ];
}

const EVERY_ACTION = {
  onSearch: vi.fn(),
  onRename: vi.fn(),
  onToggleBrowser: vi.fn(),
  onToggleTerminal: vi.fn(),
  onAnalyze: vi.fn(),
  onReflect: vi.fn(),
  onExport: vi.fn(),
  onTimeline: vi.fn(),
  onTimeAndCost: vi.fn(),
  onProcesses: vi.fn(),
  onNotes: vi.fn(),
  onArchive: vi.fn(),
  onOpenChanges: vi.fn(),
  onToggleDetails: vi.fn(),
  fixPullRequests: { on: false, disabled: false, toggle: vi.fn() },
};

const place = (over: Partial<ChatPlace> = {}): ChatPlace => ({
  runId: 'r1',
  archived: false,
  pinned: false,
  color: null,
  groupId: null,
  groups: [],
  onSetPinned: vi.fn(),
  ...over,
});

describe('ChatHeader', () => {
  it('draws the title, the state, Details and one menu, and no figure', () => {
    const el = render(<ChatHeader {...baseProps} {...EVERY_ACTION} />);

    expect(el.querySelector('h2')?.textContent).toBe('Review team');
    expect(
      [...el.querySelectorAll('button')].map((button) =>
        button.getAttribute('aria-label'),
      ),
    ).toEqual(['Details', 'More actions']);
    expect(el.textContent).toBe('Review teamWorking');
  });

  it('opens and closes Details, and marks them open', () => {
    const onToggleDetails = vi.fn();
    const el = render(
      <ChatHeader
        {...baseProps}
        detailsOpen
        onToggleDetails={onToggleDetails}
      />,
    );
    const details = el.querySelector<HTMLButtonElement>(
      'button[aria-label="Details"]',
    )!;

    expect(details.getAttribute('aria-pressed')).toBe('true');
    act(() => details.click());
    expect(onToggleDetails).toHaveBeenCalledTimes(1);
  });

  it('holds every other action in ⋯, and runs the one picked', () => {
    const el = render(<ChatHeader {...baseProps} {...EVERY_ACTION} />);
    const rows = menuRows(el);

    expect(rows.map(labelOf)).toEqual([
      'Search in this chat',
      'Rename',
      'Browser',
      'Terminal',
      'Fix pull requests',
      'Analyze chat…',
      'Save lessons now',
      'Export to a file',
      'Timeline',
      'Time and cost',
      'Processes',
      'Notes',
      'Archive',
    ]);
    act(() => rows.find((row) => labelOf(row) === 'Export to a file')!.click());
    expect(EVERY_ACTION.onExport).toHaveBeenCalledTimes(1);
  });

  it('says what a chat waiting on the user waits for, and only then', () => {
    const el = render(
      <ChatHeader {...baseProps} status="needs-input" awaiting="continue" />,
    );
    expect(
      el.querySelector('[data-slot="thread-status"]')?.textContent,
    ).toContain('Waiting for you to continue it');
    const running = render(<ChatHeader {...baseProps} awaiting="continue" />);
    expect(
      running.querySelector('[data-slot="thread-status"]')?.textContent,
    ).toContain('Working');
  });

  it('says a finish that asks the user to decide something, with the flag, not Done', () => {
    const el = render(
      <ChatHeader {...baseProps} status="completed" deciding />,
    );
    const state = el.querySelector('[data-slot="thread-status"]')!;

    expect(state.textContent).toContain('Needs your decision');
    expect(state.textContent).not.toContain('Done');

    const working = render(
      <ChatHeader {...baseProps} status="running" deciding />,
    );
    expect(
      working.querySelector('[data-slot="thread-status"]')!.textContent,
    ).not.toContain('Needs your decision');
  });

  it('keeps a live pill and draws the flag beside it while the thread works or waits on a monitor', () => {
    for (const status of ['monitoring', 'held', 'running'] as const) {
      const el = render(<ChatHeader {...baseProps} status={status} deciding />);
      const state = el.querySelector('[data-slot="thread-status"]')!;
      expect(state.textContent).not.toContain('Needs your decision');
      expect(
        el.querySelector('[data-slot="thread-flag"]')?.textContent,
      ).toContain('Needs your decision');
    }
    const monitoring = render(
      <ChatHeader {...baseProps} status="monitoring" deciding />,
    );
    expect(
      monitoring.querySelector('[data-slot="thread-status"]')!.textContent,
    ).toContain('On a monitor');
    const settled = render(
      <ChatHeader {...baseProps} status="completed" deciding />,
    );
    expect(settled.querySelector('[data-slot="thread-flag"]')).toBeNull();
  });

  it('says the goals proven, and opens the goals from there', () => {
    const onOpenGoals = vi.fn();
    const el = render(
      <ChatHeader
        {...baseProps}
        proof={{ proven: 2, counted: 5, state: 'waiting', line: '' }}
        onOpenGoals={onOpenGoals}
      />,
    );
    const proof = el.querySelector<HTMLButtonElement>(
      '[data-slot="chat-header-proof"]',
    )!;

    expect(proof.textContent).toContain('2/5');
    act(() => proof.click());
    expect(onOpenGoals).toHaveBeenCalledTimes(1);
  });

  it('offers Unarchive on an archived chat', () => {
    const onUnarchive = vi.fn();
    const el = render(
      <ChatHeader {...baseProps} archived onUnarchive={onUnarchive} />,
    );
    const button = [...el.querySelectorAll('button')].find(
      (candidate) => candidate.textContent === 'Unarchive',
    )!;

    act(() => button.click());
    expect(onUnarchive).toHaveBeenCalledTimes(1);
  });

  it('checks Fix pull requests in the ⋯ menu while they are on, switches them from there, and has no such row without a switch', () => {
    const toggle = vi.fn();
    const fixRow = (rows: HTMLElement[]): HTMLElement | undefined =>
      rows.find((row) => labelOf(row) === 'Fix pull requests');

    const row = fixRow(
      menuRows(
        render(
          <ChatHeader
            {...baseProps}
            onRename={vi.fn()}
            fixPullRequests={{ on: true, disabled: false, toggle }}
          />,
        ),
      ),
    )!;
    expect(row.getAttribute('aria-selected')).toBe('true');
    act(() => row.click());
    expect(toggle).toHaveBeenCalledTimes(1);

    const without = menuRows(
      render(<ChatHeader {...baseProps} onRename={vi.fn()} />),
    );
    expect(without.length).toBeGreaterThan(0);
    expect(fixRow(without)).toBeUndefined();
  });

  it('marks Browser and Terminal while open in the ⋯ menu', () => {
    const rows = menuRows(
      render(<ChatHeader {...baseProps} {...EVERY_ACTION} browserOpen />),
    );
    const checked = (label: string): string | null =>
      rows.find((row) => labelOf(row) === label)!.getAttribute('aria-selected');

    expect(checked('Browser')).toBe('true');
    expect(checked('Terminal')).not.toBe('true');
  });
});

describe('ChatHeader — a system chat', () => {
  const handlers = () => ({
    onNewAnalysis: vi.fn<() => void>(),
    onNewSystemAnalysis: vi.fn<() => void>(),
    onStartOver: vi.fn<() => void>(),
  });

  it("names a system chat's kind and source and opens the source, and shows neither on any other chat", () => {
    const onOpen = vi.fn();
    const el = render(
      <ChatHeader
        {...baseProps}
        systemKind="Team builder"
        systemSource={{
          prefix: 'Team',
          label: 'Dev Team',
          action: 'Open the team',
          onOpen,
        }}
      />,
    );
    expect(
      el.querySelector('[data-slot="system-chat-kind"]')?.textContent,
    ).toBe('System · Team builder');
    const chip = el.querySelector<HTMLButtonElement>(
      '[data-slot="system-source-chip"]',
    );
    expect(chip?.getAttribute('aria-label')).toBe('Team: Dev Team');
    expect(chip?.textContent).toBe('Open the team');
    act(() => {
      chip!.click();
    });
    expect(onOpen).toHaveBeenCalledTimes(1);

    const plain = render(<ChatHeader {...baseProps} />);
    expect(plain.querySelector('[data-slot="system-source-chip"]')).toBeNull();
    expect(plain.querySelector('[data-slot="system-chat-kind"]')).toBeNull();
  });

  it('puts one action beside the title and the rest in ⋯', () => {
    const on = handlers();
    const el = render(
      <ChatHeader
        {...baseProps}
        systemKind="Team analysis"
        systemSource={{
          prefix: 'Team',
          label: 'Dev Team',
          action: 'Open the team',
          onOpen: vi.fn(),
        }}
        systemActions={systemChatActions('team_analysis', on)}
      />,
    );
    expect(el.querySelector('[data-slot="system-chat-action"]')).toBeNull();
    const again = menuRows(el).find((row) => labelOf(row) === 'New analysis')!;
    act(() => again.click());
    expect(on.onNewAnalysis).toHaveBeenCalledTimes(1);

    const alone = render(
      <ChatHeader
        {...baseProps}
        systemKind="System analysis"
        systemActions={systemChatActions('system_analysis', on)}
      />,
    );
    act(() =>
      alone
        .querySelector<HTMLButtonElement>('[data-slot="system-chat-action"]')!
        .click(),
    );
    expect(on.onNewSystemAnalysis).toHaveBeenCalledTimes(1);
  });

  it('asks before Start over from the phone sheet, and starts over only on the confirm', () => {
    stubPhoneViewport();
    const on = handlers();
    const el = render(
      <ChatHeader
        {...baseProps}
        systemKind="Team builder"
        systemActions={systemChatActions('builder', on)}
      />,
    );

    const startOver = sheetRows(el).find((row) =>
      row.textContent?.includes('Start over'),
    )!;
    act(() => startOver.click());
    expect(on.onStartOver).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Start over?');

    const confirm = [
      ...document.querySelectorAll<HTMLButtonElement>('button'),
    ].filter((button) => button.textContent?.trim() === 'Start over');
    act(() => {
      confirm.at(-1)!.click();
    });
    expect(on.onStartOver).toHaveBeenCalledTimes(1);
  });
});

describe('ChatHeader — on a phone', () => {
  it('holds Details, Changes, Pull requests and the place of the chat in its sheet', () => {
    stubPhoneViewport();
    const onToggleDetails = vi.fn();
    const chat = place();
    const el = render(
      <ChatHeader
        {...baseProps}
        {...EVERY_ACTION}
        onToggleDetails={onToggleDetails}
        changesCount={3}
        unsentComments={1}
        pullRequestCount={28}
        onOpenPullRequests={vi.fn()}
        timelineSummary="5 of 8 goals"
        place={chat}
      />,
    );
    expect(el.querySelector('button[aria-label="Details"]')).toBeNull();

    const rows = sheetRows(el);
    const text = (label: string): string =>
      rows.find((row) => row.textContent?.includes(label))?.textContent ?? '';
    expect(text('Changes')).toContain('3 files · 1 comment not sent');
    expect(text('Pull requests')).toContain('28');
    expect(text('Timeline')).toContain('5 of 8 goals');
    act(() =>
      rows
        .find((row) => row.textContent?.includes('Pin to top of group'))!
        .click(),
    );
    expect(chat.onSetPinned).toHaveBeenCalledWith('r1', true);

    const details = sheetRows(el).find((row) =>
      row.textContent?.includes('Details'),
    )!;
    act(() => details.click());
    expect(onToggleDetails).toHaveBeenCalledTimes(1);
  });

  it('has no Pull requests row for a chat that has none', () => {
    stubPhoneViewport();
    const rows = sheetRows(
      render(<ChatHeader {...baseProps} onNotes={vi.fn()} />),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((row) => row.textContent?.includes('Pull requests'))).toBe(
      false,
    );
  });

  it('greys Browser and Terminal on a paired phone, and says why', () => {
    stubPhoneViewport();
    remote.value = true;
    const rows = sheetRows(
      render(<ChatHeader {...baseProps} {...EVERY_ACTION} />),
    );
    for (const label of ['Browser', 'Terminal']) {
      const row = rows.find((candidate) =>
        candidate.textContent?.includes(label),
      )!;
      expect(row.disabled || row.getAttribute('aria-disabled') === 'true').toBe(
        true,
      );
      expect(row.textContent).toContain('On your Mac');
    }
  });

  it('switches the automatic fixes of the chat from the sheet, which stays open', () => {
    stubPhoneViewport();
    const toggle = vi.fn();
    const el = render(
      <ChatHeader
        {...baseProps}
        fixPullRequests={{ on: true, disabled: false, toggle }}
      />,
    );
    openMenu(el);
    const control = document.querySelector<HTMLButtonElement>(
      '[role="menuitemcheckbox"]',
    )!;

    expect(control.getAttribute('aria-checked')).toBe('true');
    act(() => control.click());
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="menuitemcheckbox"]')).not.toBeNull();
  });

  it('says the state, the goals proven and the waiting count on its second line', () => {
    stubPhoneViewport();
    const el = render(
      <ChatHeader
        {...baseProps}
        status="needs-input"
        proof={{ proven: 0, counted: 5, state: 'waiting', line: '' }}
        waiting={<span data-slot="waiting-node">2</span>}
      />,
    );
    const line = el.querySelector('[data-slot="chat-header-status-line"]')!;

    expect(
      line.querySelector('[data-slot="chat-header-proof"]')!.textContent,
    ).toContain('0/5');
    expect(el.querySelector('[data-slot="waiting-node"]')).not.toBeNull();
  });

  it.each([
    [{ status: 'needs-input', awaiting: 'continue' }, 'Paused'],
    [{ status: 'needs-input', awaiting: 'question' }, 'Needs answer'],
    [{ status: 'needs-input', awaiting: 'approval' }, 'Needs approval'],
    [{ status: 'held', waits: { commands: 1 } }, 'On a command'],
    [{ status: 'held', waits: { commands: 3 } }, 'On 3 commands'],
    [{ status: 'held', waits: { commands: 3 }, deciding: true }, '3 commands'],
    [{ status: 'held', waits: { waitsFor: 'agents' } }, 'On agents'],
    [{ status: 'held', waits: { waitsFor: 'usage-limit' } }, 'Usage limit'],
    [{ status: 'held', waits: { scripts: ['ask_user'] } }, 'On a script'],
    [{ status: 'running', waits: { subagents: 2 } }, 'On 2 helpers'],
    [{ status: 'held' }, 'Waiting'],
  ] as const)('shortens the state: %o reads %s', (state, words) => {
    stubPhoneViewport();
    const el = render(<ChatHeader {...baseProps} {...state} />);

    expect(
      el.querySelector('[data-slot="chat-header-status-word"]')?.textContent,
    ).toBe(words);
  });

  it('draws an approval the phone waits on under another glyph than a question', () => {
    stubPhoneViewport();
    const glyphOf = (awaiting: 'question' | 'approval'): string =>
      render(
        <ChatHeader {...baseProps} status="needs-input" awaiting={awaiting} />,
      ).querySelector('[data-slot="chat-header-status-line"] svg')!.innerHTML;

    expect(glyphOf('approval')).not.toBe(glyphOf('question'));
  });

  it('keeps the live word on the phone status line and marks a standing flag with its glyph alone', () => {
    stubPhoneViewport();
    const el = render(
      <ChatHeader {...baseProps} status="monitoring" deciding />,
    );
    const line = el.querySelector('[data-slot="chat-header-status-line"]')!;
    const flag = line.querySelector('[data-slot="chat-header-flag"]')!;

    expect(line.textContent).toContain('On a monitor');
    expect(flag.getAttribute('aria-label')).toBe('Needs your decision');
    expect(flag.textContent).toBe('');
  });
});
