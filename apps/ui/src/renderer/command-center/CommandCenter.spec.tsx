// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../../shared/contracts';
import { boardCard } from '../__fixtures__/board-cards';
import { rowMenuLabels } from '../__tests__/row-menu';
import type * as chatsUseThreadPullRequestsModule from '../chats/use-thread-pull-requests';
import type { WorkingThread } from '../chats/working-threads-card';
import { NoticeHost, NoticeHostProvider } from '../components/action-notice';
import {
  ATTENTION_CHIP_CLASS,
  ATTENTION_CHIP_HOVER_CLASS,
} from '../components/attention-chip';
import { pushEscapeLayer } from '../components/ui/escape-layers';
import type * as componentsUiSelectModule from '../components/ui/select';
import type * as daemonApiModule from '../daemon-api';
import type { DaemonClient, RunStatusEvent } from '../daemon-client';
import { CommandCenter } from './CommandCenter';
import type { GraphViewProps } from './graph-view';
import { CORNER_Z } from './layers';
import { ThreadCard } from './thread-card';
import type { ThreadCardChatProps } from './thread-card-chat';
import type * as useOpenRequestsModule from './use-open-requests';

const { probes, fakes } = vi.hoisted(() => {
  const unset: unknown = null;
  return {
    probes: {
      graph: null as GraphViewProps | null,
      dock: null as {
        onOpenThread: (runId: string) => void;
        workingThreads: readonly WorkingThread[];
        managerNotices?: unknown;
      } | null,
    },
    fakes: {
      board: unset,
      timeline: unset,
      requests: unset,
      projects: unset,
      sources: unset,
      capabilities: unset,
      managerChoice: unset,
      pullRequests: unset,
      apis: unset,
      managerNotices: unset,
      noticeStore: unset,
    },
  };
});

vi.mock('./use-command-center-board', () => ({
  useCommandCenterBoard: () => fakes.board,
}));
vi.mock('./use-command-center-timeline', () => ({
  useCommandCenterTimeline: () => fakes.timeline,
}));
vi.mock('./use-open-requests', async (importOriginal) => ({
  ...(await importOriginal<typeof useOpenRequestsModule>()),
  useOpenRequests: () => fakes.requests,
}));
vi.mock('../chats/use-waiting-items', () => ({
  useWaitingItems: () => null,
}));
vi.mock('../chats/use-settings-notices', () => ({
  useSettingsNotices: () => fakes.noticeStore,
}));
vi.mock('../projects/use-projects', () => ({
  useProjects: () => fakes.projects,
}));
vi.mock('../projects/use-run-config-sources', () => ({
  useRunConfigSources: () => fakes.sources,
}));
vi.mock('../use-capabilities', () => ({
  useSharedCapabilities: () => fakes.capabilities,
}));
vi.mock('./use-manager-choice', () => ({
  useManagerChoice: () => fakes.managerChoice,
}));
vi.mock('../chats/use-thread-pull-requests', async (importOriginal) => ({
  ...(await importOriginal<typeof chatsUseThreadPullRequestsModule>()),
  useThreadPullRequests: () => fakes.pullRequests,
}));
vi.mock('../chats/use-manager-notices', () => ({
  useManagerNotices: () => fakes.managerNotices,
}));
vi.mock('../daemon-api', async (importOriginal) => ({
  ...(await importOriginal<typeof daemonApiModule>()),
  createDaemonApis: () => fakes.apis,
}));
vi.mock('./graph-view', () => ({
  GraphView: (props: GraphViewProps) => {
    probes.graph = props;
    return (
      <div data-slot="stub-graph">
        {props.threads.map((thread) => (
          <ThreadCard
            key={thread.id}
            {...thread.view}
            onOpenInChats={() => undefined}
          />
        ))}
      </div>
    );
  },
}));
vi.mock('./thread-card-chat', () => ({
  ThreadCardChat: (props: ThreadCardChatProps) => (
    <div data-slot="stub-thread-card-chat" data-run={props.runId} />
  ),
}));
vi.mock('./manager-dock', () => ({
  ManagerDock: (props: {
    onOpenThread: (runId: string) => void;
    workingThreads: readonly WorkingThread[];
  }) => {
    probes.dock = props;
    return (
      <div data-slot="stub-manager-dock">
        <button
          type="button"
          data-slot="stub-open-chat"
          onClick={() => props.onOpenThread('run-b')}>
          Open chat
        </button>
        {props.workingThreads.map((thread) => (
          <button
            key={thread.runId}
            type="button"
            data-slot="stub-working-thread"
            data-run={thread.runId}
            onClick={() => props.onOpenThread(thread.runId)}>
            Open working thread
          </button>
        ))}
      </div>
    );
  },
}));
vi.mock('./thread-card-chat', () => ({
  ThreadCardChat: (props: ThreadCardChatProps) => (
    <div data-slot="stub-thread-chat" data-run={props.runId}>
      <button
        type="button"
        data-slot="stub-thread-link"
        onClick={() => props.onOpenThread('run-a')}>
        Link to run-a
      </button>
    </div>
  ),
}));
vi.mock('../components/ui/select', async (importOriginal) => ({
  ...(await importOriginal<typeof componentsUiSelectModule>()),
  Select: ({
    groups,
    value,
    onValueChange,
  }: {
    groups: {
      items: {
        value: string;
        label: string;
        hint?: string;
        icon?: React.ReactNode;
      }[];
    }[];
    value: string;
    onValueChange: (next: string) => void;
  }) => (
    <div data-slot="stub-select" data-current={value}>
      {groups
        .flatMap((group) => group.items)
        .map((item) => (
          <button
            key={item.value}
            type="button"
            data-value={item.value}
            data-hint={item.hint}
            onClick={() => onValueChange(item.value)}>
            {item.icon}
            {item.label}
          </button>
        ))}
    </div>
  ),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const onOpenThread = vi.fn();
const NOW_ISO = new Date().toISOString();

function cardOf(
  runId: string,
  projectId: string,
  column: 'idle' | 'done' | 'working' | 'waiting' = 'idle',
  createdAt = NOW_ISO,
  finishKey: string | null = column === 'done' ? `fk-${runId}` : null,
): unknown {
  return {
    run: {
      id: runId,
      title: `Thread ${runId}`,
      createdAt,
      lastActivityAt: NOW_ISO,
      status: column === 'working' ? 'running' : 'completed',
      awaiting: null,
      teamId: null,
      agentKind: 'claude',
      project: { id: projectId, name: projectId },
      pullRequests: [],
    },
    column,
    contact: { lastAt: null, awaitingReply: false },
    task: null,
    note: null,
    activity: null,
    report: null,
    finishKey,
  };
}

function boardOf(cards: unknown[]): unknown {
  return {
    cards,
    manager: {
      id: 'manager-run',
      agentKind: 'claude',
      status: 'completed',
      model: 'opus',
      createdAt: NOW_ISO,
      lastActivityAt: NOW_ISO,
    },
    pulses: [],
    pendingStarts: 0,
    error: null,
    reloading: false,
    reload: vi.fn(),
    retry: vi.fn(),
    dismissError: vi.fn(),
  };
}

function managerNoticesOf(unresolved: number) {
  return {
    notices: new Map(),
    read: true,
    doneDismissedThrough: new Map(),
    doneDismissedFinish: new Map(),
    doneDismissedAt: new Map(),
    unresolved,
    dismiss: vi.fn(),
    dismissDone: vi.fn(),
  };
}

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  localStorage.clear();
  onOpenThread.mockClear();
  probes.graph = null;
  probes.dock = null;
  fakes.board = boardOf([cardOf('run-a', 'p1'), cardOf('run-b', 'p2')]);
  fakes.timeline = {
    events: [],
    loadingOlder: false,
    answered: true,
    error: null,
    hasMore: false,
    loadOlder: vi.fn(),
    retry: vi.fn(),
  };
  fakes.requests = { requests: [], error: null, answer: vi.fn() };
  fakes.projects = {
    projects: [
      { id: 'p1', name: 'Billing' },
      { id: 'p2', name: 'Cache' },
    ],
  };
  fakes.sources = {
    cliDetections: [],
    approvalCapabilityFor: () => null,
    recentConfigDirs: [],
    configProfiles: [],
  };
  fakes.capabilities = { capabilities: [], loading: false };
  fakes.managerChoice = { choice: { kind: 'claude' }, pick: vi.fn() };
  fakes.pullRequests = { byKey: new Map() };
  fakes.apis = { teams: { listTeams: () => Promise.resolve([]) } };
  fakes.managerNotices = managerNoticesOf(0);
  fakes.noticeStore = { notices: new Map() };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  localStorage.clear();
});

async function settle(): Promise<void> {
  for (let round = 0; round < 10; round += 1) {
    await act(async () => {
      if (vi.isFakeTimers()) {
        await vi.advanceTimersByTimeAsync(0);
        return;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
  }
}

interface PageOptions {
  active?: boolean;
  phoneHomeSignal?: number;
  client?: DaemonClient;
}

function drawPage(options: PageOptions = {}): void {
  act(() => {
    root.render(
      <NoticeHostProvider>
        <NoticeHost />
        <CommandCenter
          handle={{} as DaemonHandle}
          client={options.client ?? ({} as DaemonClient)}
          active={options.active ?? true}
          phoneHomeSignal={options.phoneHomeSignal}
          onOpenThread={onOpenThread}
        />
      </NoticeHostProvider>,
    );
  });
}

async function renderPage(options: PageOptions = {}): Promise<void> {
  drawPage(options);
  await settle();
}

function pressOption(value: string): void {
  act(() => {
    container
      .querySelector<HTMLButtonElement>(`[data-value="${value}"]`)!
      .click();
  });
}

function buttonNamed(text: string): HTMLButtonElement {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent === text,
  )!;
}

describe('CommandCenter — the identities a card’s chat heads threads with', () => {
  const identitiesOfCardChat = (): ThreadCardChatProps['threadIdentities'] =>
    (
      probes.graph!.renderCardChat(
        'run-a',
      ) as React.ReactElement<ThreadCardChatProps>
    ).props.threadIdentities;

  it('hands the same identities object across a board update that names every thread the same way, and a new one once a title changes', async () => {
    await renderPage();
    const first = identitiesOfCardChat();

    fakes.board = boardOf([cardOf('run-a', 'p1'), cardOf('run-b', 'p2')]);
    await renderPage();
    expect(identitiesOfCardChat()).toBe(first);

    const renamed = cardOf('run-b', 'p2') as { run: { title: string } };
    renamed.run.title = 'Renamed thread';
    fakes.board = boardOf([cardOf('run-a', 'p1'), renamed]);
    await renderPage();
    const next = identitiesOfCardChat();
    expect(next).not.toBe(first);
    expect(next.get('run-b')?.title).toBe('Renamed thread');
  });
});

describe('CommandCenter — what a board answer hands the manager', () => {
  it('hands the manager the same roster, identities and reports across a board answer that reads the same', async () => {
    const handed = (): Record<string, unknown> => ({
      ...(probes.dock as unknown as Record<string, unknown>),
    });
    await renderPage();
    const first = handed();

    fakes.board = boardOf([cardOf('run-a', 'p1'), cardOf('run-b', 'p2')]);
    await renderPage();
    const next = handed();

    expect(next.shelfRoster).toBe(first.shelfRoster);
    expect(next.threadIdentities).toBe(first.threadIdentities);
    expect(next.threadReports).toBe(first.threadReports);
    expect(next.managerNotices).toBe(first.managerNotices);
  });
});

describe('CommandCenter — the manager node’s state', () => {
  const withManager = (over: Record<string, unknown>): unknown => {
    const board = boardOf([cardOf('run-a', 'p1')]) as {
      manager: Record<string, unknown>;
    };
    board.manager = { ...board.manager, ...over };
    return board;
  };
  const managerStatus = () => probes.graph!.manager!.status;

  it('reads monitors and background commands the manager left running off its run row, and Idle again once they end', async () => {
    fakes.board = withManager({ monitorsOpen: 2 });
    await renderPage();
    expect(managerStatus()).toEqual({
      state: 'waiting',
      kind: 'monitoring',
      text: 'On 2 monitors',
    });

    fakes.board = withManager({ shellsOpen: 1 });
    await renderPage();
    expect(managerStatus().kind).toBe('held');
    expect(managerStatus().text).toBe('Waiting on a command');

    fakes.board = withManager({ monitorsOpen: 0, shellsOpen: 0 });
    await renderPage();
    expect(managerStatus()).toEqual({
      state: 'idle',
      kind: null,
      text: 'Idle',
    });
  });

  it('marks the chat button working only while a manager turn runs, not while it waits on a monitor', async () => {
    const workingDot = () =>
      container.querySelector('[data-slot="command-center-chat-working"]');
    fakes.board = withManager({ status: 'running' });
    await renderPage();
    expect(managerStatus().state).toBe('working');
    expect(workingDot()).not.toBeNull();

    fakes.board = withManager({ monitorsOpen: 1 });
    await renderPage();
    expect(workingDot()).toBeNull();
  });
});

describe('CommandCenter — showing a thread on the canvas', () => {
  it('shows a thread linked from a card as a card on the canvas, and brings it into view', async () => {
    await renderPage();
    expect(probes.graph!.openCards).toEqual([]);

    act(() => {
      (
        probes.graph!.renderCardChat(
          'run-a',
        ) as React.ReactElement<ThreadCardChatProps>
      ).props.onOpenThread('run-b');
    });

    expect(probes.graph!.openCards.map((card) => card.runId)).toEqual([
      'run-b',
    ]);
    expect(probes.graph!.focus).toEqual({
      runId: 'run-b',
      seq: expect.any(Number),
    });
    expect(onOpenThread).not.toHaveBeenCalled();
  });

  it('draws the graph with no view switch, and opens the manager’s chat in a window from the chat button', async () => {
    await renderPage();
    expect(probes.graph).not.toBeNull();
    expect(container.querySelector('[aria-label="View"]')).toBeNull();
    const chat = container.querySelector<HTMLElement>(
      '[data-slot="command-center-chat-bounds"]',
    )!;
    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-slot="command-center-chat-toggle"]',
    )!;
    expect(chat.hidden).toBe(true);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(probes.dock).not.toBeNull();

    clickOn(toggle);
    expect(chat.hidden).toBe(false);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    clickOn(container.querySelector('[data-slot="command-center-chat-close"]'));
    expect(chat.hidden).toBe(true);
  });

  it('opens the manager’s chat window when the manager’s own thread is shown', async () => {
    await renderPage();
    act(() => {
      probes.dock!.onOpenThread('manager-run');
    });
    expect(
      container.querySelector<HTMLElement>(
        '[data-slot="command-center-chat-bounds"]',
      )!.hidden,
    ).toBe(false);
    expect(probes.graph!.openCards).toEqual([]);
  });

  it('moves the project filter to the thread’s project when another project is picked', async () => {
    await renderPage();
    pressOption('p1');
    expect(probes.graph!.threads.map((thread) => thread.id)).toEqual(['run-a']);

    act(() => {
      probes.dock!.onOpenThread('run-b');
    });

    expect(probes.graph!.threads.map((thread) => thread.id)).toEqual(['run-b']);
    expect(
      container
        .querySelector('[data-slot="stub-select"]')!
        .getAttribute('data-current'),
    ).toBe('p2');
  });

  it('lists each project with its colour dot and thread count, and offers No project for the threads of none', async () => {
    const loose = cardOf('run-c', 'p1') as { run: { project: unknown } };
    loose.run.project = null;
    fakes.board = boardOf([
      cardOf('run-a', 'p1'),
      cardOf('run-a2', 'p1'),
      cardOf('run-b', 'p2'),
      loose,
    ]);
    await renderPage();

    const option = (value: string): HTMLButtonElement =>
      container.querySelector<HTMLButtonElement>(`[data-value="${value}"]`)!;
    expect(option('p1').dataset.hint).toBe('2');
    expect(option('p2').dataset.hint).toBe('1');
    expect(option('__none__').textContent).toBe('No project');
    expect(option('__none__').dataset.hint).toBe('1');
    expect(option('p1').querySelector('[data-color]')).not.toBeNull();

    pressOption('__none__');

    expect(probes.graph!.threads.map((thread) => thread.id)).toEqual(['run-c']);
  });

  it('offers no No project entry while every thread has a project', async () => {
    await renderPage();

    expect(container.querySelector('[data-value="__none__"]')).toBeNull();
  });

  it('tells a thread no longer on the board, and takes it to Chats only when its Open in Chats is pressed', async () => {
    await renderPage();

    act(() => {
      probes.dock!.onOpenThread('run-gone');
    });

    expect(probes.graph!.openCards).toEqual([]);
    expect(container.textContent).toContain(
      'This thread is no longer on the board',
    );
    expect(onOpenThread).not.toHaveBeenCalled();

    act(() => {
      buttonNamed('Open in Chats').click();
    });

    expect(onOpenThread).toHaveBeenCalledTimes(1);
    expect(onOpenThread).toHaveBeenCalledWith('run-gone');
  });

  it('takes a thread to Chats only from the graph’s Open in Chats, never when a thread is shown', async () => {
    await renderPage();
    act(() => {
      probes.dock!.onOpenThread('run-b');
    });
    expect(onOpenThread).not.toHaveBeenCalled();

    act(() => {
      probes.graph!.onOpenInChats('run-a');
    });

    expect(onOpenThread).toHaveBeenCalledTimes(1);
    expect(onOpenThread).toHaveBeenCalledWith('run-a');
  });

  it('opens and shuts a card from the graph’s toggle, without going to Chats', async () => {
    await renderPage();

    act(() => {
      probes.graph!.onToggleCard('run-a');
    });
    expect(probes.graph!.openCards.map((card) => card.runId)).toEqual([
      'run-a',
    ]);

    act(() => {
      probes.graph!.onToggleCard('run-a');
    });
    expect(probes.graph!.openCards).toEqual([]);
    expect(onOpenThread).not.toHaveBeenCalled();
  });
});

describe('CommandCenter — a thread opened from the manager’s window', () => {
  const managerWindow = (): HTMLElement =>
    container.querySelector<HTMLElement>('[data-slot="command-center-chat"]')!;

  async function openManager(): Promise<void> {
    await renderPage();
    clickOn(
      container.querySelector('[data-slot="command-center-chat-toggle"]'),
    );
  }

  const twWindowOf = (runId: string): HTMLElement | null =>
    container.querySelector<HTMLElement>(
      '[data-slot="command-center-thread-window"][aria-label="Thread ' +
        runId +
        '"]',
    );
  const twCount = (): number =>
    container.querySelectorAll('[data-slot="command-center-thread-window"]')
      .length;
  const twLayer = (runId: string): string =>
    twWindowOf(runId)!.parentElement!.style.zIndex;
  const twHead = (runId: string): HTMLElement =>
    twWindowOf(runId)!.querySelector<HTMLElement>(
      '[data-slot="command-center-thread-window-head"]',
    )!;
  const twOpenCards = (): string[] =>
    probes.graph!.openCards.map((card) => card.runId);
  const twOpenInManager = (): void => {
    clickOn(container.querySelector('[data-slot="stub-open-chat"]'));
  };

  it('draws a card opened on the graph as a card, with no thread window', async () => {
    await openManager();
    act(() => {
      probes.graph!.onToggleCard('run-b');
    });
    expect(twOpenCards()).toEqual(['run-b']);
    expect(twCount()).toBe(0);
  });

  it('opens a thread from the manager’s window in a thread window over it, not as a card on the graph', async () => {
    await openManager();
    twOpenInManager();
    expect(twOpenCards()).toEqual([]);
    expect(twCount()).toBe(1);
    expect(twLayer('run-b')).toBe('35');
  });

  it('opens over a maximised manager window, and keeps the window through a press in the manager and its reopening', async () => {
    await openManager();
    clickOn(
      container.querySelector('[data-slot="command-center-chat-maximise"]'),
    );
    twOpenInManager();
    act(() => {
      container
        .querySelector('[data-slot="stub-manager-dock"]')!
        .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
    clickOn(
      container.querySelector('[data-slot="command-center-chat-toggle"]'),
    );
    clickOn(
      container.querySelector('[data-slot="command-center-chat-toggle"]'),
    );
    expect(twCount()).toBe(1);
    expect(managerWindow().hidden).toBe(false);
    expect(managerWindow().dataset.state).toBe('maximised');
  });

  it('keeps a thread in one place: its window closes when it opens on the graph, and its card closes when it opens in the window', async () => {
    await openManager();
    twOpenInManager();
    act(() => {
      probes.graph!.onToggleCard('run-b');
    });
    expect(twCount()).toBe(0);
    expect(twOpenCards()).toEqual(['run-b']);

    twOpenInManager();
    expect(twOpenCards()).toEqual([]);
    expect(twCount()).toBe(1);
  });

  it('closes on Escape and gives the keyboard back to the control that opened it', async () => {
    await openManager();
    const opener = container.querySelector<HTMLButtonElement>(
      '[data-slot="stub-open-chat"]',
    )!;
    act(() => {
      opener.focus();
    });
    clickOn(opener);
    act(() => {
      opener.blur();
    });
    act(() => {
      twWindowOf('run-b')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(twCount()).toBe(0);
    expect(document.activeElement).toBe(opener);
  });

  const managerShown = (): boolean =>
    !container.querySelector<HTMLElement>(
      '[data-slot="command-center-chat-bounds"]',
    )!.hidden;
  const escapeAt = (target: Element): void => {
    act(() => {
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
  };

  it('closes the window opened from the maximised manager on Escape pressed right after, leaving the manager open', async () => {
    await openManager();
    clickOn(
      container.querySelector('[data-slot="command-center-chat-maximise"]'),
    );
    const opener = container.querySelector<HTMLButtonElement>(
      '[data-slot="stub-open-chat"]',
    )!;
    act(() => {
      opener.focus();
    });
    clickOn(opener);
    expect(twCount()).toBe(1);

    escapeAt(opener);
    expect(twCount()).toBe(0);
    expect(managerShown()).toBe(true);
    expect(document.activeElement).toBe(opener);
  });

  it('closes the front thread window on Escape pressed in the manager, and the manager only once no thread window is open', async () => {
    await openManager();
    act(() => {
      probes.dock!.onOpenThread('run-a');
    });
    act(() => {
      probes.dock!.onOpenThread('run-b');
    });
    const dock = container.querySelector('[data-slot="stub-manager-dock"]')!;

    escapeAt(dock);
    expect(twWindowOf('run-b')).toBeNull();
    expect(twWindowOf('run-a')).not.toBeNull();
    expect(managerShown()).toBe(true);

    escapeAt(dock);
    expect(twCount()).toBe(0);
    expect(managerShown()).toBe(true);

    escapeAt(dock);
    expect(managerShown()).toBe(false);
  });

  it('closes the front window on Escape with the keyboard nowhere, as after a press on a window’s empty part', async () => {
    await openManager();
    act(() => {
      probes.dock!.onOpenThread('run-a');
    });
    act(() => {
      probes.dock!.onOpenThread('run-b');
    });
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });

    escapeAt(document.body);
    expect(twWindowOf('run-b')).toBeNull();
    expect(twWindowOf('run-a')).not.toBeNull();

    escapeAt(document.body);
    expect(twCount()).toBe(0);
    expect(managerShown()).toBe(true);

    escapeAt(document.body);
    expect(managerShown()).toBe(false);
  });

  it('closes the window on Escape with the keyboard on the app’s content a dialog handed it to', async () => {
    await openManager();
    const home = document.createElement('main');
    home.setAttribute('data-focus-home', '');
    document.body.append(home);
    try {
      escapeAt(home);
    } finally {
      home.remove();
    }
    expect(managerShown()).toBe(false);
  });

  it('leaves an Escape with the keyboard nowhere to an open overlay', async () => {
    await openManager();
    twOpenInManager();
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    const release = pushEscapeLayer({ close: () => undefined });
    try {
      escapeAt(document.body);
    } finally {
      release();
    }
    expect(twCount()).toBe(1);
    expect(managerShown()).toBe(true);
  });

  it('closes the manager from its Close control while thread windows are open', async () => {
    await openManager();
    twOpenInManager();
    clickOn(container.querySelector('[data-slot="command-center-chat-close"]'));
    expect(managerShown()).toBe(false);
    expect(twCount()).toBe(1);
  });

  it('closes from its Close control, which is the last of its head’s controls, with no up-chevron', async () => {
    await openManager();
    twOpenInManager();
    const slots = [...twHead('run-b').querySelectorAll('button')].map(
      (button) => button.dataset.slot,
    );
    expect(slots.at(-1)).toBe('command-center-thread-window-close');
    expect(slots.at(-2)).toBe('command-center-thread-window-maximise');
    expect(slots.indexOf('thread-head-open-in-chats')).toBeLessThan(
      slots.indexOf('command-center-thread-window-maximise'),
    );
    expect(
      twHead('run-b').querySelector('[data-slot="thread-head-hide-chat"]'),
    ).toBeNull();
    expect(
      twHead('run-b')
        .querySelector('[data-slot="command-center-thread-window-close"]')!
        .getAttribute('title'),
    ).toBe('Close');

    clickOn(
      twHead('run-b').querySelector(
        '[data-slot="command-center-thread-window-close"]',
      ),
    );
    expect(twCount()).toBe(0);
  });

  it('opens each further thread as a window in front of the earlier ones, and a press brings a window to the front', async () => {
    await openManager();
    act(() => {
      probes.dock!.onOpenThread('run-a');
    });
    act(() => {
      probes.dock!.onOpenThread('run-b');
    });
    expect(twCount()).toBe(2);
    expect(twLayer('run-b')).toBe('36');
    expect(twLayer('run-a')).toBe('35');

    act(() => {
      twWindowOf('run-a')!.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true }),
      );
    });
    expect(twLayer('run-a')).toBe('36');
    expect(twLayer('run-b')).toBe('35');
    expect(
      [
        ...container.querySelectorAll<HTMLElement>(
          '[data-slot="command-center-thread-window"]',
        ),
      ].map((window) => window.getAttribute('aria-label')),
    ).toEqual(['Thread run-a', 'Thread run-b']);
  });

  it('brings an open thread’s window to the front instead of opening a second one', async () => {
    await openManager();
    act(() => {
      probes.dock!.onOpenThread('run-a');
    });
    act(() => {
      probes.dock!.onOpenThread('run-b');
    });
    act(() => {
      probes.dock!.onOpenThread('run-a');
    });
    expect(twCount()).toBe(2);
    expect(twLayer('run-a')).toBe('36');
    expect(twLayer('run-b')).toBe('35');
  });

  it('opens a thread linked from inside a thread window in a window of its own', async () => {
    await openManager();
    twOpenInManager();
    clickOn(container.querySelector('[data-slot="stub-thread-link"]'));
    expect(twOpenCards()).toEqual([]);
    expect(twCount()).toBe(2);
    expect(twWindowOf('run-a')).not.toBeNull();
  });

  it('offers Reset size only while a window’s place is remembered, and pressing it forgets the place', async () => {
    localStorage.setItem(
      'commandCenter.threadWindowRect',
      JSON.stringify({ x: 40, y: 40, width: 600, height: 420 }),
    );
    await openManager();
    twOpenInManager();
    const reset = twHead('run-b').querySelector<HTMLElement>(
      '[data-slot="thread-window-reset-size"]',
    );
    expect(reset).not.toBeNull();
    clickOn(reset);
    expect(localStorage.getItem('commandCenter.threadWindowRect')).toBeNull();
    expect(
      twHead('run-b').querySelector('[data-slot="thread-window-reset-size"]'),
    ).toBeNull();
  });

  it('draws no Reset size on a window opened with no place remembered', async () => {
    await openManager();
    twOpenInManager();
    expect(
      twHead('run-b').querySelector('[data-slot="thread-window-reset-size"]'),
    ).toBeNull();
  });

  it('keeps the first opener when an open window is shown again, and leaves an open card where it stood', async () => {
    await openManager();
    const opener = container.querySelector<HTMLButtonElement>(
      '[data-slot="stub-open-chat"]',
    )!;
    act(() => {
      opener.focus();
    });
    clickOn(opener);
    act(() => {
      opener.blur();
      probes.graph!.onToggleCard('run-a');
      probes.dock!.onOpenThread('run-b');
    });
    expect(twCount()).toBe(1);

    clickOn(
      twHead('run-b').querySelector(
        '[data-slot="command-center-thread-window-close"]',
      ),
    );

    expect(document.activeElement).toBe(opener);
    expect(twOpenCards()).toEqual(['run-a']);
  });

  function outsideButton(): HTMLButtonElement {
    const button = document.createElement('button');
    document.body.appendChild(button);
    outsideButtons.push(button);
    return button;
  }
  const outsideButtons: HTMLButtonElement[] = [];
  afterEach(() => {
    for (const button of outsideButtons.splice(0)) {
      button.remove();
    }
  });

  it('moves no focus on close when the control that opened the window is gone', async () => {
    await openManager();
    const outside = outsideButton();
    act(() => {
      outside.focus();
      probes.dock!.onOpenThread('run-b');
    });
    outside.remove();
    const other = outsideButton();
    act(() => {
      other.focus();
    });
    clickOn(
      twHead('run-b').querySelector(
        '[data-slot="command-center-thread-window-close"]',
      ),
    );
    expect(document.activeElement).toBe(other);
  });

  it('moves no focus on close when the card was opened from its node', async () => {
    await openManager();
    const other = outsideButton();
    act(() => {
      other.focus();
      probes.graph!.onToggleCard('run-a');
    });
    expect(twOpenCards()).toEqual(['run-a']);
    const elsewhere = outsideButton();
    act(() => {
      elsewhere.focus();
      probes.graph!.onCloseCard('run-a');
    });
    expect(document.activeElement).toBe(elsewhere);
  });

  it('shows a thread opened from the manager’s window as the card on a phone, with no thread window', async () => {
    stubMatchMedia(true);
    await renderPage();
    act(() => {
      probes.dock!.onOpenThread('run-b');
    });
    expect(twOpenCards()).toEqual(['run-b']);
    expect(twCount()).toBe(0);
  });

  it('keeps a card opened on the graph under the manager’s window when the window opens, or its own thread is shown', async () => {
    await renderPage();
    act(() => {
      probes.graph!.onToggleCard('run-a');
    });
    clickOn(
      container.querySelector('[data-slot="command-center-chat-toggle"]'),
    );
    act(() => {
      probes.dock!.onOpenThread('manager-run');
    });
    expect(twOpenCards()).toEqual(['run-a']);
    expect(twCount()).toBe(0);
  });
});

describe('CommandCenter — the phone sidebar and the focus', () => {
  it('closes the open Timeline when a thread is shown on a phone', async () => {
    stubMatchMedia(true);
    await renderPage();
    act(() => {
      timelineToggle().click();
    });
    expect(
      container.querySelector('[data-slot="command-center-sidebar"]'),
    ).not.toBeNull();

    act(() => {
      probes.dock!.onOpenThread('run-b');
    });

    expect(
      container.querySelector('[data-slot="command-center-sidebar"]'),
    ).toBeNull();
  });

  it('shows the thread’s card instead of a popover when Reply is pressed on a phone', async () => {
    stubMatchMedia(true);
    fakes.requests = {
      requests: [
        openRequestOf('run-a', 'item-7', 'How should the export retry?'),
      ],
      error: null,
      answer: vi.fn(),
    };
    timelineWith([questionEventOf('run-a', 'item-7', 'Billing export')]);
    await renderPage();
    clickOn(timelineToggle());

    clickOn(replyButton());

    expect(answerPopover()).toBeNull();
    expect(
      container.querySelector('[data-slot="command-center-sidebar"]'),
    ).toBeNull();
    expect(probes.graph!.openCards.map((card) => card.runId)).toEqual([
      'run-a',
    ]);
  });

  it('keeps an open sidebar when a thread is shown on a wide screen', async () => {
    stubMatchMedia(false);
    await renderPage();
    act(() => {
      timelineToggle().click();
    });

    act(() => {
      probes.dock!.onOpenThread('run-b');
    });

    expect(
      container.querySelector('[data-slot="command-center-sidebar"]'),
    ).not.toBeNull();
  });

  it('clears the focus once the graph has handled it, and a stale seq leaves it be', async () => {
    await renderPage();
    act(() => {
      probes.dock!.onOpenThread('run-b');
    });
    const focus = probes.graph!.focus!;
    expect(focus.runId).toBe('run-b');

    act(() => {
      probes.graph!.onFocused(focus.seq - 1);
    });
    expect(probes.graph!.focus).toEqual(focus);

    act(() => {
      probes.graph!.onFocused(focus.seq);
    });
    expect(probes.graph!.focus).toBeNull();
  });

  it('hands the graph a seq it has not handled for a thread shown after the last focus was cleared', async () => {
    await renderPage();
    act(() => {
      probes.dock!.onOpenThread('run-b');
    });
    const first = probes.graph!.focus!;
    act(() => {
      probes.graph!.onFocused(first.seq);
    });
    expect(probes.graph!.focus).toBeNull();

    act(() => {
      probes.dock!.onOpenThread('run-b');
    });

    const second = probes.graph!.focus!;
    expect(second.runId).toBe('run-b');
    expect(second.seq).toBeGreaterThan(first.seq);
  });
});

describe('CommandCenter — the Inbox gallery', () => {
  const needsToggle = (): HTMLButtonElement =>
    container.querySelector<HTMLButtonElement>(
      '[data-slot="command-center-needs-toggle"]',
    )!;
  const gallery = (): Element | null =>
    document.body.querySelector('[data-slot="attention-gallery"]');

  beforeEach(() => {
    fakes.board = boardOf([
      cardOf('run-a', 'p1'),
      cardOf('run-b', 'p2', 'done'),
    ]);
    fakes.requests = {
      requests: [
        openRequestOf('run-a', 'item-7', 'How should the export retry?'),
      ],
      error: null,
      answer: vi.fn(),
    };
  });

  it('runs a failed thread again from its card, shows a refusal in the gallery, and clears it on the next try', async () => {
    const failed = cardOf('run-f', 'p1') as { run: { status: string } };
    failed.run.status = 'failed';
    fakes.board = boardOf([failed]);
    fakes.requests = { requests: [], error: null, answer: vi.fn() };
    const retryChat = vi
      .fn()
      .mockRejectedValueOnce(new Error('the chat is busy'))
      .mockResolvedValueOnce(undefined);
    fakes.apis = {
      teams: { listTeams: () => Promise.resolve([]) },
      chats: { retryChat },
    };
    await renderPage();
    clickOn(needsToggle());
    const retry = (): HTMLButtonElement =>
      document.body.querySelector<HTMLButtonElement>(
        '[data-slot="inbox-card-retry"]',
      )!;

    clickOn(retry());
    await settle();

    expect(retryChat).toHaveBeenCalledWith({ runId: 'run-f' });
    expect(gallery()!.textContent).toContain('the chat is busy');

    clickOn(retry());
    await settle();

    expect(retryChat).toHaveBeenCalledTimes(2);
    expect(gallery()!.textContent).not.toContain('the chat is busy');
  });

  it('opens the gallery from the header button, with no sidebar list', async () => {
    await renderPage();
    expect(gallery()).toBeNull();

    clickOn(needsToggle());

    expect(gallery()).not.toBeNull();
    expect(
      document.body.querySelector('[data-slot="command-center-needs-you"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-slot="command-center-sidebar"]'),
    ).toBeNull();
    expect(
      [
        ...document.body.querySelectorAll<HTMLElement>(
          '[data-slot="attention-card"]',
        ),
      ].map((card) => card.dataset.kind),
    ).toEqual(['question', 'finished']);
    expect(needsToggle().textContent).toContain('Inbox');
    expect(
      document.body.querySelector('[data-slot="attention-gallery-title"]')
        ?.textContent,
    ).toContain('Inbox');
  });

  it('names the narrow button Inbox with its count', async () => {
    stubMatchMedia(true);
    await renderPage();

    expect(needsToggle().getAttribute('aria-label')).toBe('Inbox, 2');
  });

  it('keeps a finished thread in the gallery only, handing the manager chat no list of finished threads', async () => {
    await renderPage();

    expect(needsToggle().title).toContain('1 finished');
    expect(Object.keys(probes.dock ?? {})).not.toContain('finishedThreads');
  });

  it('badges the button with every waiting card and splits it in the tooltip', async () => {
    await renderPage();

    expect(
      container.querySelector('[data-slot="command-center-needs-count"]')
        ?.textContent,
    ).toBe('2');
    expect(needsToggle().title).toBe('In your inbox: 1 question · 1 finished');
    expect(
      ATTENTION_CHIP_CLASS.split(' ').every((name) =>
        needsToggle().classList.contains(name),
      ),
    ).toBe(true);
    expect(
      [...needsToggle().classList].filter((name) =>
        /(^|:|is-)hover:bg-/.test(name),
      ),
    ).toEqual([ATTENTION_CHIP_HOVER_CLASS]);
  });

  it('drops the badge once the only finished card is dismissed and nothing else waits', async () => {
    fakes.requests = { requests: [], error: null, answer: vi.fn() };
    fakes.managerNotices = {
      ...managerNoticesOf(0),
      doneDismissedFinish: new Map([['run-b', 'fk-run-b']]),
    };
    await renderPage();

    expect(
      container.querySelector('[data-slot="command-center-needs-count"]'),
    ).toBeNull();
    expect(needsToggle().title).toBe('Your inbox is empty');
    expect(needsToggle().classList.contains('bg-attention-soft')).toBe(false);
    clickOn(needsToggle());
    expect(
      document.body.querySelector('[data-slot="attention-gallery-empty"]')
        ?.textContent,
    ).toContain('All caught up');
  });

  it("dismisses a finished card through the manager's Done dismissals, naming the finish it shows", async () => {
    const notices = managerNoticesOf(0);
    fakes.managerNotices = notices;
    await renderPage();
    clickOn(needsToggle());

    clickOn(
      document.body.querySelector(
        '[data-slot="attention-card"][data-kind="finished"] [data-slot="inbox-card-dismiss"]',
      ),
    );

    expect(notices.dismissDone).toHaveBeenCalledWith('run-b', null, 'fk-run-b');
  });

  it('closes the gallery and shows the thread from a card’s Open chat in the chat window, drawing no card on the canvas', async () => {
    await renderPage();
    clickOn(needsToggle());

    clickOn(
      document.body.querySelector(
        '[data-slot="attention-card"][data-kind="finished"] [data-slot="inbox-card-open-chat"]',
      ),
    );

    expect(gallery()).toBeNull();
    expect(probes.graph!.openCards).toEqual([]);
    expect(
      container.querySelector(
        '[data-slot="command-center-thread-window"][aria-label="Thread run-b"]',
      ),
    ).not.toBeNull();
  });

  it('still opens the Timeline', async () => {
    await renderPage();

    clickOn(timelineToggle());

    expect(
      container.querySelector('[data-slot="command-center-sidebar"]')
        ?.textContent,
    ).toContain('Timeline');
  });
});

describe('CommandCenter — where an Inbox card takes its thread', () => {
  const needsToggle = (): HTMLButtonElement =>
    container.querySelector<HTMLButtonElement>(
      '[data-slot="command-center-needs-toggle"]',
    )!;
  const gallery = (): Element | null =>
    document.body.querySelector('[data-slot="attention-gallery"]');
  const finishedCard = (): ParentNode =>
    document.body.querySelector(
      '[data-slot="attention-card"][data-kind="finished"]',
    )!;
  const questionCard = (): ParentNode =>
    document.body.querySelector(
      '[data-slot="attention-card"][data-kind="question"]',
    )!;
  const press = (card: ParentNode, slot: string): void =>
    clickOn(card.querySelector(`[data-slot="${slot}"]`));
  const popOutFrom = async (
    card: ParentNode,
    cardSlot: string,
  ): Promise<void> => {
    clickOn(card.querySelector(`[data-slot="${cardSlot}-new-popup"]`));
  };
  const twWindowOf = (runId: string): HTMLElement | null =>
    container.querySelector<HTMLElement>(
      '[data-slot="command-center-thread-window"][aria-label="Thread ' +
        runId +
        '"]',
    );
  const twTitles = (): (string | null)[] =>
    [
      ...container.querySelectorAll<HTMLElement>(
        '[data-slot="command-center-thread-window"]',
      ),
    ].map((window) => window.getAttribute('aria-label'));
  const twZ = (runId: string): number =>
    Number(
      twWindowOf(runId)!.closest<HTMLElement>(
        '[data-slot="command-center-thread-window-bounds"]',
      )!.style.zIndex,
    );

  beforeEach(() => {
    fakes.board = boardOf([
      cardOf('run-a', 'p1'),
      cardOf('run-b', 'p2', 'done'),
    ]);
    fakes.requests = {
      requests: [
        openRequestOf('run-a', 'item-7', 'How should the export retry?'),
      ],
      error: null,
      answer: vi.fn(),
    };
  });

  it('goes to the thread’s page from a finished card, closing the gallery and opening no card on the canvas', async () => {
    await renderPage();
    clickOn(needsToggle());

    press(finishedCard(), 'inbox-card-go');

    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith('run-b');
    expect(gallery()).toBeNull();
    expect(probes.graph!.openCards).toEqual([]);
    expect(twTitles()).toEqual([]);
  });

  it('goes to the thread’s page from a question card, closing the gallery and opening no card on the canvas', async () => {
    await renderPage();
    clickOn(needsToggle());

    press(questionCard(), 'attention-request-go');

    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith('run-a');
    expect(gallery()).toBeNull();
    expect(probes.graph!.openCards).toEqual([]);
    expect(twTitles()).toEqual([]);
  });

  it('opens the thread’s chat in one window, closing the gallery and drawing no card on the canvas', async () => {
    await renderPage();
    clickOn(needsToggle());
    expect(twTitles()).toEqual([]);

    press(finishedCard(), 'inbox-card-open-chat');

    expect(gallery()).toBeNull();
    expect(twTitles()).toEqual(['Thread run-b']);
    expect(probes.graph!.openCards).toEqual([]);
    expect(onOpenThread).not.toHaveBeenCalled();
  });

  it('shows a second thread’s chat in the same window, which takes that thread’s title', async () => {
    await renderPage();
    clickOn(needsToggle());
    press(finishedCard(), 'inbox-card-open-chat');
    clickOn(needsToggle());

    press(questionCard(), 'attention-request-open-chat');

    expect(twTitles()).toEqual(['Thread run-a']);
    expect(probes.graph!.openCards).toEqual([]);
  });

  it('opens New popup in a window of its own, beside the shared window', async () => {
    await renderPage();
    clickOn(needsToggle());
    press(finishedCard(), 'inbox-card-open-chat');
    clickOn(needsToggle());

    await popOutFrom(questionCard(), 'attention-request');

    expect(twTitles()).toEqual(['Thread run-b', 'Thread run-a']);
  });

  it('keeps one window for a thread popped out while it is in the shared window, and opens the next Open chat in a new shared window', async () => {
    await renderPage();
    clickOn(needsToggle());
    press(finishedCard(), 'inbox-card-open-chat');
    clickOn(needsToggle());
    await popOutFrom(finishedCard(), 'inbox-card');
    expect(twTitles()).toEqual(['Thread run-b']);

    clickOn(needsToggle());
    press(questionCard(), 'attention-request-open-chat');

    expect(twTitles()).toEqual(['Thread run-b', 'Thread run-a']);
  });

  it('brings a thread already in a window to the front when its Open chat or New popup is pressed', async () => {
    await renderPage();
    clickOn(needsToggle());
    await popOutFrom(questionCard(), 'attention-request');
    clickOn(needsToggle());
    await popOutFrom(finishedCard(), 'inbox-card');
    expect(twZ('run-b')).toBeGreaterThan(twZ('run-a'));

    clickOn(needsToggle());
    press(questionCard(), 'attention-request-open-chat');
    expect(twZ('run-a')).toBeGreaterThan(twZ('run-b'));

    clickOn(needsToggle());
    await popOutFrom(finishedCard(), 'inbox-card');
    expect(twZ('run-b')).toBeGreaterThan(twZ('run-a'));
    expect(twTitles()).toEqual(['Thread run-a', 'Thread run-b']);
  });

  it('on a phone, offers New popup nowhere, and keeps the finished card’s other presses behind its ⋯', async () => {
    stubMatchMedia(true);
    await renderPage();
    clickOn(needsToggle());

    const more = finishedCard().querySelector<HTMLElement>(
      '[data-slot="inbox-card-more"]',
    );
    expect(await rowMenuLabels(more!)).toEqual(['Dismiss', 'Archive']);
    expect(
      document.body.querySelector('[data-slot="inbox-card-new-popup"]'),
    ).toBeNull();
    expect(
      document.body.querySelector('[data-slot="attention-request-new-popup"]'),
    ).toBeNull();
    expect(
      document.body.querySelector('[data-slot="inbox-card-go"]'),
    ).not.toBeNull();
  });

  it('closes the ⋯ menu on Escape and leaves the Inbox open', async () => {
    stubMatchMedia(true);
    await renderPage();
    clickOn(needsToggle());
    clickOn(finishedCard().querySelector('[data-slot="inbox-card-more"]'));
    const menu = document.querySelector('[role="listbox"]');
    expect(menu).not.toBeNull();

    act(() => {
      menu!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });

    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(finishedCard()).toBeTruthy();
  });

  describe('replying from a finished card', () => {
    const type = (text: string): void => {
      const field = document.body.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Reply to Thread run-b"]',
      )!;
      act(() => {
        Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          'value',
        )!.set!.call(field, text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    const reply = async (): Promise<void> => {
      clickOn(needsToggle());
      press(finishedCard(), 'inbox-card-reply');
      type('Ship it, please');
      clickOn(
        document.body.querySelector('[aria-label="Send to Thread run-b"]'),
      );
      await settle();
    };

    it('sends the typed text to the chat and reloads the board', async () => {
      const sendChatMessage = vi.fn().mockResolvedValue({});
      fakes.apis = {
        teams: { listTeams: () => Promise.resolve([]) },
        chats: { sendChatMessage },
      };
      await renderPage();

      await reply();

      expect(sendChatMessage).toHaveBeenCalledExactlyOnceWith({
        runId: 'run-b',
        sendMessageDto: expect.objectContaining({ text: 'Ship it, please' }),
      });
      expect((fakes.board as { reload: unknown }).reload).toHaveBeenCalled();
    });

    it('waits out a busy thread and sends again once its run settles, then shows the sent line', async () => {
      const busy = new Error(
        'daemon POST /v1/chats/run-b/messages failed (409): ' +
          '{"statusCode":409,"code":"RUN_BUSY",' +
          '"message":"a turn is already in progress for this run",' +
          '"fullMessage":"[RUN_BUSY] a turn is already in progress for this run",' +
          '"fields":[]}',
      );
      const sendChatMessage = vi
        .fn()
        .mockRejectedValueOnce(busy)
        .mockResolvedValueOnce({});
      fakes.apis = {
        teams: { listTeams: () => Promise.resolve([]) },
        chats: { sendChatMessage },
      };
      const listeners = new Set<(event: RunStatusEvent) => void>();
      const client = {
        onRunStatus: (listener: (event: RunStatusEvent) => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      } as unknown as DaemonClient;
      await renderPage({ client });

      await reply();
      expect(sendChatMessage).toHaveBeenCalledTimes(1);
      expect(
        document.body.querySelector('[data-slot="inbox-card-reply-sent"]'),
      ).toBeNull();

      await act(async () => {
        for (const listener of listeners) {
          listener({ runId: 'run-b', status: 'completed' });
        }
      });
      await settle();

      expect(sendChatMessage).toHaveBeenCalledTimes(2);
      expect(sendChatMessage).toHaveBeenLastCalledWith({
        runId: 'run-b',
        sendMessageDto: expect.objectContaining({ text: 'Ship it, please' }),
      });
      expect(
        document.body.querySelector('[data-slot="inbox-card-reply-sent"]'),
      ).not.toBeNull();
    });

    it('sends it through the team route for a team run', async () => {
      const team = cardOf('run-b', 'p2', 'done') as {
        run: { teamId: string | null };
      };
      team.run.teamId = 'team-1';
      fakes.board = boardOf([cardOf('run-a', 'p1'), team]);
      const sendChatMessage = vi.fn();
      const sendTeamRunMessage = vi.fn().mockResolvedValue({});
      fakes.apis = {
        teams: { listTeams: () => Promise.resolve([]), sendTeamRunMessage },
        chats: { sendChatMessage },
      };
      await renderPage();

      await reply();

      expect(sendTeamRunMessage).toHaveBeenCalledExactlyOnceWith({
        runId: 'run-b',
        sendMessageDto: expect.objectContaining({ text: 'Ship it, please' }),
      });
      expect(sendChatMessage).not.toHaveBeenCalled();
      expect((fakes.board as { reload: unknown }).reload).toHaveBeenCalled();
    });
  });
});

describe('CommandCenter — the Inbox in the manager chat’s head on a phone', () => {
  const chatHead = (): HTMLElement =>
    container.querySelector<HTMLElement>(
      '[data-slot="command-center-chat-head"]',
    )!;
  const headToggle = (): HTMLButtonElement | null =>
    chatHead().querySelector<HTMLButtonElement>(
      '[data-slot="command-center-needs-toggle"]',
    );
  const pageToggle = (): HTMLButtonElement =>
    container
      .querySelector('header')!
      .querySelector<HTMLButtonElement>(
        '[data-slot="command-center-needs-toggle"]',
      )!;
  const gallery = (): Element | null =>
    document.body.querySelector('[data-slot="attention-gallery"]');
  const openChat = (): void =>
    clickOn(
      container.querySelector('[data-slot="command-center-chat-toggle"]'),
    );

  beforeEach(() => {
    fakes.board = boardOf([
      cardOf('run-a', 'p1'),
      cardOf('run-b', 'p2'),
      cardOf('run-c', 'p2'),
    ]);
    fakes.requests = {
      requests: [
        openRequestOf('run-a', 'item-7', 'How should the export retry?'),
        openRequestOf('run-b', 'item-8', 'Which bucket holds the exports?'),
      ],
      error: null,
      answer: vi.fn(),
    };
  });

  it('shows the Inbox in the chat’s head with the count the page header shows', async () => {
    stubMatchMedia(true);
    await renderPage();
    openChat();

    expect(headToggle()!.getAttribute('aria-label')).toBe('Inbox, 2');
    expect(
      headToggle()!.querySelector('[data-slot="command-center-needs-count"]')!
        .textContent,
    ).toBe('2');
    expect(pageToggle().getAttribute('aria-label')).toBe('Inbox, 2');
  });

  it('leaves the graph as last drawn while the chat covers it on a phone, and redraws it once the chat closes', async () => {
    stubMatchMedia(true);
    await renderPage();
    openChat();
    const drawn = probes.graph;

    fakes.board = boardOf([
      cardOf('run-a', 'p1'),
      cardOf('run-b', 'p2'),
      cardOf('run-c', 'p2'),
      cardOf('run-d', 'p2'),
    ]);
    await renderPage();
    expect(probes.graph).toBe(drawn);

    await renderPage({ phoneHomeSignal: 1 });
    expect(probes.graph).not.toBe(drawn);
    expect(probes.graph!.threads.map((thread) => thread.id)).toContain('run-d');
  });

  it('opens the gallery over the chat from its head, and answers a question card there', async () => {
    stubMatchMedia(true);
    const answer = vi.fn();
    fakes.requests = {
      requests: [
        openRequestOf('run-a', 'item-7', 'How should the export retry?'),
      ],
      error: null,
      answer,
    };
    await renderPage();
    openChat();

    clickOn(headToggle());
    expect(gallery()).not.toBeNull();

    const retry = [
      ...document.body.querySelectorAll<HTMLButtonElement>(
        '[data-slot="attention-card"][data-kind="question"] button',
      ),
    ].find((button) => button.textContent?.includes('Retry'));
    clickOn(retry ?? null);

    expect(answer).toHaveBeenCalledTimes(1);
    expect(answer.mock.calls[0]![0]).toMatchObject({ runId: 'run-a' });
  });

  it('follows the count as cards arrive and are answered, in the chat’s head and the page header', async () => {
    stubMatchMedia(true);
    await renderPage();
    openChat();

    fakes.requests = {
      requests: [
        openRequestOf('run-a', 'item-7', 'How should the export retry?'),
        openRequestOf('run-b', 'item-8', 'Which bucket holds the exports?'),
        openRequestOf('run-c', 'item-9', 'Keep the old export?'),
      ],
      error: null,
      answer: vi.fn(),
    };
    drawPage();
    await settle();

    expect(headToggle()!.getAttribute('aria-label')).toBe('Inbox, 3');
    expect(pageToggle().getAttribute('aria-label')).toBe('Inbox, 3');

    fakes.requests = { requests: [], error: null, answer: vi.fn() };
    drawPage();
    await settle();

    expect(headToggle()!.getAttribute('aria-label')).toBe('Inbox');
    expect(
      headToggle()!.querySelector('[data-slot="command-center-needs-count"]'),
    ).toBeNull();
    expect(pageToggle().getAttribute('aria-label')).toBe('Inbox');
  });

  it('returns to the open chat when the gallery closes', async () => {
    stubMatchMedia(true);
    await renderPage();
    openChat();
    clickOn(headToggle());

    clickOn(document.body.querySelector('button[aria-label="Close"]'));

    expect(gallery()).toBeNull();
    expect(
      container.querySelector<HTMLElement>(
        '[data-slot="command-center-chat-bounds"]',
      )!.hidden,
    ).toBe(false);
  });

  it('draws no Inbox in the manager window’s head on a wide screen, where the page header has it', async () => {
    await renderPage();
    openChat();

    expect(headToggle()).toBeNull();
    expect(pageToggle()).not.toBeNull();
  });
});

describe('CommandCenter — the places nodes were moved to', () => {
  it('hands the graph the places this device keeps, and forgets those of threads that left the board', async () => {
    localStorage.setItem(
      'commandCenter.nodePositions',
      JSON.stringify({
        'run-a': { x: 40, y: 300 },
        'run-gone': { x: 0, y: 0 },
      }),
    );

    await renderPage();

    expect(probes.graph!.positions).toEqual({ 'run-a': { x: 40, y: 300 } });
    expect(
      JSON.parse(localStorage.getItem('commandCenter.nodePositions')!),
    ).toEqual({ 'run-a': { x: 40, y: 300 } });
  });

  it('forgets the block places of projects with no thread on the board, and the threads that left the board from block orders', async () => {
    localStorage.setItem(
      'commandCenter.blockPositions',
      JSON.stringify({
        'block:p1': { x: 10, y: 20 },
        'block:gone': { x: 0, y: 0 },
      }),
    );
    localStorage.setItem(
      'commandCenter.blockOrders',
      JSON.stringify({
        'block:p1': ['run-gone', 'run-a'],
        'block:gone': ['run-gone'],
      }),
    );

    await renderPage();

    expect(probes.graph!.blockPlaces).toEqual({ 'block:p1': { x: 10, y: 20 } });
    expect(probes.graph!.blockOrders).toEqual({ 'block:p1': ['run-a'] });
    expect(
      JSON.parse(localStorage.getItem('commandCenter.blockPositions')!),
    ).toEqual({ 'block:p1': { x: 10, y: 20 } });
    expect(
      JSON.parse(localStorage.getItem('commandCenter.blockOrders')!),
    ).toEqual({ 'block:p1': ['run-a'] });
  });

  it('gives every node, block place and block order back to the automatic layout on Reset layout', async () => {
    localStorage.setItem(
      'commandCenter.nodePositions',
      JSON.stringify({ 'run-a': { x: 40, y: 300 } }),
    );
    localStorage.setItem(
      'commandCenter.blockPositions',
      JSON.stringify({ 'block:p1': { x: 10, y: 20 } }),
    );
    localStorage.setItem(
      'commandCenter.blockOrders',
      JSON.stringify({ 'block:p1': ['run-a'] }),
    );
    await renderPage();
    expect(probes.graph!.blockPlaces).toEqual({ 'block:p1': { x: 10, y: 20 } });
    expect(probes.graph!.blockOrders).toEqual({ 'block:p1': ['run-a'] });

    act(() => probes.graph!.onResetLayout());

    expect(probes.graph!.positions).toEqual({});
    expect(probes.graph!.blockPlaces).toEqual({});
    expect(probes.graph!.blockOrders).toEqual({});
    expect(
      JSON.parse(localStorage.getItem('commandCenter.nodePositions')!),
    ).toEqual({});
    expect(
      JSON.parse(localStorage.getItem('commandCenter.blockPositions')!),
    ).toEqual({});
    expect(
      JSON.parse(localStorage.getItem('commandCenter.blockOrders')!),
    ).toEqual({});
  });

  it('keeps a dropped node’s place and gives it up on Reset layout', async () => {
    await renderPage();

    act(() => probes.graph!.onPlaceNode('run-b', { x: 12, y: 340 }));
    expect(probes.graph!.positions).toEqual({ 'run-b': { x: 12, y: 340 } });

    act(() => probes.graph!.onResetLayout());
    expect(probes.graph!.positions).toEqual({});
  });
});

const NO_LESSONS = {
  signals: 0,
  lessonsOn: false,
  typical: null,
  estimate: { agentKind: 'claude', model: null, tokens: 0, usd: 0 },
  check: null,
  fromSeq: 0,
  toSeq: 0,
};

function dialogButton(text: string): HTMLButtonElement {
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  return [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent === text,
  )!;
}

describe('CommandCenter — archiving a finished thread', () => {
  it('archives a finished thread from its node once the dialog confirms, and Undo puts it back', async () => {
    vi.useFakeTimers();
    try {
      const archiveChat = vi.fn(() => Promise.resolve());
      const unarchiveChat = vi.fn(() => Promise.resolve());
      const estimateLessons = vi.fn(() => Promise.resolve(NO_LESSONS));
      fakes.board = boardOf([
        cardOf('run-a', 'p1'),
        cardOf('run-d', 'p2', 'done'),
      ]);
      fakes.apis = {
        teams: { listTeams: () => Promise.resolve([]) },
        chats: { archiveChat, unarchiveChat },
        lessons: { estimateLessons },
      };
      await renderPage();

      expect(
        container.querySelectorAll('[data-slot="thread-card-archive"]'),
      ).toHaveLength(1);
      expect(
        container.querySelector(
          '[data-attention="done"] [data-slot="thread-card-archive"]',
        ),
      ).not.toBeNull();

      act(() => {
        container
          .querySelector<HTMLButtonElement>(
            '[data-slot="thread-card-archive"]',
          )!
          .click();
      });
      await settle();

      expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
        'Archive this chat?',
      );
      expect(estimateLessons).toHaveBeenCalledWith({ runId: 'run-d' });

      await act(async () => {
        dialogButton('Archive').click();
      });
      await settle();

      expect(archiveChat).toHaveBeenCalledTimes(1);
      expect(archiveChat).toHaveBeenCalledWith({
        runId: 'run-d',
        lessons: undefined,
      });
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(container.textContent).toContain('Archived Thread run-d');

      await act(async () => {
        buttonNamed('Undo').click();
      });
      await settle();

      expect(unarchiveChat).toHaveBeenCalledTimes(1);
      expect(unarchiveChat).toHaveBeenCalledWith({ runId: 'run-d' });
      expect(
        container.querySelector('[data-slot="notice-host"] .animate-fade-out'),
      ).not.toBeNull();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(container.textContent).not.toContain('Archived Thread run-d');
    } finally {
      vi.useRealTimers();
    }
  });

  it('withdraws the Undo notice eight seconds after the archive, however often the board updates meanwhile', async () => {
    vi.useFakeTimers();
    fakes.board = boardOf([
      cardOf('run-a', 'p1'),
      cardOf('run-d', 'p2', 'done'),
    ]);
    fakes.apis = {
      teams: { listTeams: () => Promise.resolve([]) },
      chats: {
        archiveChat: vi.fn(() => Promise.resolve()),
        unarchiveChat: vi.fn(() => Promise.resolve()),
      },
      lessons: { estimateLessons: vi.fn(() => Promise.resolve(NO_LESSONS)) },
    };
    try {
      await renderPage();
      act(() => {
        container
          .querySelector<HTMLButtonElement>(
            '[data-slot="thread-card-archive"]',
          )!
          .click();
      });
      await settle();
      await act(async () => {
        dialogButton('Archive').click();
      });
      await settle();
      expect(container.textContent).toContain('Archived Thread run-d');

      for (let second = 1; second <= 7; second += 1) {
        fakes.board = boardOf([cardOf('run-a', 'p1')]);
        drawPage();
        act(() => {
          vi.advanceTimersByTime(1_000);
        });
      }
      act(() => {
        vi.advanceTimersByTime(900);
      });
      expect(container.textContent).toContain('Archived Thread run-d');

      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(
        container.querySelector('[data-slot="notice-host"] .animate-fade-out'),
      ).not.toBeNull();

      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(container.textContent).not.toContain('Archived Thread run-d');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the toast up with the error when Undo fails, and re-reads nothing', async () => {
    const archiveChat = vi.fn(() => Promise.resolve());
    const unarchiveChat = vi.fn(() => Promise.reject(new Error('daemon gone')));
    const board = boardOf([cardOf('run-d', 'p2', 'done')]) as {
      reload: ReturnType<typeof vi.fn>;
    };
    fakes.board = board;
    fakes.apis = {
      teams: { listTeams: () => Promise.resolve([]) },
      chats: { archiveChat, unarchiveChat },
      lessons: { estimateLessons: vi.fn(() => Promise.resolve(NO_LESSONS)) },
    };
    await renderPage();
    act(() => {
      container
        .querySelector<HTMLButtonElement>('[data-slot="thread-card-archive"]')!
        .click();
    });
    await settle();
    await act(async () => {
      dialogButton('Archive').click();
    });
    await settle();
    const reloads = board.reload.mock.calls.length;

    await act(async () => {
      buttonNamed('Undo').click();
    });
    await settle();

    expect(unarchiveChat).toHaveBeenCalledWith({ runId: 'run-d' });
    expect(container.textContent).toContain('Archived Thread run-d');
    expect(container.textContent).toContain('daemon gone');
    expect(board.reload.mock.calls.length).toBe(reloads);
  });
});

function openRequestOf(runId: string, itemId: string, text: string): unknown {
  return {
    runId,
    title: `Thread ${runId}`,
    isTeam: false,
    requestId: `req-${itemId}`,
    item: {
      id: itemId,
      runId,
      kind: 'approval_request',
      payload: {
        id: `req-${itemId}`,
        toolName: 'AskUserQuestion',
        questions: [
          {
            question: text,
            options: [{ label: 'Retry' }, { label: 'Park' }],
          },
        ],
      },
    },
  };
}

function questionEventOf(
  runId: string,
  itemId: string,
  threadTitle: string,
): unknown {
  return {
    id: `question:${itemId}`,
    kind: 'question',
    at: NOW_ISO,
    threadRunId: runId,
    threadTitle,
    text: 'How should the export retry?',
    detail: null,
    awaitingReply: false,
  };
}

function timelineWith(events: unknown[]): void {
  fakes.timeline = {
    events,
    loadingOlder: false,
    answered: true,
    error: null,
    hasMore: false,
    loadOlder: vi.fn(),
    retry: vi.fn(),
  };
}

function clickOn(el: Element | null): void {
  act(() => {
    (el as HTMLElement).click();
  });
}

function stubMatchMedia(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

afterEach(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
});

function timelineToggle(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>(
    '[data-slot="command-center-timeline-toggle"]',
  )!;
}

function replyButton(): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>(
    '[data-slot="timeline-event-reply"]',
  );
}

function answerPopover(): HTMLElement | null {
  return container.querySelector<HTMLElement>('[data-slot="answer-popover"]');
}

describe('CommandCenter — answering a timeline question', () => {
  it('answers a question from the timeline in a popover, titled with its thread', async () => {
    fakes.requests = {
      requests: [
        openRequestOf('run-q', 'item-7', 'How should the export retry?'),
      ],
      error: null,
      answer: vi.fn(),
    };
    timelineWith([questionEventOf('run-q', 'item-7', 'Billing export')]);
    await renderPage();

    clickOn(timelineToggle());
    clickOn(replyButton());

    expect(answerPopover()).not.toBeNull();
    expect(
      answerPopover()!
        .closest('[data-slot="popover-panel"]')!
        .getAttribute('aria-label'),
    ).toBe('Answer Billing export');
  });

  it('offers no Reply on a question the thread no longer waits on', async () => {
    fakes.requests = { requests: [], error: null, answer: vi.fn() };
    timelineWith([questionEventOf('run-q', 'item-7', 'Billing export')]);
    await renderPage();

    clickOn(timelineToggle());

    expect(replyButton()).toBeNull();
  });

  it('shuts the popover when its Reply is pressed again', async () => {
    fakes.requests = {
      requests: [
        openRequestOf('run-q', 'item-7', 'How should the export retry?'),
      ],
      error: null,
      answer: vi.fn(),
    };
    timelineWith([questionEventOf('run-q', 'item-7', 'Billing export')]);
    await renderPage();
    clickOn(timelineToggle());
    const reply = replyButton();

    clickOn(reply);
    expect(answerPopover()).not.toBeNull();
    clickOn(reply);

    expect(answerPopover()).toBeNull();
  });

  it('shuts the popover when the timeline sidebar is closed', async () => {
    fakes.requests = {
      requests: [
        openRequestOf('run-q', 'item-7', 'How should the export retry?'),
      ],
      error: null,
      answer: vi.fn(),
    };
    timelineWith([questionEventOf('run-q', 'item-7', 'Billing export')]);
    await renderPage();
    clickOn(timelineToggle());
    clickOn(replyButton());
    expect(answerPopover()).not.toBeNull();

    clickOn(container.querySelector('[aria-label="Close the sidebar"]'));

    expect(answerPopover()).toBeNull();
  });

  it('shuts the popover and drops the Reply once the question is answered', async () => {
    fakes.requests = {
      requests: [
        openRequestOf('run-q', 'item-7', 'How should the export retry?'),
      ],
      error: null,
      answer: vi.fn(),
    };
    timelineWith([questionEventOf('run-q', 'item-7', 'Billing export')]);
    await renderPage();
    clickOn(timelineToggle());
    clickOn(replyButton());
    expect(answerPopover()).not.toBeNull();

    fakes.requests = { requests: [], error: null, answer: vi.fn() };
    await renderPage();

    expect(answerPopover()).toBeNull();
    expect(replyButton()).toBeNull();
  });

  it('keeps the popover on its row after one of the thread’s two questions is answered', async () => {
    const rect = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element) {
        const top = this.isConnected ? 100 : 0;
        return {
          top,
          bottom: top + 30,
          left: 0,
          right: 0,
          width: 0,
          height: this.isConnected ? 30 : 0,
          x: 0,
          y: top,
          toJSON: () => ({}),
        };
      });
    fakes.requests = {
      requests: [
        openRequestOf('run-q', 'item-7', 'How should the export retry?'),
        openRequestOf('run-q', 'item-8', 'Which month first?'),
      ],
      error: null,
      answer: vi.fn(),
    };
    timelineWith([
      questionEventOf('run-q', 'item-7', 'Billing export'),
      questionEventOf('run-q', 'item-8', 'Billing export'),
    ]);
    await renderPage();
    clickOn(timelineToggle());
    clickOn(replyButton());

    fakes.requests = {
      requests: [openRequestOf('run-q', 'item-8', 'Which month first?')],
      error: null,
      answer: vi.fn(),
    };
    await renderPage();
    act(() => {
      document.dispatchEvent(new Event('scroll'));
    });

    const panel = answerPopover()!.closest<HTMLElement>('[style*="fixed"]')!;
    expect(panel.style.top).toBe('136px');
    rect.mockRestore();
  });

  it('titles the popover with the thread’s name on the board when the board has the thread', async () => {
    fakes.requests = {
      requests: [
        openRequestOf('run-a', 'item-9', 'Which invoices should we export?'),
      ],
      error: null,
      answer: vi.fn(),
    };
    timelineWith([questionEventOf('run-a', 'item-9', 'Old billing name')]);
    await renderPage();
    clickOn(timelineToggle());

    clickOn(replyButton());

    expect(
      answerPopover()!
        .closest('[data-slot="popover-panel"]')!
        .getAttribute('aria-label'),
    ).toBe('Answer Thread run-a');
  });
});

describe('CommandCenter — showing a timeline row on the canvas', () => {
  it('shows a timeline row’s thread on the canvas, and never goes to Chats', async () => {
    timelineWith([
      {
        id: 'pull_request:418',
        kind: 'pull_request',
        at: NOW_ISO,
        threadRunId: 'run-b',
        threadTitle: 'Thread run-b',
        text: null,
        detail: '418',
        awaitingReply: false,
      },
    ]);
    await renderPage();
    clickOn(timelineToggle());

    clickOn(
      container.querySelector(
        'button[aria-label="Show Thread run-b on the canvas"]',
      ),
    );
    await settle();

    expect(probes.graph!.openCards.map((card) => card.runId)).toEqual([
      'run-b',
    ]);
    expect(onOpenThread).not.toHaveBeenCalled();
  });
});

describe('CommandCenter — the working tile on the canvas', () => {
  function workingBoard(): void {
    fakes.board = boardOf([
      cardOf('run-w', 'p1', 'working'),
      cardOf('run-a', 'p1'),
    ]);
  }

  it('counts a completed thread that only holds a monitor under working in the tile, as the chat list does', async () => {
    const card = cardOf('run-m', 'p1', 'working') as {
      run: Record<string, unknown>;
    };
    Object.assign(card.run, {
      status: 'completed',
      holdingFor: 0,
      shellsOpen: 0,
      subagentsOut: 0,
      monitorsOpen: 1,
    });
    fakes.board = boardOf([card, cardOf('run-a', 'p1')]);
    await renderPage();

    expect(
      container.querySelector('[data-slot="working-threads-tile-summary"]')!
        .textContent,
    ).toBe('1 working');
  });

  it('keeps the state legend in the one header row, beside the Needs you and Timeline toggles', async () => {
    workingBoard();
    await renderPage();

    const header = container.querySelector('header')!;
    expect(header.querySelector('[data-slot="graph-legend"]')).not.toBeNull();
    expect(
      header.querySelector('[data-slot="command-center-needs-toggle"]'),
    ).not.toBeNull();
    expect(
      header.querySelector('[data-slot="command-center-timeline-toggle"]'),
    ).not.toBeNull();
    expect(
      container.querySelectorAll('[data-slot="graph-legend"]'),
    ).toHaveLength(1);
  });

  it('draws the working tile on the canvas in the box of the chat button, left of it', async () => {
    workingBoard();
    await renderPage();

    const tile = container.querySelector<HTMLElement>(
      '[data-slot="working-threads-card"]',
    )!;
    const toggle = container.querySelector<HTMLElement>(
      '[data-slot="command-center-chat-toggle"]',
    )!;
    const box = tile.parentElement!;
    expect(box).toBe(toggle.parentElement);
    expect([...box.children].indexOf(tile)).toBeLessThan(
      [...box.children].indexOf(toggle),
    );
    expect(box.className).toContain('bottom-[16px]');
    expect(box.className).toContain('right-[16px]');
    expect(box.style.zIndex).toBe(String(CORNER_Z));
  });

  it('keeps that box inside the canvas, so a long tile narrows instead of running off its left edge', async () => {
    workingBoard();
    await renderPage();

    const box = container.querySelector<HTMLElement>(
      '[data-slot="command-center-chat-toggle"]',
    )!.parentElement!;
    expect(box.classList).toContain('left-[16px]');
    expect(box.classList).toContain('justify-end');
  });

  it('draws no working tile when no thread is working', async () => {
    await renderPage();

    expect(
      container.querySelector('[data-slot="working-threads-card"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-slot="command-center-chat-toggle"]'),
    ).not.toBeNull();
  });

  it('hides the working tile with the chat button on a phone once a thread card is open', async () => {
    stubMatchMedia(true);
    workingBoard();
    await renderPage();
    expect(
      container.querySelector('[data-slot="working-threads-card"]'),
    ).not.toBeNull();

    act(() => {
      probes.dock!.onOpenThread('run-a');
    });

    expect(
      container.querySelector('[data-slot="command-center-chat-toggle"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-slot="working-threads-card"]'),
    ).toBeNull();
  });

  it('points the canvas at a working thread from the tile, opening no card and no chat', async () => {
    workingBoard();
    await renderPage();

    clickOn(
      container.querySelector('[data-slot="working-threads-toggle"] button'),
    );
    clickOn(
      container.querySelector(
        '[data-slot="working-thread-row"][data-run="run-w"]',
      ),
    );

    expect(probes.graph!.focus?.runId).toBe('run-w');
    expect(probes.graph!.openCards).toEqual([]);
    expect(onOpenThread).not.toHaveBeenCalled();
  });

  it('opens a working thread as its card from the tile on a phone, where there is no canvas to pan', async () => {
    stubMatchMedia(true);
    workingBoard();
    await renderPage();

    clickOn(
      container.querySelector('[data-slot="working-threads-toggle"] button'),
    );
    clickOn(
      container.querySelector(
        '[data-slot="working-thread-row"][data-run="run-w"]',
      ),
    );

    expect(probes.graph!.openCards.map((card) => card.runId)).toEqual([
      'run-w',
    ]);
  });

  it("names each working thread's held turn, sub-agents, commands and monitors from its run", async () => {
    const card = cardOf('run-w', 'p1', 'working') as {
      run: Record<string, unknown>;
    };
    Object.assign(card.run, {
      holdingFor: 1,
      subagentsOut: 2,
      shellsOpen: 1,
      monitorsOpen: 2,
    });
    fakes.board = boardOf([card, cardOf('run-a', 'p1')]);
    await renderPage();

    clickOn(
      container.querySelector('[data-slot="working-threads-toggle"] button'),
    );
    const row = container.querySelector(
      '[data-slot="working-thread-row"][data-run="run-w"]',
    )!;

    expect(
      row.querySelector('[data-slot="working-thread-held"]'),
    ).not.toBeNull();
    expect(
      row.querySelector('[data-slot="working-thread-subagents"]')!.textContent,
    ).toBe('2 sub-agents');
    expect(
      row.querySelector('[data-slot="working-thread-commands"]')!.textContent,
    ).toBe('1 command');
    expect(
      row.querySelector('[data-slot="working-thread-monitors"]')!.textContent,
    ).toBe('2 monitors');
  });
});

describe('CommandCenter — the working threads in the manager chat’s corner', () => {
  const openChat = (): void =>
    clickOn(
      container.querySelector('[data-slot="command-center-chat-toggle"]'),
    );
  const maximiseChat = (): void =>
    clickOn(
      container.querySelector('[data-slot="command-center-chat-maximise"]'),
    );
  const workingOf = (): string[] =>
    probes.dock!.workingThreads.map((thread) => thread.runId);

  it('keeps the window head to its title and window controls once the chat is maximised', async () => {
    fakes.board = boardOf([
      cardOf('run-w', 'p1', 'working'),
      cardOf('run-x', 'p2', 'working'),
      cardOf('run-a', 'p1'),
    ]);
    await renderPage();
    openChat();
    maximiseChat();

    expect(container.querySelector('[data-slot="working-strip"]')).toBeNull();
    const head = container.querySelector(
      '[data-slot="command-center-chat-head"]',
    )!;
    expect(head.textContent).toBe('Manager');
    expect(head.querySelector('[data-slot="manager-state"]')).toBeNull();
  });

  it('hands the chat the threads the graph counts as working, in graph order', async () => {
    fakes.board = boardOf([
      cardOf('run-w', 'p1', 'working'),
      cardOf('run-x', 'p2', 'working'),
      cardOf('run-q', 'p2', 'waiting'),
      cardOf('run-a', 'p1'),
    ]);
    await renderPage();

    expect(workingOf()).toEqual(['run-w', 'run-x']);
    expect(probes.dock!.workingThreads.map((thread) => thread.status)).toEqual([
      'working',
      'working',
    ]);
    expect(workingOf()).toHaveLength(
      probes.graph!.threads.filter((thread) => thread.view.status === 'working')
        .length,
    );
  });

  it('follows the board: a thread that stops working leaves the chat’s corner, and none working leaves none', async () => {
    fakes.board = boardOf([
      cardOf('run-w', 'p1', 'working'),
      cardOf('run-x', 'p2', 'working'),
    ]);
    await renderPage();
    expect(workingOf()).toEqual(['run-w', 'run-x']);

    fakes.board = boardOf([
      cardOf('run-w', 'p1', 'idle'),
      cardOf('run-x', 'p2', 'working'),
    ]);
    await renderPage();
    expect(workingOf()).toEqual(['run-x']);

    fakes.board = boardOf([cardOf('run-x', 'p2', 'done')]);
    await renderPage();
    expect(workingOf()).toEqual([]);
  });

  it('opens a pressed working thread in a thread window over the manager’s window, and keeps it open through a press in the manager', async () => {
    fakes.board = boardOf([
      cardOf('run-w', 'p1', 'working'),
      cardOf('run-a', 'p1'),
    ]);
    await renderPage();
    openChat();

    clickOn(
      container.querySelector<HTMLElement>(
        '[data-slot="stub-working-thread"][data-run="run-w"]',
      ),
    );
    expect(probes.graph!.openCards).toEqual([]);
    expect(
      container.querySelectorAll('[data-slot="command-center-thread-window"]'),
    ).toHaveLength(1);
    expect(onOpenThread).not.toHaveBeenCalled();

    act(() => {
      container
        .querySelector('[data-slot="stub-manager-dock"]')!
        .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
    expect(
      container.querySelector(
        '[data-slot="command-center-thread-window"][aria-label="Thread run-w"]',
      ),
    ).not.toBeNull();
  });

  it('follows the block order the user set, older thread first', async () => {
    localStorage.setItem(
      'commandCenter.blockOrders',
      JSON.stringify({ 'block:p1': ['run-old', 'run-new'] }),
    );
    fakes.board = boardOf([
      cardOf('run-new', 'p1', 'working', '2026-11-17T11:00:00.000Z'),
      cardOf('run-old', 'p1', 'working', '2026-11-17T10:00:00.000Z'),
    ]);
    await renderPage();

    expect(workingOf()).toEqual(['run-old', 'run-new']);
  });
});

describe('CommandCenter — the count of unresolved notifications on the chat button', () => {
  const toggle = (): HTMLElement =>
    container.querySelector<HTMLElement>(
      '[data-slot="command-center-chat-toggle"]',
    )!;
  const badge = (): HTMLElement | null =>
    container.querySelector<HTMLElement>(
      '[data-slot="command-center-chat-notices"]',
    );

  it('shows how many notices wait while the chat is closed, and names them in the button', async () => {
    fakes.managerNotices = managerNoticesOf(3);
    await renderPage();

    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(badge()?.textContent).toBe('3');
    expect(toggle().getAttribute('aria-label')).toBe(
      'Open the manager’s chat, 3 notifications waiting',
    );
  });

  it('draws no count once nothing waits, and caps a large one', async () => {
    await renderPage();
    expect(badge()).toBeNull();
    expect(toggle().getAttribute('aria-label')).toBe('Open the manager’s chat');

    fakes.managerNotices = managerNoticesOf(120);
    await renderPage();
    expect(badge()?.textContent).toBe('99+');
  });

  it('hands the same notices to the manager chat it counts', async () => {
    const notices = managerNoticesOf(1);
    fakes.managerNotices = notices;
    await renderPage();

    expect(probes.dock?.managerNotices).toBe(notices);
  });
});

describe('CommandCenter — its notices and the phone’s Command tab', () => {
  const chatBounds = (): HTMLElement =>
    container.querySelector<HTMLElement>(
      '[data-slot="command-center-chat-bounds"]',
    )!;
  const pastLeave = async (): Promise<void> => {
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 200);
      });
    });
  };

  it('shows the off-board notice only while the page is on show, and again when it comes back', async () => {
    await renderPage();
    act(() => {
      probes.dock!.onOpenThread('run-gone');
    });
    expect(container.textContent).toContain(
      'This thread is no longer on the board',
    );

    await renderPage({ active: false });
    await pastLeave();
    expect(container.textContent).not.toContain(
      'This thread is no longer on the board',
    );

    await renderPage({ active: true });
    expect(container.textContent).toContain(
      'This thread is no longer on the board',
    );
  });

  it('shows the Undo notice of an archive only while the page is on show, and again when it comes back', async () => {
    const archiveChat = vi.fn(() => Promise.resolve());
    const unarchiveChat = vi.fn(() => Promise.resolve());
    const estimateLessons = vi.fn(() => Promise.resolve(NO_LESSONS));
    fakes.board = boardOf([
      cardOf('run-a', 'p1'),
      cardOf('run-d', 'p2', 'done'),
    ]);
    fakes.apis = {
      teams: { listTeams: () => Promise.resolve([]) },
      chats: { archiveChat, unarchiveChat },
      lessons: { estimateLessons },
    };
    await renderPage();
    act(() => {
      container
        .querySelector<HTMLButtonElement>('[data-slot="thread-card-archive"]')!
        .click();
    });
    await settle();
    await act(async () => {
      dialogButton('Archive').click();
    });
    await settle();
    expect(container.textContent).toContain('Archived Thread run-d');

    await renderPage({ active: false });
    await pastLeave();
    expect(container.textContent).not.toContain('Archived Thread run-d');

    await renderPage({ active: true });
    expect(container.textContent).toContain('Archived Thread run-d');
  });

  it('closes the open thread card on a phone when the Command tab is pressed again', async () => {
    stubMatchMedia(true);
    await renderPage();
    act(() => {
      probes.dock!.onOpenThread('run-b');
    });
    expect(probes.graph!.openCards).not.toEqual([]);

    await renderPage({ phoneHomeSignal: 1 });

    expect(probes.graph!.openCards).toEqual([]);
  });

  it('closes the manager chat window on a phone when the Command tab is pressed again', async () => {
    stubMatchMedia(true);
    await renderPage();
    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="command-center-chat-toggle"]',
        )!
        .click();
    });
    expect(chatBounds().hidden).toBe(false);

    await renderPage({ phoneHomeSignal: 1 });

    expect(chatBounds().hidden).toBe(true);
  });

  it('leaves the open card and the manager chat window alone on a wide screen when the signal is bumped', async () => {
    stubMatchMedia(false);
    await renderPage();
    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="command-center-chat-toggle"]',
        )!
        .click();
    });
    act(() => {
      probes.graph!.onToggleCard('run-b');
    });

    await renderPage({ phoneHomeSignal: 1 });

    expect(probes.graph!.openCards.map((card) => card.runId)).toEqual([
      'run-b',
    ]);
    expect(chatBounds().hidden).toBe(false);
  });
});

describe('CommandCenter — the manager chat’s shelf', () => {
  it('hands the manager chat the board threads’ running monitors and open pull requests, under their names', async () => {
    const watched = cardOf('run-a', 'p1') as { run: Record<string, unknown> };
    Object.assign(watched.run, {
      monitorsOpen: 1,
      pullRequests: [
        {
          owner: 'acme',
          repo: 'web',
          number: 9,
          url: 'https://github.com/acme/web/pull/9',
          seq: 1,
          opened: true,
        },
      ],
    });
    fakes.board = boardOf([watched, cardOf('run-b', 'p2')]);
    const readRunState = vi.fn(() =>
      Promise.resolve({
        monitors: [
          {
            id: 'm1',
            description: 'CI on #9',
            command: 'gh pr checks 9 --watch',
            memberId: null,
            callId: null,
            startedAt: NOW_ISO,
            endsAt: NOW_ISO,
          },
        ],
      }),
    );
    fakes.apis = {
      teams: { listTeams: () => Promise.resolve([]) },
      chats: { readRunState, stopDetachedProcesses: vi.fn() },
    };
    fakes.pullRequests = {
      byKey: new Map([
        [
          'acme/web#9',
          {
            ref: {
              owner: 'acme',
              repo: 'web',
              number: 9,
              url: 'https://github.com/acme/web/pull/9',
            },
            pullRequest: { number: 9, state: 'open' },
          },
        ],
      ]),
    };

    await renderPage();
    clickOn(
      container.querySelector('[data-slot="command-center-chat-toggle"]'),
    );
    await settle();

    const roster = (
      probes.dock as unknown as {
        shelfRoster: {
          ownName: string;
          monitors: { id: string; name: string; monitors: { id: string }[] }[];
          pullRequests: { id: string; name: string; results: unknown[] }[];
        };
      }
    ).shelfRoster;
    expect(readRunState).toHaveBeenCalledTimes(1);
    expect(readRunState).toHaveBeenCalledWith({ runId: 'run-a' });
    expect(roster.ownName).toBe('Manager');
    expect(
      roster.monitors.map((group) => [
        group.id,
        group.name,
        group.monitors.map((monitor) => monitor.id),
      ]),
    ).toEqual([['run-a', 'Thread run-a', ['m1']]]);
    expect(
      roster.pullRequests.map((group) => [
        group.id,
        group.name,
        group.results.length,
      ]),
    ).toEqual([['run-a', 'Thread run-a', 1]]);
  });
});

describe('CommandCenter — the board error strip', () => {
  it('closes on its × and reads the board again only on Retry', async () => {
    const board = {
      ...(boardOf([cardOf('run-a', 'p1')]) as Record<string, unknown>),
      error:
        'The daemon did not answer in time — it may still finish the request.',
    } as unknown as {
      reload: ReturnType<typeof vi.fn>;
      retry: ReturnType<typeof vi.fn>;
      dismissError: ReturnType<typeof vi.fn>;
    };
    fakes.board = board;
    fakes.apis = { teams: { listTeams: () => Promise.resolve([]) } };
    await renderPage();
    expect(container.textContent).toContain('Couldn’t refresh the board');
    expect(container.querySelector('[data-slot="load-failed"]')).toBeNull();

    act(() => {
      container
        .querySelector<HTMLButtonElement>('[aria-label="Dismiss error"]')!
        .click();
    });
    expect(board.dismissError).toHaveBeenCalledTimes(1);
    expect(board.retry).not.toHaveBeenCalled();

    act(() => {
      buttonNamed('Retry').click();
    });
    expect(board.retry).toHaveBeenCalledTimes(1);
  });

  it('shows a failed first read in the graph pane in place of its loader, with no strip', async () => {
    const board = {
      ...(boardOf([]) as Record<string, unknown>),
      cards: null,
      error:
        'daemon GET /v1/command-center/board failed (500): {"statusCode":500}',
    } as unknown as { retry: ReturnType<typeof vi.fn> };
    fakes.board = board;
    fakes.apis = { teams: { listTeams: () => Promise.resolve([]) } };
    await renderPage();

    const pane = container.querySelector(
      '[data-slot="command-center-graph-pane"]',
    )!;
    expect(pane.textContent).toContain('Couldn’t load the board.');
    expect(pane.textContent).toContain(
      'The daemon answered with an error (500).',
    );
    expect(pane.textContent).not.toContain('Loading threads…');
    expect(container.querySelector('[aria-label="Dismiss error"]')).toBeNull();

    act(() => {
      [...pane.querySelectorAll('button')]
        .find((button) => button.textContent === 'Retry')!
        .click();
    });
    expect(board.retry).toHaveBeenCalledTimes(1);
  });
});

describe('CommandCenter — a finish that asks for a decision', () => {
  const tileOf = () => probes.graph!.threads[0]!.view;

  it('says so on its tile until the user dismisses that finish', async () => {
    fakes.board = boardOf([
      boardCard('run-a', {
        column: 'done',
        outcome: { summary: 'Ready.', needsYou: 'Decide whether to merge.' },
      }),
    ]);
    await renderPage();

    expect(tileOf()).toMatchObject({
      statusText: 'Needs your decision',
      flag: 'alone',
    });

    fakes.managerNotices = {
      ...managerNoticesOf(0),
      doneDismissedFinish: new Map([['run-a', 'fk-run-a']]),
    };
    await renderPage();

    expect(tileOf()).toMatchObject({ flag: null });
    expect(tileOf().statusText).not.toBe('Needs your decision');
  });
});
