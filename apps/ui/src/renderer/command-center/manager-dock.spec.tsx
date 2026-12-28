// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type DaemonHandle,
  DEFAULT_SETTINGS,
  type ManagerConfig,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import type { HostedThread, ShelfRoster } from '../chats/hosted-thread';
import type { WaitingItemsStore } from '../chats/waiting-items-context';
import type { WorkingThread } from '../chats/working-threads-card';
import { createLiveValue } from '../components/live-value';
import type { ThreadIdentity } from '../components/thread-head';
import type { DaemonApis } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { EMPTY_INBOX, type InboxOpening, NO_CHROME } from './inbox-store';
import { ManagerDock } from './manager-dock';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// The chat screen itself is stubbed. Its discard branch is pinned in
// Chats.spec; this stub follows the same contract, so what this spec checks is
// what ManagerDock hands the chat screen: after a discard the surface is told
// when it asked to be, and otherwise the pinned run is opened again.
const { drawn } = vi.hoisted(() => ({
  drawn: { hosted: null as HostedThread | null, renders: 0 },
}));
vi.mock('../chats/Chats', async () => {
  const { createElement, useEffect } = await import('react');
  const { ChatHeader } = await import('../chats/chat-header');
  return {
    Chats: function ChatsStub({
      hosted,
    }: {
      hosted: HostedThread;
    }): React.JSX.Element {
      drawn.hosted = hosted;
      drawn.renders += 1;
      useEffect(() => {
        void hosted.open();
      }, []);
      const discard = hosted.discard;
      const discardAndTell = async (): Promise<void> => {
        if (discard !== undefined) {
          await discard();
        }
        if (hosted.onDiscarded === undefined) {
          await hosted.open();
        } else {
          hosted.onDiscarded();
        }
      };
      return createElement(ChatHeader, {
        label: 'Manager',
        status: 'completed',
        lastActivityAt: '2026-12-28T00:00:00.000Z',
        systemActions: hosted.menuActions?.({
          discard: discard === undefined ? null : () => void discardAndTell(),
        }),
      } as ComponentProps<typeof ChatHeader>);
    },
  };
});

const HANDLE = { host: '127.0.0.1', port: 1, token: 't' } as DaemonHandle;
const CLIENT = {} as DaemonClient;
const CHOICE: ManagerConfig = {
  agent: 'claude',
  configDir: null,
  model: 'opus',
  effort: 'high',
  contextWindow: null,
  modelParameters: {},
  approval: null,
  autoCompactPercent: null,
};

const openCommandCenterChat = vi.fn();
const discardCommandCenterChat = vi.fn();
const APIS = {
  commandCenter: { openCommandCenterChat, discardCommandCenterChat },
} as unknown as DaemonApis;

let container: HTMLDivElement;
let root: Root;
let onDiscarded: () => void;
const onOpenThread = vi.fn();
const onTurnSettled = vi.fn();

beforeEach(() => {
  stubResizeObserver();
  window.localStorage.clear();
  window.geniro = createPreloadStub({
    getSettings: () => Promise.resolve({ ...DEFAULT_SETTINGS }),
  });
  drawn.hosted = null;
  drawn.renders = 0;
  openCommandCenterChat
    .mockReset()
    .mockImplementation(async () => ({ id: 'manager-1', status: 'pending' }));
  discardCommandCenterChat.mockReset().mockResolvedValue(undefined);
  onDiscarded = vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

const IDENTITIES = new Map<string, ThreadIdentity>([
  [
    'run-a',
    {
      title: 'Fix the login redirect',
      project: 'Web',
      projectColor: 'teal' as const,
      agentLabel: 'claude',
      isTeam: false,
      workplace: null,
      face: { kind: 'unknown' },
      pullRequest: null,
      status: null,
      boardCard: null,
    },
  ],
]);

const REPORTS: ReadonlyMap<string, string> = new Map([['r1', 'Shipped it']]);
const ROSTER: ShelfRoster = {
  ownName: 'Manager',
  monitors: [],
  refreshMonitors: () => {},
  refreshPullRequests: () => {},
  pullRequests: [],
};

const WAITING = { readFailed: false } as WaitingItemsStore;
const NO_COLORS = new Map<string, never>();
const CHROME = createLiveValue(NO_CHROME);
const VIEW = createLiveValue(EMPTY_INBOX);
const OPENING = createLiveValue<InboxOpening | null>(null);

async function paint(
  workingThreads: readonly WorkingThread[] = [],
): Promise<void> {
  await act(async () => {
    root.render(
      <ManagerDock
        apis={APIS}
        handle={HANDLE}
        client={CLIENT}
        choice={CHOICE}
        hidden={false}
        chrome={CHROME}
        view={VIEW}
        inboxOpening={OPENING}
        threadIdentities={IDENTITIES}
        threadReports={REPORTS}
        projectColors={NO_COLORS}
        workingThreads={workingThreads}
        shelfRoster={ROSTER}
        waitingItems={WAITING}
        active
        onOpenThread={onOpenThread}
        onTurnSettled={onTurnSettled}
        onDiscarded={onDiscarded}
      />,
    );
  });
  await act(async () => undefined);
}

function dialog(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[role="dialog"]');
  if (found === null) {
    throw new Error('no dialog is open');
  }
  return found;
}

function buttonIn(scope: ParentNode, label: string): HTMLButtonElement {
  const button = [...scope.querySelectorAll<HTMLButtonElement>('button')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (button === undefined) {
    throw new Error(`no button named ${label}`);
  }
  return button;
}

async function click(button: HTMLButtonElement): Promise<void> {
  await act(async () => {
    button.click();
  });
  await act(async () => undefined);
}

/** Presses Start over, which stands only in the header's ⋯. */
async function startOver(): Promise<void> {
  expect(container.textContent).not.toContain('Start over');
  await click(
    container.querySelector<HTMLButtonElement>(
      '[data-slot="chat-header-menu"]',
    )!,
  );
  const row = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
  ].find((option) => option.textContent?.includes('Start over'));
  await click(row!);
}

describe('ManagerDock', () => {
  it('draws the composer shelf in the compact manager chat, with the board threads’ readings on it', async () => {
    await paint();

    expect(drawn.hosted?.compact).toBe(true);
    expect(drawn.hosted?.shelf).toBe(true);
    expect(drawn.hosted?.shelfRoster).toBe(ROSTER);
  });

  it('hands the manager chat what the page read as waiting, so its review cards can be answered', async () => {
    await paint();

    expect(drawn.hosted?.waitingItems).toBe(WAITING);
  });

  it('hands the manager chat the Inbox’s opening, so it knows when the Inbox covers it', async () => {
    await paint();

    expect(drawn.hosted?.inboxOpening).toBe(OPENING);
  });

  it('a board answer that moves only the working threads leaves the manager’s conversation undrawn and the corner reading the new threads', async () => {
    await paint();
    const renders = drawn.renders;
    const moved: WorkingThread[] = [
      {
        runId: 'run-a',
        identity: IDENTITIES.get('run-a')!,
        status: 'working',
        lastMessage: 'Reading the redirect handler',
        lastAt: new Date().toISOString(),
        background: { held: false, subagents: 0, commands: 0, monitors: 0 },
      },
    ];

    await paint(moved);

    expect(drawn.renders).toBe(renders);
    expect(drawn.hosted?.workingThreads?.get()).toBe(moved);
  });

  it('starts a new manager chat from its header, after the confirmation, without re-opening the old one', async () => {
    await paint();
    expect(openCommandCenterChat).toHaveBeenCalledTimes(1);

    await startOver();
    expect(dialog().textContent).toContain('Start over with the Manager?');

    await click(buttonIn(dialog(), 'Start over'));

    expect(discardCommandCenterChat).toHaveBeenCalledTimes(1);
    expect(onDiscarded).toHaveBeenCalledTimes(1);
    expect(openCommandCenterChat).toHaveBeenCalledTimes(1);
  });

  it('keeps the manager when the new chat is cancelled', async () => {
    await paint();

    await startOver();
    await click(buttonIn(dialog(), 'Cancel'));

    expect(discardCommandCenterChat).not.toHaveBeenCalled();
    expect(onDiscarded).not.toHaveBeenCalled();
  });
});
