// @vitest-environment jsdom
import { createRequire } from 'node:module';

import { act, type ComponentProps, StrictMode, useState } from 'react';
import type { Root } from 'react-dom/client';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest';

// The shell's heavy children are not what this spec is about. Chats is a
// stand-in whose buttons fire the callbacks the shell hands it, so the shell's
// own reaction to them is what a spec observes.
const chatsMock = vi.hoisted(() => ({
  waits: [] as readonly WaitReading[],
  opened: [] as string[],
  /** The thread the stand-in's "open by hand" button opens, as a sidebar click would; null leaves the open one. */
  byHand: '' as string | null,
  reconnects: null as unknown,
  /** A window of the chat, drawn over the page as the screen draws its own. */
  window: null as React.ReactNode,
}));
const changelogOverride = vi.hoisted(() => ({
  releases: null as readonly ChangelogRelease[] | null,
}));
vi.mock('./changelog/changelog-data', async (importOriginal) => {
  const actual = await importOriginal<typeof changelogDataModule>();
  return {
    ...actual,
    get CHANGELOG() {
      return changelogOverride.releases ?? actual.CHANGELOG;
    },
  };
});
vi.mock('./chats/Chats', async () => {
  const { useContext, useEffect } = await import('react');
  const { ReconnectContext } = await import('./components/use-retried-read');
  const { useNotice } = await import('./components/action-notice');
  const { useWayBack } = await import('./components/came-from');
  return {
    Chats: (props: {
      phoneHomeSignal?: number;
      onJumpToWaiting?: () => void;
      onOpenSettings?: (section: 'fast-actions') => void;
      openRunId?: string | null;
      onRunOpened?: () => void;
      onActiveRunChange?: (runId: string | null) => void;
      onWaitingChange?: (readings: readonly WaitReading[]) => void;
      transcriptPageCap?: number;
      chatSearchSignal?: number;
      command?: { kind: string; seq: number } | null;
      firstLaunchAgent?: string | null;
      onToggleTerminal?: unknown;
      onOpenAgentTerminal?: unknown;
      inbox?: InboxStore | null;
      managerOpen?: boolean;
      onManagerOpenChange?: (open: boolean) => void;
      onSplitChange?: (split: ChatsSplitReport) => void;
      onOpenManagerMessage?: (message: { runId: string; seq: number }) => void;
    }) => {
      // Honours a thread request the way the real screen does: opens it,
      // reports it open, and clears the request.
      const { openRunId, onActiveRunChange, onRunOpened } = props;
      chatsMock.reconnects = useContext(ReconnectContext);
      useEffect(() => {
        if (openRunId) {
          chatsMock.opened.push(openRunId);
          onActiveRunChange?.(openRunId);
          onRunOpened?.();
        }
      }, [openRunId, onActiveRunChange, onRunOpened]);
      // The real screen tells the Inbox which runs it holds and has not opened;
      // until it has, no number is known.
      const { inbox } = props;
      useEffect(() => {
        inbox?.list.set({
          unseen: new Set(),
          unmarked: new Set(),
          known: new Set(),
          systemAsking: [],
        });
      }, [inbox]);
      const notice = useNotice();
      const wayBack = useWayBack('chats', chatsMock.opened.at(-1) ?? null);
      return (
        <>
          {wayBack === null ? null : (
            <button
              type="button"
              aria-label={`Back to ${wayBack.label}`}
              onClick={wayBack.go}
            />
          )}
          <button
            type="button"
            onClick={() =>
              notice.show({ icon: null, title: 'Saved to memory' })
            }>
            show a notice
          </button>
          <output data-slot="manager-open">
            {String(props.managerOpen ?? false)}
          </output>
          <output data-slot="home-signal">{props.phoneHomeSignal ?? 0}</output>
          <output data-slot="chat-search-signal">
            {props.chatSearchSignal ?? 0}
          </output>
          <output data-slot="chat-command">
            {props.command
              ? `${props.command.kind}:${props.command.seq}`
              : 'none'}
          </output>
          <output data-slot="first-launch">
            {props.firstLaunchAgent ?? 'none'}
          </output>
          <output data-slot="terminal-offer">
            {String([
              props.onToggleTerminal !== undefined,
              props.onOpenAgentTerminal !== undefined,
            ])}
          </output>
          <output data-slot="page-cap">
            {props.transcriptPageCap ?? 'none'}
          </output>
          <button
            type="button"
            onClick={() => props.onOpenSettings?.('fast-actions')}>
            manage saved prompts
          </button>
          <button
            type="button"
            onClick={() => props.onWaitingChange?.(chatsMock.waits)}>
            report waits
          </button>
          <button type="button" onClick={() => props.onJumpToWaiting?.()}>
            jump to waiting
          </button>
          <button
            type="button"
            onClick={() =>
              props.onOpenManagerMessage?.({ runId: 'mgr', seq: 12 })
            }>
            open the manager’s hit
          </button>
          <textarea aria-label="mock field" />
          {chatsMock.window}
          <button
            type="button"
            onClick={() =>
              props.onSplitChange?.({ pair: true, managerHidden: false })
            }>
            stand two chats
          </button>
          <button
            type="button"
            onClick={() => {
              props.onManagerOpenChange?.(false);
              props.onActiveRunChange?.(chatsMock.byHand);
            }}>
            open by hand
          </button>
        </>
      );
    },
  };
});
vi.mock('./command-center/manager-pane', async () => {
  const { useState } = await import('react');
  const { Dialog } = await import('./components/ui/dialog');
  return {
    ManagerPane: ({
      open,
      managerMessage,
      onManagerMessageTaken,
    }: ManagerPaneProps) => {
      const [page, setPage] = useState(false);
      return (
        <div data-slot="stub-manager-pane" data-open={open}>
          <output>
            {managerMessage
              ? `${managerMessage.runId}:${managerMessage.seq}`
              : 'none'}
          </output>
          <button type="button" onClick={onManagerMessageTaken}>
            the message was brought on show
          </button>
          <button type="button" onClick={() => setPage(true)}>
            open a page full screen
          </button>
          <Dialog
            open={page}
            onClose={() => setPage(false)}
            title="A page"
            fullScreen>
            <p>its text</p>
          </Dialog>
        </div>
      );
    },
  };
});
const daemonClients = vi.hoisted(() => ({
  live: new Set<object>(),
  reconnectsNow: 0,
}));
vi.mock('./daemon-client', () => ({
  DaemonClient: class {
    constructor(
      _handle: unknown,
      readonly events: {
        onOpen?: () => void;
        onError?: (message: string) => void;
        onClose?: (reason: string) => void;
      },
    ) {}
    connect(): void {
      daemonClients.live.add(this);
    }
    close(): void {
      daemonClients.live.delete(this);
    }
    reconnectNow(): void {
      daemonClients.reconnectsNow += 1;
    }
    readonly teamsChangedListeners: (() => void)[] = [];
    readonly reconnectListeners: (() => void)[] = [];
    isActive(): boolean {
      return daemonClients.live.has(this);
    }
    // The Usage page subscribes on mount, and the tab-bar test opens it.
    onUsageRecorded(): () => void {
      return () => {};
    }
    readonly projectsChangedListeners: ((event: {
      projectId: string;
      textsOnly: boolean;
    }) => void)[] = [];
    onProjectsChanged(
      listener: (event: { projectId: string; textsOnly: boolean }) => void,
    ): () => void {
      this.projectsChangedListeners.push(listener);
      return () => {};
    }
    onAppSettingsChanged(): () => void {
      return () => {};
    }
    onTeamsChanged(listener: () => void): () => void {
      this.teamsChangedListeners.push(listener);
      return () => {};
    }
    onSavedAgentsChanged(): () => void {
      return () => {};
    }
    // A started practice follows its sample threads.
    onRunsChanged(): () => void {
      return () => {};
    }
    onSchedulesChanged(): () => void {
      return () => {};
    }
    onMachinesChanged(): () => void {
      return () => {};
    }
    onKnowledgeChanged(): () => void {
      return () => {};
    }
    onTaskChanged(): () => void {
      return () => {};
    }
    onTriggersChanged(): () => void {
      return () => {};
    }
    onSignInsChanged(): () => void {
      return () => {};
    }
    onSuggestedRepliesChanged(): () => void {
      return () => {};
    }
    onGroupsChanged(): () => void {
      return () => {};
    }
    onPluginsChanged(): () => void {
      return () => {};
    }
    onReconnect(listener: () => void): () => void {
      this.reconnectListeners.push(listener);
      return () => {};
    }
    onFirstConnect(): () => void {
      return () => {};
    }
    readonly mcpChangedListeners: ((event: {
      scope: string | null;
      reason: string;
    }) => void)[] = [];
    onMcpRegistryChanged(
      listener: (event: { scope: string | null; reason: string }) => void,
    ): () => void {
      this.mcpChangedListeners.push(listener);
      return () => {};
    }
    onMemoryChanged(): () => void {
      return () => {};
    }
    onLessonsChanged(): () => void {
      return () => {};
    }
    onBackgroundJobsChanged(): () => void {
      return () => {};
    }
    onResourceAlertsChanged(): () => void {
      return () => {};
    }
    readonly runStatusListeners: ((event: {
      pullRequestMerged?: string;
    }) => void)[] = [];
    onRunStatus(
      listener: (event: { pullRequestMerged?: string }) => void,
    ): () => void {
      this.runStatusListeners.push(listener);
      return () => {};
    }
    onRunDeleted(): () => void {
      return () => {};
    }
    // The shell reads the command center's board for the Chats waiting count.
    onCommandCenterChanged(): () => void {
      return () => {};
    }
    onVerdictAck(): () => void {
      return () => {};
    }
    onSharesChanged(): () => void {
      return () => {};
    }
    onUserItemsChanged(): () => void {
      return () => {};
    }
  },
}));
const runtimeOverride = vi.hoisted(() => ({ remote: null as boolean | null }));
vi.mock('./remote/remote-session', async (importOriginal) => {
  const actual = await importOriginal<typeof remoteSessionModule>();
  return {
    ...actual,
    isRemoteRuntime: () => runtimeOverride.remote ?? actual.isRemoteRuntime(),
    isGuestDevice: () => runtimeOverride.remote ?? actual.isGuestDevice(),
  };
});
vi.mock('./agents/agents-page', () => ({
  AgentsPage: (props: {
    homeSignal?: number;
    onChat?: (agentId: string) => void;
  }) => (
    <>
      <output data-slot="agents-home-signal">{props.homeSignal ?? 0}</output>
      <button type="button" onClick={() => props.onChat?.('a1')}>
        chat with the agent
      </button>
    </>
  ),
}));
vi.mock('./teams/Teams', async () => {
  const { useWayBack } = await import('./components/came-from');
  const BackFromTeam = ({ slug }: { slug: string }) => {
    const wayBack = useWayBack('teams', slug);
    return (
      <button type="button" onClick={() => wayBack?.go()}>
        back from the team
      </button>
    );
  };
  const Teams = (props: TeamsScreenInput) => (
    <>
      <button
        type="button"
        onClick={() => {
          props.onTeamShown?.('crew-b');
          props.onSectionShown?.('triggers');
        }}>
        show a team
      </button>
      <button
        type="button"
        onClick={() => {
          props.onTeamShown?.('crew-a');
          props.onSectionShown?.(null);
        }}>
        show the linked team
      </button>
      <BackFromTeam slug="crew-a" />
      <button
        type="button"
        onClick={() => props.onOpenSettings?.('integrations')}>
        integrations from a team
      </button>
      <output data-slot="teams-home-signal">{props.homeSignal ?? 0}</output>
      <output data-slot="teams-open-request">
        {props.openRequest?.slug ?? ''}
      </output>
      <output data-slot="teams-open-section">
        {props.openRequest?.section ?? ''}
      </output>
    </>
  );
  return { Teams };
});
interface ProjectChoice {
  chosenProjectId: string | null;
  onChooseProject: (projectId: string | null) => void;
}
const tasksMock = vi.hoisted(() => ({
  projectRequests: [] as string[],
  choice: null as ProjectChoice | null,
}));
const scheduledMock = vi.hoisted(() => ({
  choice: null as ProjectChoice | null,
}));
vi.mock('./tasks/Tasks', async (importOriginal) => {
  const actual = await importOriginal<typeof tasksModule>();
  return {
    ...actual,
    Tasks: (props: ComponentProps<typeof actual.Tasks>) => {
      if (props.projectRequest) {
        tasksMock.projectRequests.push(props.projectRequest.projectId);
      }
      tasksMock.choice = props;
      return <actual.Tasks {...props} />;
    },
  };
});
vi.mock('./scheduled/Scheduled', async (importOriginal) => {
  const actual = await importOriginal<typeof scheduledModule>();
  return {
    ...actual,
    Scheduled: (props: ComponentProps<typeof actual.Scheduled>) => {
      scheduledMock.choice = props;
      return <actual.Scheduled {...props} />;
    },
  };
});
const terminalMock = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }));
vi.mock('./terminal/terminal-panel', async () => {
  const { useEffect } = await import('react');
  return {
    TerminalPanel: () => {
      useEffect(() => {
        terminalMock.mounts += 1;
        return () => {
          terminalMock.unmounts += 1;
        };
      }, []);
      return null;
    },
  };
});
vi.mock('./debug/debug-panel', () => ({ DebugPanel: () => null }));

import type { ChangelogRelease } from '../shared/changelog';
import {
  CLI_KINDS,
  type DaemonHandle,
  type DaemonStartPhase,
  DEFAULT_SETTINGS,
  type NotificationActivation,
  type PracticeProgress,
  type Settings,
  type UpdateState,
} from '../shared/contracts';
import type { MenuCommand } from '../shared/shortcuts';
import { boardCard } from './__fixtures__/board-cards';
import { aKnowledgeDocument } from './__fixtures__/knowledge';
import { aRegistryServer } from './__fixtures__/mcp-registry';
import { createPreloadStub } from './__fixtures__/preload-stub';
import { aProject } from './__fixtures__/projects';
import { slackStatus } from './__fixtures__/slack-status';
import { afterPopstate } from './__tests__/after-popstate';
import { mountRoots } from './__tests__/mount-into-document';
import { stubResizeObserver } from './__tests__/stub-resize-observer';
import { App } from './App';
import {
  type CommandCenterCard,
  EpicPhase,
  FetchError,
  type Schedule,
  ScheduleRepeatKind,
  TaskStatus,
  TaskType,
} from './autogenerated';
import type * as changelogDataModule from './changelog/changelog-data';
import { ChangesReviewDialog } from './chats/changes-review-dialog';
import type { GoalClosings } from './chats/goal-drafts';
import { GoalsList } from './chats/goals-list';
import { onPullRequestMerged } from './chats/pull-request-merges';
import { readReviewMemory } from './chats/review-memory';
import type { ChatsSplitReport } from './chats/screen/chats-screen';
import { changesPlanOf } from './chats/use-changes-source';
import { REMOTE_HISTORY_PAGE } from './chats/use-chat-run';
import type { ReviewController } from './chats/use-review-comments';
import type { WaitReading } from './chats/waiting';
import {
  codeAccounts,
  githubAccount,
} from './code-accounts/__tests__/fake-code-api';
import type { InboxStore } from './command-center/inbox-store';
import type { ManagerPaneProps } from './command-center/manager-pane';
import { CoveredAlertStrip } from './components/alert-strip';
import { createLiveValue } from './components/live-value';
import { registerOverlayCloser } from './components/overlay-closers';
import { Dialog } from './components/ui/dialog';
import { KEYBOARD_RISE_MS } from './components/use-soft-keyboard-open';
import { DaemonClient } from './daemon-client';
import type * as remoteSessionModule from './remote/remote-session';
import type * as scheduledModule from './scheduled/Scheduled';
import { aTask } from './tasks/__tests__/fixtures';
import type * as tasksModule from './tasks/Tasks';
import type { TeamsScreenInput } from './teams/screen/teams-screen';
import { teamLibraryWrites } from './teams/team-write-signals';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** The words the lost-connection line leads with; its reason stays behind its "?". */
const NOT_RESPONDING = "Geniro isn't responding.";
const STARTING_LINE = 'Starting Geniro…';
const MAC_LINE = "Your Mac isn't answering.";

let container: HTMLDivElement;
let root: Root;

/**
 * The running test's body, and whether vitest has finished with it. A test
 * that times out is abandoned, not stopped: its body goes on pressing buttons
 * in `container`, which by then holds the NEXT test's App, and that test finds
 * what it looks for gone. `afterEach` lets the body end first.
 */
let body: Promise<void> | null = null;
let testOver = false;
/** This file's `it`, which keeps hold of the body for `afterEach`. */
const it = (name: string, fn: () => Promise<void>): void => {
  test(name, () => (body = fn()));
};

// The first import of the Settings chunk compiles its whole module tree: 1.3s
// on an idle machine and 5–7s at load average 30–80, which a test paying it
// inside its own 5s budget ran out of. The Projects chunk is the same. Paid
// once here, where the work is real and bounded; App's own lazy import then
// finds the module loaded.
beforeAll(async () => {
  await Promise.all([
    import('./settings/Settings'),
    import('./projects/Projects'),
  ]);
}, 60_000);

/** jsdom ships no `matchMedia`; the shell asks it for the narrow layout. */
function stubMatchMedia(narrow: boolean): void {
  window.matchMedia = (query: string) => ({
    matches: narrow,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  });
}

beforeEach(() => {
  testOver = false;
  ({ root, container } = openRoot());
  stubMatchMedia(false);
});

afterEach(async () => {
  testOver = true;
  // Its outcome was the test's to report; here it only has to have ended.
  await body?.catch(() => undefined);
  body = null;
  delete (window as { geniro?: unknown }).geniro;
  runtimeOverride.remote = null;
  // A test that navigates leaves its hash behind, and the next App would open
  // on that screen rather than the one its test is about.
  history.replaceState(null, '', '/');
});

const openRoot = mountRoots();

const flush = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
};

/** Lets the app work until `done` holds; a test that never gets there ends at its own timeout. */
const waitUntil = async (done: () => boolean): Promise<void> => {
  while (!testOver && !done()) {
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    });
  }
};

const HANDLE: DaemonHandle = {
  host: '127.0.0.1',
  port: 1,
  token: 't',
  version: '0.0.0',
  startedAt: '2026-01-01T00:00:00.000Z',
};

const WEEKLY: Schedule = {
  id: 's1',
  projectId: 'p1',
  name: 'Weekly check',
  prompt: 'Check for outdated dependencies',
  target: {
    agentKind: null,
    teamSlug: null,
    agentId: null,
    model: null,
    effort: null,
    contextWindow: null,
    modelParameters: {},
    approval: 'auto',
    configDir: null,
    location: null,
  },
  repeat: {
    kind: ScheduleRepeatKind.Daily,
    time: '09:00',
    date: null,
    weekday: null,
    everyHours: null,
  },
  enabled: true,
  pausedReason: null,
  failureStreak: 0,
  nextFireAt: '2099-01-01T09:00:00.000Z',
  missed: null,
  pausedNotifiedAt: null,
  lastRun: null,
  busy: null,
  busyRun: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const startupScreen = (): HTMLElement | null =>
  container.querySelector<HTMLElement>('[data-slot="startup-screen"]');

interface SocketEvents {
  onOpen?: () => void;
  onError?: (message: string) => void;
  onClose?: (reason: string) => void;
}

const socketEvent = async (
  fire: (events: SocketEvents) => void,
): Promise<void> => {
  const client = [...daemonClients.live].at(-1) as { events: SocketEvents };
  await act(async () => {
    fire(client.events);
  });
  await flush();
};

const failSocket = (): Promise<void> =>
  socketEvent((events) =>
    events.onError?.('websocket error (127.0.0.1:47615)'),
  );

const alertStrip = (): HTMLElement | null =>
  container.querySelector<HTMLElement>('[data-slot="alert-strip"]');

const buttonNamed = (label: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === label,
  );

/** A thread whose finished turn still waits on a decision, so it counts as needing the user. */
const needing = (runId: string): CommandCenterCard =>
  boardCard(runId, {
    column: 'done',
    outcome: { summary: 'Done', needsYou: 'Merge the pull request' },
  });

/** The daemon's answers to every source of the Inbox: the board holds these threads and nothing else waits. */
function inboxAnswer(
  url: string,
  cards: readonly CommandCenterCard[],
): Response | null {
  const answers: readonly (readonly [string, unknown])[] = [
    [
      '/v1/command-center/board',
      {
        generatedAt: '2026-10-21T10:05:00.000Z',
        manager: null,
        managerAwaiting: null,
        managerFailed: null,
        pendingStarts: 0,
        cards,
      },
    ],
    ['/v1/command-center/notices', { notices: [], doneDismissals: [] }],
    ['/v1/memories?', { memories: [], tracks: [], next: null }],
    ['/v1/lessons/proposals', { proposals: [] }],
    ['/v1/knowledge?', { documents: [], next: null, meaningNote: null }],
    ['/v1/attention/items', { items: [] }],
  ];
  const answer = answers.find(([path]) => url.includes(path));
  return answer
    ? new Response(JSON.stringify(answer[1]), {
        headers: { 'content-type': 'application/json' },
      })
    : null;
}

describe('App — the first question to main goes unanswered', () => {
  /** Every answer fails, as a phone's does with no network, until `back`. */
  function offline(): {
    ensureDaemon: ReturnType<typeof vi.fn>;
    back: () => void;
  } {
    runtimeOverride.remote = true;
    let online = false;
    const ensureDaemon = vi.fn(() => new Promise<DaemonHandle>(() => {}));
    window.geniro = createPreloadStub({
      ensureDaemon,
      getStatus: () =>
        online
          ? Promise.resolve({
              onboardingComplete: true,
              daemon: { connected: false, handle: null, migrating: null },
              isPackaged: true,
              appVersion: '1.0.0',
              standLaunch: null,
              twelveHourClock: false,
            })
          : Promise.reject(
              new FetchError(new TypeError('Load failed'), 'no answer'),
            ),
    });
    return {
      ensureDaemon,
      back: () => {
        online = true;
      },
    };
  }

  it('says so with a Retry that opens the app, never a start that goes on for good', async () => {
    const { ensureDaemon, back } = offline();
    await act(async () => {
      root.render(<App />);
    });
    await flush();

    expect(startupScreen()?.dataset.state).toBe('failed');
    expect(startupScreen()?.textContent).toContain('Your Mac isn’t answering');
    expect(ensureDaemon).not.toHaveBeenCalled();

    back();
    await act(async () => {
      buttonNamed('Retry')!.click();
    });
    await flush();

    expect(startupScreen()?.dataset.state).toBe('starting');
    expect(ensureDaemon).toHaveBeenCalledTimes(1);
  });

  it('asks again by itself while the Mac is away, with no press and no news from the device', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { ensureDaemon, back } = offline();
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const wait = async (): Promise<void> => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      await flush();
    };
    await wait();
    expect(startupScreen()?.dataset.state).toBe('failed');

    back();
    await wait();
    expect(startupScreen()?.dataset.state).toBe('starting');
    expect(ensureDaemon).toHaveBeenCalledTimes(1);
  });

  it('asks again by itself once the device is back online', async () => {
    const { ensureDaemon, back } = offline();
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    expect(startupScreen()?.dataset.state).toBe('failed');

    back();
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await flush();

    expect(startupScreen()?.dataset.state).toBe('starting');
    expect(ensureDaemon).toHaveBeenCalledTimes(1);
  });
});

describe('App — while the daemon starts', () => {
  it('shows the startup screen, not the red "not connected" strip, while the launch’s start is in flight', async () => {
    // The launch's start takes seconds on a large profile. Reading the handle
    // mid-boot answered "none", and the shell drew that as a failure banner on
    // every launch.
    let finish: (handle: DaemonHandle) => void = () => undefined;
    const ensureDaemon = vi.fn(
      () =>
        new Promise<DaemonHandle>((resolve) => {
          finish = resolve;
        }),
    );
    window.geniro = createPreloadStub({ ensureDaemon });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    await act(async () => {
      root.render(<App />);
    });
    await flush();

    // Mount JOINS the start rather than reading a handle it does not have yet.
    expect(ensureDaemon).toHaveBeenCalledTimes(1);
    expect(startupScreen()?.dataset.state).toBe('starting');
    expect(container.textContent).not.toContain('Not connected');

    await act(async () => {
      finish(HANDLE);
    });
    await flush();

    expect(startupScreen()).toBeNull();
  });

  it('shows the supervisor’s reason when the start fails, and Retry starts it again', async () => {
    const ensureDaemon = vi
      .fn((): Promise<DaemonHandle> =>
        Promise.reject(new Error('daemon exited during startup (code 1)')),
      )
      .mockImplementationOnce(() =>
        Promise.reject(
          new Error(
            'daemon pid 7 is running but not answering its health check',
          ),
        ),
      );
    window.geniro = createPreloadStub({ ensureDaemon });

    await act(async () => {
      root.render(<App />);
    });
    await flush();

    expect(startupScreen()?.dataset.state).toBe('failed');
    await act(async () => {
      buttonNamed('Details')!.click();
    });
    expect(startupScreen()?.textContent).toContain(
      'not answering its health check',
    );

    await act(async () => {
      buttonNamed('Retry')!.click();
    });
    await flush();

    expect(ensureDaemon).toHaveBeenCalledTimes(2);
    // The second attempt's own reason, not the first one left standing.
    await act(async () => {
      buttonNamed('Details')!.click();
    });
    expect(startupScreen()?.textContent).toContain('exited during startup');
  });

  it('attaches once when the start answers through both the push and the joined ensure', async () => {
    const restarted: ((handle: DaemonHandle) => void)[] = [];
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      onDaemonRestarted: (listener) => {
        restarted.push(listener);
        return () => undefined;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const connects = vi.spyOn(DaemonClient.prototype, 'connect');

    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await act(async () => {
      restarted.forEach((listener) => listener({ ...HANDLE }));
    });
    await flush();

    expect(connects).toHaveBeenCalledTimes(1);
  });
});

describe('App — its daemon effect run again', () => {
  it('opens a new socket when the effect runs again after closing the held one for the same handle', async () => {
    daemonClients.live.clear();
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      onDaemonRestarted: (listener) => {
        listener({ ...HANDLE });
        return () => undefined;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    await act(async () => {
      root.render(
        <StrictMode>
          <App />
        </StrictMode>,
      );
    });
    await flush();

    expect(daemonClients.live.size).toBe(1);
  });

  it('opens a new socket on Retry when the daemon ended the held one and the handle is unchanged', async () => {
    daemonClients.live.clear();
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const [ended] = [...daemonClients.live];
    expect(ended).toBeDefined();
    await failSocket();
    daemonClients.live.delete(ended!);

    await act(async () => {
      buttonNamed('Retry')!.click();
    });
    await flush();

    expect(daemonClients.live.size).toBe(1);
    expect(daemonClients.live.has(ended!)).toBe(false);
  });
});

describe('App — the team library', () => {
  it('counts a write on a teams_changed push, and again when the socket reconnects', async () => {
    daemonClients.live.clear();
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const [client] = [...daemonClients.live] as {
      teamsChangedListeners: (() => void)[];
      reconnectListeners: (() => void)[];
    }[];
    const before = teamLibraryWrites.get();

    await act(async () => {
      client!.teamsChangedListeners.forEach((listener) => listener());
    });
    expect(teamLibraryWrites.get()).toBe(before + 1);

    await act(async () => {
      client!.reconnectListeners.forEach((listener) => listener());
    });
    await flush();
    expect(teamLibraryWrites.get()).toBe(before + 2);
    expect(chatsMock.reconnects).toBe(client);
  });

  it('tells every open list of a merge another device pressed', async () => {
    daemonClients.live.clear();
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    const merged = vi.fn();
    const stop = onPullRequestMerged(merged);
    onTestFinished(() => {
      stop();
      vi.unstubAllGlobals();
    });

    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const [client] = [...daemonClients.live] as {
      runStatusListeners: ((event: { pullRequestMerged?: string }) => void)[];
    }[];
    act(() => {
      for (const listener of client!.runStatusListeners) {
        listener({});
        listener({ pullRequestMerged: 'https://github.com/o/r/pull/1' });
      }
    });

    expect(merged).toHaveBeenCalledExactlyOnceWith(
      'https://github.com/o/r/pull/1',
    );
  });
});

describe('App — What’s new across an in-app update', () => {
  it('records nothing when an update is staged, so the relaunch still opens What’s new', async () => {
    const writes: Partial<Settings>[] = [];
    let pushUpdate: ((state: UpdateState) => void) | null = null;
    window.geniro = createPreloadStub({
      ensureDaemon: () => new Promise<DaemonHandle>(() => {}),
      getStatus: () =>
        Promise.resolve({
          onboardingComplete: true,
          daemon: { connected: false, handle: null, migrating: null },
          isPackaged: true,
          appVersion: '9.0.0',
          standLaunch: null,
          twelveHourClock: false,
        }),
      getSettings: () =>
        Promise.resolve({
          ...DEFAULT_SETTINGS,
          onboardingComplete: true,
          lastSeenChangelogVersion: '9.0.0',
        }),
      updateSettings: (patch) => {
        writes.push(patch);
        return Promise.resolve(DEFAULT_SETTINGS);
      },
      onUpdateState: (listener) => {
        pushUpdate = listener;
        return () => undefined;
      },
    });

    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await act(async () => {
      pushUpdate?.({
        channel: 'stable',
        heldBeta: null,
        phase: 'ready',
        version: '9.1.0',
        currentVersion: '9.1.0',
        progress: null,
        message: null,
        canInstall: true,
        failedPhase: null,
        lastFailure: null,
        environment: {
          os: 'macOS 15.0',
          arch: 'arm64',
          installPath: '/Applications/Geniro.app',
          logPath: '/Users/test/Library/Logs/Geniro/update.log',
        },
      });
    });
    await flush();

    expect(pushUpdate).not.toBeNull();
    expect(
      writes.filter((patch) => 'lastSeenChangelogVersion' in patch),
    ).toEqual([]);
  });
});

describe('App — Look around Geniro', () => {
  const READY = {
    onboardingComplete: true,
    daemon: { connected: false, handle: null, migrating: null },
    isPackaged: true,
    appVersion: '9.0.0',
    standLaunch: null,
    twelveHourClock: false,
  };
  type Overrides = Parameters<typeof createPreloadStub>[0];
  const WHATS_NEW_RELEASE: ChangelogRelease = {
    version: '2.0.0',
    date: '2026-02-01',
    sections: [{ kind: 'new', entries: [{ text: 'A thing that is new' }] }],
  };

  async function boot(
    settings: Partial<Settings>,
    overrides: Overrides = {},
    remote = false,
  ): Promise<void> {
    runtimeOverride.remote = remote;
    window.geniro = createPreloadStub({
      ensureDaemon: () => new Promise<DaemonHandle>(() => {}),
      getStatus: () => Promise.resolve(READY),
      getSettings: () =>
        Promise.resolve({
          ...DEFAULT_SETTINGS,
          onboardingComplete: true,
          lastSeenChangelogVersion: READY.appVersion,
          ...settings,
        }),
      ...overrides,
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await flush();
  }

  const guide = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('[data-slot="geniro-guide"]');

  it('opens once for a profile that finished onboarding and has not seen the guide', async () => {
    await boot({ featureGuideShown: false });

    expect(guide()).not.toBeNull();
  });

  it('stays shut for a profile that has seen the guide', async () => {
    await boot({ featureGuideShown: true });

    expect(guide()).toBeNull();
  });

  it('stays shut while onboarding is still running', async () => {
    await boot(
      { onboardingComplete: false, featureGuideShown: false },
      {
        getStatus: () =>
          Promise.resolve({ ...READY, onboardingComplete: false }),
      },
    );

    expect(guide()).toBeNull();
  });

  it('records featureGuideShown when it is closed', async () => {
    const writes: Partial<Settings>[] = [];
    await boot(
      { featureGuideShown: false },
      {
        updateSettings: (patch) => {
          writes.push(patch);
          return Promise.resolve(DEFAULT_SETTINGS);
        },
      },
    );
    const close = [...document.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Done',
    );

    await act(async () => {
      close?.click();
    });

    expect(writes).toContainEqual({ featureGuideShown: true });
    expect(guide()).toBeNull();
  });

  it('waits while What’s new is open, and opens once it is dismissed', async () => {
    changelogOverride.releases = [WHATS_NEW_RELEASE];
    onTestFinished(() => {
      changelogOverride.releases = null;
    });
    await boot(
      { featureGuideShown: false, lastSeenChangelogVersion: '1.0.0' },
      {
        getStatus: () => Promise.resolve({ ...READY, appVersion: '2.0.0' }),
      },
    );
    const gotIt = () =>
      [...document.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Got it',
      );
    expect(gotIt()).toBeDefined();
    expect(guide()).toBeNull();

    await act(async () => {
      gotIt()?.click();
    });
    await flush();
    await flush();

    expect(guide()).not.toBeNull();
  });

  for (const [press, opens] of [
    ['Later', false],
    ['Start', true],
  ] as const) {
    it(`ignores a guide push while onboarding runs; with Look around chosen, ${press} ${opens ? 'opens' : 'does not open'} the tour`, async () => {
      let pushGuide: (() => void) | null = null;
      let stored: Settings = {
        ...DEFAULT_SETTINGS,
        onboardingComplete: false,
        featureGuideShown: false,
        lastSeenChangelogVersion: READY.appVersion,
        onboardingProgress: {
          step: 'start',
          agent: null,
          route: 'explore',
          teamMethod: 'ai',
          brief: '',
        },
      };
      runtimeOverride.remote = false;
      window.geniro = createPreloadStub({
        ensureDaemon: () => new Promise<DaemonHandle>(() => {}),
        getStatus: () =>
          Promise.resolve({ ...READY, onboardingComplete: false }),
        getSettings: () => Promise.resolve(stored),
        completeOnboarding: () => {
          stored = {
            ...stored,
            onboardingComplete: true,
            featureGuideShown: true,
          };
          return Promise.resolve(stored);
        },
        onOpenGuide: (listener) => {
          pushGuide = listener;
          return () => undefined;
        },
      });
      await act(async () => {
        root.render(<App />);
      });
      await flush();
      await flush();
      expect(
        container.querySelector('[data-slot="onboarding"]'),
      ).not.toBeNull();

      await act(async () => {
        pushGuide?.();
      });
      expect(guide()).toBeNull();

      const finish = [
        ...container.querySelectorAll<HTMLButtonElement>('footer button'),
      ].find((button) => button.textContent?.trim() === press);
      await act(async () => {
        finish?.click();
      });
      await flush();
      await flush();

      expect(container.querySelector('[data-slot="onboarding"]')).toBeNull();
      expect(guide() !== null).toBe(opens);
    });
  }

  it('opens when the Help menu sends the guide channel', async () => {
    let pushGuide: (() => void) | null = null;
    await boot(
      { featureGuideShown: true },
      {
        onOpenGuide: (listener) => {
          pushGuide = listener;
          return () => undefined;
        },
      },
    );
    expect(guide()).toBeNull();

    await act(async () => {
      pushGuide?.();
    });

    expect(guide()).not.toBeNull();
  });
  describe('the practice offer', () => {
    const offer = (): HTMLElement | null =>
      container.querySelector<HTMLElement>('[data-slot="practice-offer"]');
    const buttonIn = (label: string): HTMLButtonElement | undefined =>
      [...(offer()?.querySelectorAll('button') ?? [])].find(
        (button) => button.textContent?.trim() === label,
      );
    const unoffered = {
      ...DEFAULT_SETTINGS.practice,
      offerShown: false,
      startedAt: null,
    };
    const finishedOnboarding: Partial<Settings> = {
      featureGuideShown: true,
      lastChatTarget: 'claude',
      practice: unoffered,
    };

    function bootWithDaemon(
      settings: Partial<Settings>,
      overrides: Overrides = {},
      remote = false,
    ): Promise<void> {
      return boot(
        settings,
        { ensureDaemon: () => Promise.resolve(HANDLE), ...overrides },
        remote,
      );
    }

    /** A daemon that answers what a practice start asks, and counts the threads it makes. */
    function answersPracticeStart(threadsFail = false): {
      threads: () => number;
    } {
      let made = 0;
      vi.stubGlobal(
        'fetch',
        (input: string | URL | Request, init?: RequestInit) => {
          const url = String(input);
          const json = (body: unknown): Promise<Response> =>
            Promise.resolve(
              new Response(JSON.stringify(body), {
                headers: { 'Content-Type': 'application/json' },
              }),
            );
          if (init?.method === 'POST' && url.endsWith('/v1/chats')) {
            if (threadsFail) {
              return Promise.resolve(
                new Response(JSON.stringify({ message: 'boom' }), {
                  status: 500,
                  headers: { 'Content-Type': 'application/json' },
                }),
              );
            }
            made += 1;
            return json({ id: `run-${made}` });
          }
          if (url.endsWith('/v1/groups')) {
            return json([]);
          }
          return Promise.reject(new Error('no daemon in this spec'));
        },
      );
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      return { threads: () => made };
    }

    describe('the title-bar chip', () => {
      const chip = (): HTMLElement | null =>
        container.querySelector<HTMLElement>(
          '[data-slot="practice-title-chip"]',
        );
      const hidden = {
        ...DEFAULT_SETTINGS.practice,
        startedAt: '2026-12-01T09:00:00.000Z',
        panelHidden: true,
        offerShown: true,
      };

      it('shows a hidden practice in the title bar', async () => {
        await bootWithDaemon({ ...finishedOnboarding, practice: hidden });

        expect(chip()).not.toBeNull();
      });

      it('draws no chip once it was removed, the practice still there', async () => {
        await bootWithDaemon({
          ...finishedOnboarding,
          practice: { ...hidden, chipRemoved: true },
        });

        expect(chip()).toBeNull();
      });
    });

    it('is never offered once its chip was removed', async () => {
      await bootWithDaemon({
        ...finishedOnboarding,
        practice: { ...unoffered, chipRemoved: true },
      });

      expect(offer()).toBeNull();
    });

    it('is drawn across the window under the title bar, not inside a column', async () => {
      await bootWithDaemon(finishedOnboarding);

      expect(offer()?.parentElement?.classList.contains('bg-window')).toBe(
        true,
      );
    });

    it('is offered once to a finished profile that has not started the practice', async () => {
      await bootWithDaemon(finishedOnboarding);

      expect(offer()).not.toBeNull();
    });

    it('stays shut once the offer has been answered', async () => {
      await bootWithDaemon({
        featureGuideShown: true,
        practice: { ...unoffered, offerShown: true },
      });

      expect(offer()).toBeNull();
    });

    it('stays shut once a practice has started', async () => {
      await bootWithDaemon({
        featureGuideShown: true,
        practice: { ...unoffered, startedAt: '2026-12-01T09:00:00.000Z' },
      });

      expect(offer()).toBeNull();
    });

    it('stays shut on a paired phone, which runs no practice', async () => {
      await bootWithDaemon(finishedOnboarding, {}, true);

      expect(offer()).toBeNull();
    });

    it('waits behind the guide, and comes once the guide is closed', async () => {
      await bootWithDaemon({ featureGuideShown: false, practice: unoffered });
      expect(guide()).not.toBeNull();
      expect(offer()).toBeNull();

      const close = [...document.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Done',
      );
      await act(async () => {
        close?.click();
      });
      await flush();

      expect(offer()).not.toBeNull();
    });

    it('waits behind What’s new, and comes once it is dismissed', async () => {
      changelogOverride.releases = [WHATS_NEW_RELEASE];
      onTestFinished(() => {
        changelogOverride.releases = null;
      });
      await bootWithDaemon(
        {
          featureGuideShown: true,
          lastSeenChangelogVersion: '1.0.0',
          practice: unoffered,
        },
        {
          getStatus: () => Promise.resolve({ ...READY, appVersion: '2.0.0' }),
        },
      );
      const gotIt = [...document.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Got it',
      );
      expect(gotIt).toBeDefined();
      expect(offer()).toBeNull();

      await act(async () => {
        gotIt?.click();
      });
      await flush();
      await flush();

      expect(offer()).not.toBeNull();
    });

    /** Presses one dismissal control, and checks what the press leaves behind. */
    async function dismissWith(
      press: () => HTMLButtonElement | null | undefined,
    ): Promise<void> {
      const patches: unknown[] = [];
      await bootWithDaemon(finishedOnboarding, {
        patchSettings: (patch) => {
          patches.push(patch);
          return Promise.resolve(DEFAULT_SETTINGS);
        },
      });

      await act(async () => {
        press()?.click();
      });
      await flush();

      expect(patches).toContainEqual(
        expect.objectContaining({
          practice: expect.objectContaining({ offerShown: true }),
        }),
      );
      expect(offer()).toBeNull();
      expect(
        container.querySelector('[data-slot="action-notice"]')?.textContent,
      ).toContain('Find it later in Settings or Help');
    }

    it('Not now hides it, records the offer as answered and says where to find the practice', async () => {
      await dismissWith(() => buttonIn('Not now'));
    });

    it('Start records the offer as answered in the same write that starts the practice, once', async () => {
      let stored: Settings = {
        ...DEFAULT_SETTINGS,
        onboardingComplete: true,
        lastSeenChangelogVersion: READY.appVersion,
        ...finishedOnboarding,
      };
      const practiceWrites: Partial<PracticeProgress>[] = [];
      const createPracticeFolder = vi.fn(() =>
        Promise.resolve({ ok: true as const, path: '/practice/shop-website' }),
      );
      const daemon = answersPracticeStart();
      await bootWithDaemon(finishedOnboarding, {
        getSettings: () => Promise.resolve(stored),
        patchSettings: (patch) => {
          if (patch.practice !== undefined) {
            practiceWrites.push(patch.practice);
            stored = {
              ...stored,
              practice: { ...stored.practice, ...patch.practice },
            };
          }
          return Promise.resolve(stored);
        },
        createPracticeFolder,
      });

      await act(async () => {
        buttonIn('Start')?.click();
      });
      await flush();
      await flush();

      const startWrite = practiceWrites.find(
        (write) => typeof write.startedAt === 'string',
      );
      expect(startWrite).toMatchObject({ offerShown: true });
      expect(
        practiceWrites.filter((write) => write.offerShown === true),
      ).toHaveLength(1);
      expect(stored.practice.offerShown).toBe(true);
      expect(createPracticeFolder).toHaveBeenCalledOnce();
      expect(daemon.threads()).toBe(3);
      expect(offer()).toBeNull();
    });

    it('starts the practice when Help asks and none is running', async () => {
      let pushPractice: (() => void) | null = null;
      const createPracticeFolder = vi.fn(() =>
        Promise.resolve({ ok: true as const, path: '/practice/shop-website' }),
      );
      const daemon = answersPracticeStart();
      await bootWithDaemon(finishedOnboarding, {
        ensureDaemon: () => Promise.resolve(HANDLE),
        createPracticeFolder,
        onOpenPractice: (listener) => {
          pushPractice = listener;
          return () => undefined;
        },
      });

      await act(async () => {
        pushPractice?.();
      });
      await flush();
      await flush();

      expect(createPracticeFolder).toHaveBeenCalledOnce();
      expect(daemon.threads()).toBe(3);
    });

    it('offers to remove what the last practice left before Help starts a new one', async () => {
      let pushPractice: (() => void) | null = null;
      const createPracticeFolder = vi.fn(() =>
        Promise.resolve({ ok: true as const, path: '/practice/shop-website' }),
      );
      const json = (body: unknown): Promise<Response> =>
        Promise.resolve(
          new Response(JSON.stringify(body), {
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      let made = 0;
      vi.stubGlobal(
        'fetch',
        (input: string | URL | Request, init?: RequestInit) => {
          const { pathname } = new URL(String(input));
          if (pathname.endsWith('/v1/groups')) {
            return json([{ id: 'g1', name: 'Billing' }]);
          }
          if (init?.method === 'POST' && pathname.endsWith('/v1/chats')) {
            made += 1;
            return json({ id: `run-${made}` });
          }
          return /\/v1\/(chats|projects|teams)$/.test(pathname)
            ? json([])
            : Promise.reject(new Error('no daemon in this spec'));
        },
      );
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      await bootWithDaemon(
        {
          ...finishedOnboarding,
          practice: {
            ...unoffered,
            offerShown: true,
            startedAt: '2026-12-01T09:00:00.000Z',
            outcome: 'kept',
            sample: {
              ...DEFAULT_SETTINGS.practice.sample,
              folder: '/practice/shop-website',
              groupIds: ['g1'],
            },
          },
        },
        {
          createPracticeFolder,
          onOpenPractice: (listener) => {
            pushPractice = listener;
            return () => undefined;
          },
        },
      );

      await act(async () => {
        pushPractice?.();
      });
      await flush();
      await flush();

      const dialogButton = [
        ...document.querySelectorAll<HTMLButtonElement>(
          '[role="dialog"] button',
        ),
      ].find((button) => button.textContent?.trim() === 'Keep them and start');
      expect(dialogButton).toBeDefined();
      expect(createPracticeFolder).not.toHaveBeenCalled();

      await act(async () => {
        dialogButton?.click();
      });
      await flush();
      await flush();

      expect(createPracticeFolder).toHaveBeenCalledOnce();
      expect(made).toBe(3);
    });

    it('leads a step that needs the sample project to making one while there is none', async () => {
      vi.stubGlobal('fetch', (input: string | URL | Request) =>
        /\/v1\/projects$/.test(new URL(String(input)).pathname)
          ? Promise.resolve(
              new Response('[]', {
                headers: { 'Content-Type': 'application/json' },
              }),
            )
          : Promise.reject(new Error('no daemon in this spec')),
      );
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      await bootWithDaemon({
        ...finishedOnboarding,
        practice: {
          ...unoffered,
          offerShown: true,
          startedAt: '2026-12-01T09:00:00.000Z',
          steps: {
            pin: 'done',
            color: 'done',
            group: 'done',
            project: 'skipped',
          },
          sample: {
            ...DEFAULT_SETTINGS.practice.sample,
            folder: '/practice/shop-website',
          },
        },
      });
      await flush();

      const create = [
        ...container.querySelectorAll<HTMLButtonElement>(
          '[data-slot="practice-panel"] button',
        ),
      ].find(
        (button) =>
          button.querySelector('span > span:not([aria-hidden])')
            ?.textContent === 'Create the sample project',
      );
      expect(create).toBeDefined();
      await act(async () => {
        create?.click();
      });
      await flush();

      expect(
        document.querySelector('[data-slot="practice-coach-heading"]')
          ?.textContent,
      ).toBe('4 of 7 · Create a project');
    });

    it('unhides a started practice when Help asks', async () => {
      let pushPractice: (() => void) | null = null;
      const patches: unknown[] = [];
      await bootWithDaemon(
        {
          featureGuideShown: true,
          practice: {
            ...unoffered,
            offerShown: true,
            startedAt: '2026-12-01T09:00:00.000Z',
            panelHidden: true,
          },
        },
        {
          patchSettings: (patch) => {
            patches.push(patch);
            return Promise.resolve(DEFAULT_SETTINGS);
          },
          onOpenPractice: (listener) => {
            pushPractice = listener;
            return () => undefined;
          },
        },
      );

      await act(async () => {
        pushPractice?.();
      });
      await flush();

      expect(patches).toContainEqual(
        expect.objectContaining({
          practice: expect.objectContaining({ panelHidden: false }),
        }),
      );
    });

    it('ignores a practice push while onboarding runs', async () => {
      let pushPractice: (() => void) | null = null;
      const createPracticeFolder = vi.fn(() =>
        Promise.resolve({ ok: true as const, path: '/practice/shop-website' }),
      );
      const daemon = answersPracticeStart();
      await bootWithDaemon(
        {
          onboardingComplete: false,
          featureGuideShown: false,
          practice: unoffered,
        },
        {
          getStatus: () =>
            Promise.resolve({ ...READY, onboardingComplete: false }),
          ensureDaemon: () => Promise.resolve(HANDLE),
          createPracticeFolder,
          onOpenPractice: (listener) => {
            pushPractice = listener;
            return () => undefined;
          },
        },
      );

      await act(async () => {
        pushPractice?.();
      });
      await flush();
      await flush();

      expect(
        container.querySelector('[data-slot="onboarding"]'),
      ).not.toBeNull();
      expect(createPracticeFolder).not.toHaveBeenCalled();
      expect(daemon.threads()).toBe(0);
    });

    /** The scheduler react-dom itself loaded, so a task queued here joins React's own queue. */
    function reactScheduler(): {
      unstable_scheduleCallback: (
        priority: number,
        task: () => void,
      ) => unknown;
      unstable_NormalPriority: number;
    } {
      const fromSpec = createRequire(import.meta.url);
      return createRequire(fromSpec.resolve('react-dom'))('scheduler') as {
        unstable_scheduleCallback: (
          priority: number,
          task: () => void,
        ) => unknown;
        unstable_NormalPriority: number;
      };
    }

    /**
     * Main answers completeOnboarding only after it restarted the daemon and
     * pushed the new handle, each as its own task; with `realSequence` the
     * press runs outside act, so React flushes those renders' effects on its
     * own schedule, as the app does.
     */
    async function finishOnboardingOnLearnByDoing(
      threadsFail = false,
      realSequence = false,
    ): Promise<{
      createPracticeFolder: () => unknown;
      threads: () => number;
    }> {
      let stored: Settings = {
        ...DEFAULT_SETTINGS,
        onboardingComplete: false,
        featureGuideShown: false,
        lastSeenChangelogVersion: READY.appVersion,
        practice: unoffered,
        onboardingProgress: {
          step: 'start',
          agent: 'claude',
          route: 'practice',
          teamMethod: 'ai',
          brief: '',
        },
      };
      const createPracticeFolder = vi.fn(() =>
        Promise.resolve({ ok: true as const, path: '/practice/shop-website' }),
      );
      const daemon = answersPracticeStart(threadsFail);
      const restartListeners = new Set<(handle: DaemonHandle) => void>();
      runtimeOverride.remote = false;
      window.geniro = createPreloadStub({
        ensureDaemon: () => Promise.resolve(HANDLE),
        onDaemonRestarted: (listener) => {
          restartListeners.add(listener);
          return () => restartListeners.delete(listener);
        },
        getStatus: () =>
          Promise.resolve({ ...READY, onboardingComplete: false }),
        getSettings: () => Promise.resolve(stored),
        detectClis: () =>
          Promise.resolve(
            CLI_KINDS.map((kind) => ({
              kind,
              found: kind === 'claude',
              path: kind === 'claude' ? '/bin/claude' : null,
              version: null,
              loggedIn: null,
              update: {
                available: null,
                latestVersion: null,
                checkUnavailableReason: null,
              },
            })),
          ),
        completeOnboarding: () => {
          stored = {
            ...stored,
            onboardingComplete: true,
            featureGuideShown: true,
            lastChatTarget: 'claude',
          };
          if (!realSequence) {
            return Promise.resolve(stored);
          }
          return new Promise<Settings>((resolve) => {
            setTimeout(() => {
              for (const listener of restartListeners) {
                listener({ ...HANDLE, token: 'restarted' });
              }
              // The answer is React's next task after the render the push
              // queued, as the IPC reply is in the app.
              queueMicrotask(() =>
                queueMicrotask(() => {
                  const scheduler = reactScheduler();
                  scheduler.unstable_scheduleCallback(
                    scheduler.unstable_NormalPriority,
                    () => resolve(stored),
                  );
                }),
              );
            });
          });
        },
        createPracticeFolder,
      });
      await act(async () => {
        root.render(<App />);
      });
      await flush();
      await flush();

      const start = [
        ...container.querySelectorAll<HTMLButtonElement>('footer button'),
      ].find((button) => button.textContent?.trim() === 'Start');
      if (realSequence) {
        const actEnvironment = globalThis as {
          IS_REACT_ACT_ENVIRONMENT?: boolean;
        };
        actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
        // React's scheduler yields once its 5 ms slice is spent, as a busy
        // window does; a clock that runs ahead leaves each commit's effects for
        // a later task, so main's answer can land before they run.
        let clock = performance.now();
        const slowClock = vi
          .spyOn(performance, 'now')
          .mockImplementation(() => (clock += 10));
        try {
          start?.click();
          await vi.waitFor(() => expect(daemon.threads()).toBe(3));
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 200);
          });
        } finally {
          slowClock.mockRestore();
          actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
        }
      } else {
        await act(async () => {
          start?.click();
        });
      }
      await flush();
      await flush();

      return { createPracticeFolder, threads: daemon.threads };
    }

    it('finishing onboarding on Learn by doing starts the practice', async () => {
      const { createPracticeFolder, threads } =
        await finishOnboardingOnLearnByDoing();

      expect(createPracticeFolder).toHaveBeenCalledOnce();
      expect(threads()).toBe(3);
      expect(offer()).toBeNull();
    });

    it('starts the practice exactly once when main restarts the daemon before it answers', async () => {
      const { createPracticeFolder, threads } =
        await finishOnboardingOnLearnByDoing(false, true);

      expect(createPracticeFolder).toHaveBeenCalledOnce();
      expect(threads()).toBe(3);
      expect(offer()).toBeNull();
    });

    it('offers the card with the reason when the practice from onboarding cannot start', async () => {
      await finishOnboardingOnLearnByDoing(true);

      expect(offer()).not.toBeNull();
      expect(offer()?.querySelector('[role="alert"]')).not.toBeNull();
    });

    it('keeps the card and records nothing when Start cannot start the practice', async () => {
      const patches: unknown[] = [];
      answersPracticeStart(true);
      await bootWithDaemon(finishedOnboarding, {
        patchSettings: (patch) => {
          patches.push(patch);
          return Promise.resolve(DEFAULT_SETTINGS);
        },
        createPracticeFolder: () =>
          Promise.resolve({
            ok: true as const,
            path: '/practice/shop-website',
          }),
      });

      await act(async () => {
        buttonIn('Start')?.click();
      });
      await flush();
      await flush();

      expect(offer()).not.toBeNull();
      expect(offer()?.querySelector('[role="alert"]')).not.toBeNull();
      expect(patches).not.toContainEqual(
        expect.objectContaining({
          practice: expect.objectContaining({ offerShown: true }),
        }),
      );
    });

    it('holds a Help press made before the daemon attaches, and starts the practice once it does', async () => {
      let attach: (handle: DaemonHandle) => void = () => undefined;
      let pushPractice: (() => void) | null = null;
      const createPracticeFolder = vi.fn(() =>
        Promise.resolve({ ok: true as const, path: '/practice/shop-website' }),
      );
      const daemon = answersPracticeStart();
      await bootWithDaemon(
        { ...finishedOnboarding, practice: { ...unoffered, offerShown: true } },
        {
          ensureDaemon: () =>
            new Promise<DaemonHandle>((resolve) => {
              attach = resolve;
            }),
          createPracticeFolder,
          onOpenPractice: (listener) => {
            pushPractice = listener;
            return () => undefined;
          },
        },
      );

      await act(async () => {
        pushPractice?.();
      });
      await flush();
      expect(createPracticeFolder).not.toHaveBeenCalled();

      await act(async () => {
        attach(HANDLE);
      });
      await flush();
      await flush();

      expect(createPracticeFolder).toHaveBeenCalledOnce();
      expect(daemon.threads()).toBe(3);
    });
  });

  describe('the MCP migration popup', () => {
    const popup = (): boolean =>
      document.body.textContent?.includes('Bring in MCP servers') ?? false;
    const settled: Partial<Settings> = {
      featureGuideShown: true,
      lastChatTarget: 'claude',
      practice: { ...DEFAULT_SETTINGS.practice, offerShown: true },
      mcpMigrationOffered: false,
    };
    const aServer = {
      key: 'k-linear',
      name: 'linear',
      kind: 'remote',
      target: 'https://mcp.linear.app/mcp',
      signIn: 'oauth',
      secretCount: 0,
      sources: [
        {
          cli: 'claude',
          profile: null,
          profileName: null,
          scope: 'user',
          folder: null,
          name: 'linear',
          file: null,
          moved: false,
          id: 'src-1',
          ticked: true,
        },
      ],
      destination: 'global',
      folder: null,
      projectId: null,
      projectName: null,
      blocked: null,
      keyInDefinition: false,
      nameTaken: false,
      inGeniro: null,
      renamedFrom: null,
      heldIn: [],
    };

    /** A daemon whose CLIs hold these servers; records what discovery was asked. */
    function daemonWith(servers: unknown[]): { asked: () => number } {
      let asked = 0;
      vi.stubGlobal('fetch', (input: string | URL | Request) => {
        const url = String(input);
        const json = (body: unknown): Promise<Response> =>
          Promise.resolve(
            new Response(JSON.stringify(body), {
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        if (url.includes('/v1/mcp-registry/discovered')) {
          asked += 1;
          return json({ servers, unreadable: [] });
        }
        if (url.includes('/v1/mcp-registry/servers')) {
          return json({ servers: [], projectDisabled: [] });
        }
        if (url.endsWith('/v1/teams') || url.endsWith('/v1/groups')) {
          return json([]);
        }
        return Promise.reject(new Error('no daemon in this spec'));
      });
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      return { asked: () => asked };
    }

    function bootReady(
      settings: Partial<Settings>,
      overrides: Overrides = {},
      remote = false,
    ): Promise<void> {
      return boot(
        settings,
        { ensureDaemon: () => Promise.resolve(HANDLE), ...overrides },
        remote,
      );
    }

    it('opens once after the update when the CLIs hold a server to move', async () => {
      daemonWith([aServer]);
      await bootReady(settled);
      await flush();
      await flush();

      expect(popup()).toBe(true);
    });

    it('opens after the guide while the practice offer is unanswered, and the offer waits until it closes', async () => {
      daemonWith([aServer]);
      const offer = (): HTMLElement | null =>
        container.querySelector<HTMLElement>('[data-slot="practice-offer"]');
      await bootReady({
        ...settled,
        featureGuideShown: false,
        practice: {
          ...DEFAULT_SETTINGS.practice,
          offerShown: false,
          startedAt: null,
        },
      });
      await flush();
      expect(popup()).toBe(false);
      const closeGuide = [...document.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Done',
      );
      expect(closeGuide).toBeDefined();

      await act(async () => {
        closeGuide?.click();
      });
      await flush();
      await flush();

      expect(popup()).toBe(true);
      expect(offer()).toBeNull();

      const closeButton = [...document.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label') === 'Close',
      );
      await act(async () => {
        closeButton?.click();
      });
      await flush();
      await flush();

      expect(popup()).toBe(false);
      expect(offer()).not.toBeNull();
    });

    it('offers the terminal on the Mac itself', async () => {
      daemonWith([]);
      await bootReady(settled);
      await flush();

      expect(
        container.querySelector('[data-slot="terminal-offer"]')?.textContent,
      ).toBe('true,true');
    });

    it('stays shut once it has been offered', async () => {
      const daemon = daemonWith([aServer]);
      await bootReady({ ...settled, mcpMigrationOffered: true });
      await flush();

      expect(popup()).toBe(false);
      expect(daemon.asked()).toBe(0);
    });

    it('stays shut when there is nothing to move', async () => {
      const daemon = daemonWith([]);
      await bootReady(settled);
      await flush();
      await flush();

      expect(daemon.asked()).toBeGreaterThan(0);
      expect(popup()).toBe(false);
    });

    it('stays shut when the CLIs hold only copies of servers Geniro has and servers that cannot move', async () => {
      const daemon = daemonWith([
        { ...aServer, inGeniro: 'global/linear' },
        {
          ...aServer,
          key: 'k-figma',
          name: 'figma',
          blocked:
            "Can't be moved: Figma allows only its approved apps. It keeps working in your CLIs.",
        },
      ]);
      await bootReady(settled);
      await flush();
      await flush();

      expect(daemon.asked()).toBeGreaterThan(0);
      expect(popup()).toBe(false);
    });

    it('stays shut on a paired phone', async () => {
      const daemon = daemonWith([aServer]);
      await bootReady(settled, {}, true);
      await flush();

      expect(popup()).toBe(false);
      expect(daemon.asked()).toBe(0);
    });

    it('records mcpMigrationOffered when its X closes it', async () => {
      daemonWith([aServer]);
      const writes: Partial<Settings>[] = [];
      await bootReady(settled, {
        updateSettings: (patch) => {
          writes.push(patch);
          return Promise.resolve(DEFAULT_SETTINGS);
        },
      });
      await flush();
      await flush();
      const closeButton = [...document.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label') === 'Close',
      );
      expect(closeButton).toBeDefined();

      await act(async () => {
        closeButton?.click();
      });
      await flush();

      expect(writes).toContainEqual({ mcpMigrationOffered: true });
      expect(popup()).toBe(false);
    });
  });
});

describe('App — the connection banner’s Retry', () => {
  it('asks main to START the daemon again once a held daemon stops answering', async () => {
    const ensureDaemon = vi
      .fn((): Promise<DaemonHandle> =>
        Promise.reject(
          new Error(
            'daemon pid 7 is running but not answering its health check',
          ),
        ),
      )
      .mockImplementationOnce(() => Promise.resolve(HANDLE));
    window.geniro = createPreloadStub({ ensureDaemon });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await failSocket();
    const retry = buttonNamed('Retry');
    expect(retry).toBeDefined();
    expect(startupScreen()).toBeNull();

    await act(async () => {
      retry!.click();
    });
    await flush();

    expect(ensureDaemon).toHaveBeenCalledTimes(2);
    // The supervisor's reason reaches the banner in words, not as its log line.
    expect(container.textContent).toContain(NOT_RESPONDING);
    expect(container.textContent).toContain('Quit and reopen Geniro.');
    expect(container.textContent).not.toContain('health check');
  });

  it('tries the held socket again at once when a Retry brings the same daemon back', async () => {
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await failSocket();
    const before = daemonClients.reconnectsNow;

    await act(async () => {
      buttonNamed('Retry')!.click();
    });
    await flush();

    expect(daemonClients.reconnectsNow).toBe(before + 1);
  });

  it('leaves a new daemon’s fresh socket alone after a Retry', async () => {
    const ensureDaemon = vi
      .fn((): Promise<DaemonHandle> =>
        Promise.resolve({ ...HANDLE, token: 'after-retry' }),
      )
      .mockImplementationOnce(() => Promise.resolve(HANDLE));
    window.geniro = createPreloadStub({ ensureDaemon });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await failSocket();
    const before = daemonClients.reconnectsNow;

    await act(async () => {
      buttonNamed('Retry')!.click();
    });
    await flush();

    expect(ensureDaemon).toHaveBeenCalledTimes(2);
    expect(daemonClients.reconnectsNow).toBe(before);
  });

  it('says a paired device’s Mac isn’t answering on a socket error, then Starting… once a Retry brings a new daemon up', async () => {
    const ensureDaemon = vi
      .fn((): Promise<DaemonHandle> =>
        Promise.resolve({ ...HANDLE, token: 'after-retry' }),
      )
      .mockImplementationOnce(() => Promise.resolve(HANDLE));
    window.geniro = createPreloadStub({ ensureDaemon });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const first = [...daemonClients.live].at(-1) as {
      events: { onError?: (message: string) => void };
    };
    await act(async () => {
      first.events.onError?.('websocket error (127.0.0.1:47615)');
    });
    await flush();
    expect(container.textContent).toContain(MAC_LINE);

    await act(async () => {
      buttonNamed('Retry')!.click();
    });
    await flush();
    const second = [...daemonClients.live].at(-1) as {
      events: { onError?: (message: string) => void };
    };
    await act(async () => {
      second.events.onError?.('websocket error (127.0.0.1:47615)');
    });
    await flush();

    expect(container.textContent).toContain(STARTING_LINE);
    expect(container.textContent).not.toContain('websocket error');
  });

  it('says Geniro is not responding while the gateway is still being asked, not yet that the Mac is away', async () => {
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.withResolvers<Response>().promise),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const client = [...daemonClients.live].at(-1) as {
      events: { onError?: (message: string) => void };
    };

    await act(async () => {
      client.events.onError?.('websocket error (127.0.0.1:47615)');
    });
    await flush();

    expect(container.textContent).toContain(NOT_RESPONDING);
    expect(container.textContent).not.toContain(MAC_LINE);
  });

  it('says the service is starting while a start another device asked for runs, and the failure once it failed', async () => {
    runtimeOverride.remote = false;
    let follow: ((phase: DaemonStartPhase) => void) | null = null;
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      onDaemonStarting: (listener) => {
        follow = listener;
        return () => undefined;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      runtimeOverride.remote = null;
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const client = [...daemonClients.live].at(-1) as {
      events: { onError?: (message: string) => void };
    };
    await act(async () => {
      client.events.onError?.('websocket error (127.0.0.1:47615)');
    });
    await flush();
    expect(container.textContent).toContain(NOT_RESPONDING);

    await act(async () => {
      follow?.('starting');
    });
    expect(container.textContent).toContain(STARTING_LINE);

    await act(async () => {
      follow?.('failed');
    });
    expect(container.textContent).toContain(NOT_RESPONDING);
    expect(container.textContent).not.toContain(STARTING_LINE);

    await act(async () => {
      follow?.('starting');
      follow?.('started');
    });
    expect(container.textContent).toContain(STARTING_LINE);
  });

  it('on a paired device, tries its socket again at once when a start asked for elsewhere brought the service back', async () => {
    runtimeOverride.remote = true;
    let follow: ((phase: DaemonStartPhase) => void) | null = null;
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      onDaemonStarting: (listener) => {
        follow = listener;
        return () => undefined;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.withResolvers<Response>().promise),
    );
    onTestFinished(() => {
      runtimeOverride.remote = null;
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const client = [...daemonClients.live].at(-1) as {
      events: { onError?: (message: string) => void };
    };
    await act(async () => {
      client.events.onError?.('websocket error (192.168.1.20:47616)');
    });
    await flush();
    const before = daemonClients.reconnectsNow;

    await act(async () => {
      follow?.('starting');
    });
    expect(container.textContent).toContain(STARTING_LINE);
    expect(daemonClients.reconnectsNow).toBe(before);

    await act(async () => {
      follow?.('started');
    });
    expect(daemonClients.reconnectsNow).toBe(before + 1);
    expect(container.textContent).toContain(STARTING_LINE);
  });

  it('asks main to sweep the autopilot on a project change the Mac window hears, never on a text edit', async () => {
    runtimeOverride.remote = false;
    const nudgeAutopilot = vi.fn(() => Promise.resolve());
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      nudgeAutopilot,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      runtimeOverride.remote = null;
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const client = [...daemonClients.live].at(-1) as {
      projectsChangedListeners: ((event: {
        projectId: string;
        textsOnly: boolean;
      }) => void)[];
    };
    const announce = (textsOnly: boolean): void => {
      for (const listener of client.projectsChangedListeners) {
        listener({ projectId: 'p1', textsOnly });
      }
    };

    await act(async () => {
      announce(true);
    });
    expect(nudgeAutopilot).not.toHaveBeenCalled();

    await act(async () => {
      announce(false);
    });
    expect(nudgeAutopilot).toHaveBeenCalledOnce();
  });

  it('words a socket failure on the Mac itself, never as the socket’s own error', async () => {
    runtimeOverride.remote = false;
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      runtimeOverride.remote = null;
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const client = [...daemonClients.live].at(-1) as {
      events: {
        onError?: (message: string) => void;
        onClose?: (reason: string) => void;
      };
    };

    await act(async () => {
      client.events.onError?.('websocket error (127.0.0.1:47615)');
    });
    await flush();
    expect(container.textContent).toContain(NOT_RESPONDING);
    await act(async () => {
      client.events.onClose?.('transport close');
    });
    await flush();

    expect(container.textContent).toContain(NOT_RESPONDING);
    expect(container.textContent).not.toContain('websocket error');
    expect(container.textContent).not.toContain('transport close');
  });

  it('keeps the line, while a daemon that came back without this window’s Retry opens its socket', async () => {
    runtimeOverride.remote = false;
    let restarted: ((handle: DaemonHandle) => void) | null = null;
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      onDaemonRestarted: (listener) => {
        restarted = listener;
        return () => undefined;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      runtimeOverride.remote = null;
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    const first = [...daemonClients.live].at(-1) as {
      events: { onError?: (message: string) => void };
    };
    await act(async () => {
      first.events.onError?.('websocket error (127.0.0.1:47615)');
    });
    await flush();
    expect(container.textContent).toContain(NOT_RESPONDING);

    await act(async () => {
      restarted?.({ ...HANDLE, token: 'came-back' });
    });
    await flush();

    expect(container.textContent).toContain(NOT_RESPONDING);
  });

  it('draws the connection line above the columns, with Retry, and no title bar in a browser', async () => {
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await failSocket();

    const strip = container.querySelector('[data-slot="alert-strip"]');
    const retry = [...(strip?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent?.trim() === 'Retry',
    );
    expect(retry).toBeDefined();
    expect(
      strip!.compareDocumentPosition(container.querySelector('main')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(container.querySelector('[data-slot="titlebar"]')).toBeNull();
  });

  it('hands the lost connection, with its Retry, to the surfaces drawn over the strip', async () => {
    const ensureDaemon = vi.fn(() => Promise.resolve(HANDLE));
    window.geniro = createPreloadStub({ ensureDaemon });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await failSocket();
    const covering = openRoot();
    await act(async () => {
      covering.root.render(<CoveredAlertStrip />);
    });

    expect(covering.container.textContent).toContain(MAC_LINE);
    const retry = [...covering.container.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Retry',
    );
    await act(async () => {
      retry!.click();
    });
    await flush();
    expect(ensureDaemon).toHaveBeenCalledTimes(2);

    await act(async () => {
      root.render(<></>);
    });
    expect(covering.container.textContent).toBe('');
  });
});

describe('App — the connection line on a normal launch', () => {
  const boot = async (
    overrides: Parameters<typeof createPreloadStub>[0] = {},
  ): Promise<void> => {
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      ...overrides,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
  };

  it('draws nothing while the first socket is still opening, on a Mac window', async () => {
    runtimeOverride.remote = false;

    await boot();

    expect(startupScreen()).toBeNull();
    expect(alertStrip()).toBeNull();
    expect(container.textContent).not.toContain('Not connected');
  });

  it('draws nothing while the first socket is still opening, on a paired device', async () => {
    runtimeOverride.remote = true;

    await boot();

    expect(startupScreen()).toBeNull();
    expect(alertStrip()).toBeNull();
    expect(container.textContent).not.toContain('Not connected');
  });

  it('stays silent through the start every launch reports, until the socket opens', async () => {
    runtimeOverride.remote = false;
    let follow: ((phase: DaemonStartPhase) => void) | null = null;
    await boot({
      onDaemonStarting: (listener) => {
        follow = listener;
        return () => undefined;
      },
    });

    await act(async () => {
      follow?.('starting');
    });
    await act(async () => {
      follow?.('started');
    });
    await flush();

    expect(follow).not.toBeNull();
    expect(alertStrip()).toBeNull();
    expect(container.textContent).not.toContain(STARTING_LINE);

    await socketEvent((events) => events.onOpen?.());

    expect(alertStrip()).toBeNull();
  });

  it('draws the line as soon as the first attempt fails', async () => {
    runtimeOverride.remote = false;
    await boot();
    expect(alertStrip()).toBeNull();

    await failSocket();

    expect(alertStrip()?.textContent).toContain(NOT_RESPONDING);
  });

  it('takes the line away when the socket opens, and draws it again when an open socket drops', async () => {
    runtimeOverride.remote = false;
    await boot();
    await failSocket();
    expect(alertStrip()).not.toBeNull();

    await socketEvent((events) => events.onOpen?.());
    expect(alertStrip()).toBeNull();

    await socketEvent((events) => events.onClose?.('transport close'));

    await socketEvent((events) => events.onOpen?.());
    expect(alertStrip()).toBeNull();
  });

  it('says why a daemon that could not be started is not answering, on Settings', async () => {
    history.replaceState(null, '', '#/settings');
    runtimeOverride.remote = false;

    await boot({
      ensureDaemon: () =>
        Promise.reject(new Error('the data migration failed')),
    });

    expect(alertStrip()?.textContent).toContain(NOT_RESPONDING);
    act(() => {
      alertStrip()!
        .querySelector<HTMLButtonElement>(
          'button[aria-label="About what went wrong"]',
        )!
        .click();
    });
    expect(
      document.querySelector('[role="dialog"][aria-label="what went wrong"]')
        ?.textContent,
    ).toContain('the data migration failed');
  });
});

describe('App — the Projects address', () => {
  const backToGallery = (): HTMLButtonElement | null =>
    container.querySelector<HTMLButtonElement>(
      'button[aria-label="Back to projects"]',
    );

  it('shows the gallery when #/projects arrives while a project page is open', async () => {
    history.replaceState(null, '', '#/projects/p1');
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    await act(async () => {
      root.render(<App />);
    });
    await waitUntil(() => backToGallery() !== null);
    expect(backToGallery()).not.toBeNull();

    await act(async () => {
      location.hash = '#/projects';
    });
    await waitUntil(() => backToGallery() === null);
    await flush();

    expect(backToGallery()).toBeNull();
    expect(location.hash).toBe('#/projects');
  });

  it('goes back to the list when Projects is pressed again in the menu', async () => {
    history.replaceState(null, '', '#/projects/p1');
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await waitUntil(() => backToGallery() !== null);

    await act(async () =>
      container
        .querySelector<HTMLElement>('nav [data-nav="projects"]')!
        .click(),
    );
    await flush();
    expect(backToGallery()).toBeNull();
    expect(location.hash).toBe('#/projects');
  });

  it('goes back from a project a link opened to the page the link was pressed on', async () => {
    history.replaceState(null, '', '#/mcp');
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();

    await act(async () => {
      location.hash = '#/projects/p1';
    });
    const back = (): HTMLButtonElement | null =>
      container.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to MCP servers"]',
      );
    await waitUntil(() => back() !== null);
    await act(async () => back()!.click());
    await waitUntil(() => location.hash === '#/mcp');

    expect(location.hash).toBe('#/mcp');
  });
});

describe('App — what needs the user', () => {
  async function boot(hash: string): Promise<ReturnType<typeof vi.fn>> {
    history.replaceState(null, '', hash);
    runtimeOverride.remote = false;
    const dock = vi.fn(() => Promise.resolve());
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      setDockBadge: dock,
    });
    // A decision, a failure and a finish already read: two things need the user.
    const cards = [
      needing('decide'),
      boardCard('broke', { status: 'failed', failure: 'The build broke' }),
      boardCard('read', { column: 'done' }),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const answer = inboxAnswer(String(input), cards);
        return answer
          ? Promise.resolve(answer)
          : Promise.reject(new Error('no daemon in this spec'));
      }),
    );
    onTestFinished(() => {
      runtimeOverride.remote = null;
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    return dock;
  }

  const railCurrent = (): string | null | undefined =>
    container
      .querySelector('[data-slot="main-menu"] button[aria-current="page"]')
      ?.getAttribute('aria-label');

  const managerShown = (): string | null | undefined =>
    container.querySelector('[data-slot="manager-open"]')?.textContent;

  const go = async (hash: string): Promise<void> => {
    await act(async () => {
      location.hash = hash;
    });
    await flush();
  };

  it('gives the rail, the title bar and the Dock the Inbox’s one number, from any page', async () => {
    const dock = await boot('#/settings');
    await act(() => vi.waitFor(() => expect(dock).toHaveBeenLastCalledWith(2)));

    const rail = [
      ...container.querySelectorAll<HTMLButtonElement>('nav button'),
    ].find((button) => button.textContent?.startsWith('Chats'));
    expect(rail?.querySelector('[data-slot="count-badge"]')?.textContent).toBe(
      '2',
    );
    expect(
      container.querySelector('[data-slot="titlebar"]')?.textContent,
    ).toContain('2 need you');
  });

  it('takes a search hit in the manager’s chat to that message there, once', async () => {
    await boot('#/chats');
    const pane = (): HTMLElement | null =>
      container.querySelector('[data-slot="stub-manager-pane"]');
    await act(() => vi.waitFor(() => expect(pane()).not.toBeNull()));
    const message = (): string | null | undefined =>
      pane()?.querySelector('output')?.textContent;
    expect(message()).toBe('none');

    await act(async () => buttonNamed('open the manager’s hit')!.click());
    await flush();

    expect(managerShown()).toBe('true');
    expect(pane()?.dataset.open).toBe('true');
    expect(message()).toBe('mgr:12');

    await act(async () =>
      buttonNamed('the message was brought on show')!.click(),
    );
    expect(message()).toBe('none');
  });

  it('opens the manager on the Chats page for its own address, and closes it for a thread’s', async () => {
    await boot('#/command-center');

    expect(railCurrent()).toMatch(/^Chats/);
    expect(managerShown()).toBe('true');

    await go('#/chats');
    expect(managerShown()).toBe('false');

    await go('#/command-center');
    expect(managerShown()).toBe('true');
  });
});

describe('App — the phone’s navigation', () => {
  it('navigates from a bottom tab bar, with the rail and its old drawer button gone below `sm`', async () => {
    stubMatchMedia(true);
    window.geniro = createPreloadStub();

    await act(async () => {
      root.render(<App />);
    });
    await flush();

    const bar = container.querySelector<HTMLElement>(
      '[data-slot="bottom-tab-bar"]',
    )!;
    const current = (): string | null | undefined =>
      bar
        .querySelector('button[aria-current="page"]')
        ?.getAttribute('aria-label');
    expect(current()).toBe('Chats');
    // The menu stays for wider widths only, and carries no collapse control.
    const rail = container.querySelector('[data-slot="main-menu"]');
    expect(rail).not.toBeNull();
    expect(rail!.closest('[class*="max-sm:hidden"]')).not.toBeNull();
    expect(
      container.querySelector('button[aria-label="Collapse menu"]'),
    ).toBeNull();
    expect(
      container.querySelector('button[aria-label="Expand menu"]'),
    ).toBeNull();
    expect(
      container.querySelector('button[aria-label="Open navigation"]'),
    ).toBeNull();

    await act(async () => {
      bar
        .querySelector<HTMLButtonElement>('button[aria-label="Tasks"]')!
        .click();
    });
    await flush();
    expect(current()).toBe('Tasks');
  });

  it('leaves the Activity glyph out of a phone’s title bar, whose trailing edge is the run-details opener’s', async () => {
    const activity = (): Element | null =>
      container.querySelector('[data-slot="activity-trigger"]');
    runtimeOverride.remote = false;
    // The glyph needs a daemon to read; none answers here.
    const handle: DaemonHandle = {
      host: '127.0.0.1',
      port: 1,
      token: 't',
      version: '0.0.0',
      startedAt: '2026-01-01T00:00:00.000Z',
    };
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(handle),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    stubMatchMedia(false);
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    expect(activity()).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
    root = openRoot(container).root;
    stubMatchMedia(true);
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    expect(activity()).toBeNull();
  });
});

describe('App — a task and its chat', () => {
  it('leads from the chat a task opened back to that task, and from there to its list', async () => {
    stubMatchMedia(false);
    history.replaceState(null, '', '#/chats');
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    const answers: Record<string, unknown> = {
      '/v1/projects': [aProject({ id: 'p1', name: 'One' })],
      '/v1/tasks/reconcile': [
        aTask({ status: TaskStatus.InProgress, runId: 'run-7' }),
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const answer = answers[new URL(url).pathname];
        return answer === undefined
          ? new Promise<Response>(() => {})
          : Response.json(answer);
      }),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const page = (): Element | null =>
      container.querySelector('section[data-slot="task-detail"]');
    const pressOn = async (
      find: () => HTMLElement | null | undefined,
    ): Promise<void> => {
      await waitUntil(() => (find() ?? null) !== null);
      await act(async () => find()!.click());
      await flush();
    };
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await act(async () => {
      location.hash = '#/tasks';
    });
    await pressOn(() =>
      container.querySelector<HTMLElement>('[data-task-id="t1"]'),
    );
    await pressOn(() =>
      [...(page()?.querySelectorAll('button') ?? [])].find(
        (node) => node.textContent?.trim() === 'Open chat',
      ),
    );
    expect(chatsMock.opened.at(-1)).toBe('run-7');
    expect(location.hash).toContain('#/chats');

    const back = (to: string) => () =>
      container.querySelector<HTMLElement>(`[aria-label="Back to ${to}"]`);
    await pressOn(back('the task'));
    await waitUntil(() => page() !== null);
    expect(location.hash).toBe('#/tasks/p1/t1');

    await pressOn(back('Tasks'));
    expect(page()).toBeNull();
    expect(container.querySelector('[data-task-id="t1"]')).not.toBeNull();
  });

  it('takes a task’s popup off the chat it opened, and brings it back with the draft', async () => {
    stubMatchMedia(false);
    history.replaceState(null, '', '#/tasks');
    localStorage.setItem('geniro:task-detail:popup', '1');
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    const answers: Record<string, unknown> = {
      '/v1/projects': [aProject({ id: 'p1', name: 'One' })],
      '/v1/tasks/reconcile': [
        aTask({ status: TaskStatus.InProgress, runId: 'run-7' }),
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const answer = answers[new URL(url).pathname];
        return answer === undefined
          ? new Promise<Response>(() => {})
          : Response.json(answer);
      }),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
      localStorage.removeItem('geniro:task-detail:popup');
    });
    const dialog = (): HTMLElement | null =>
      document.body.querySelector('[role="dialog"]');
    const button = (name: string): HTMLButtonElement | undefined =>
      [...document.body.querySelectorAll('button')].find(
        (node) =>
          node.getAttribute('aria-label') === name ||
          node.textContent?.trim() === name,
      );
    const pressOn = async (
      find: () => HTMLElement | null | undefined,
    ): Promise<void> => {
      await waitUntil(() => (find() ?? null) !== null);
      await act(async () => find()!.click());
      await flush();
    };
    const title = (): HTMLInputElement | null =>
      document.body.querySelector('[aria-label="Task title"]');
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await pressOn(() =>
      container.querySelector<HTMLElement>('[data-task-id="t1"]'),
    );
    await pressOn(() => button('Edit title'));
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(title(), 'Card, renamed');
      title()!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await pressOn(() => button('Open chat'));

    expect(location.hash).toContain('#/chats');
    expect(dialog()).toBeNull();

    await pressOn(() =>
      container.querySelector<HTMLElement>('[aria-label="Back to the task"]'),
    );
    await waitUntil(() => dialog() !== null);

    expect(location.hash).toBe('#/tasks/p1/t1');
    expect(dialog()!.textContent).toContain('Card, renamed');
  });
});

describe('App — a task’s own address', () => {
  const answers: Record<string, unknown> = {
    '/v1/projects': [aProject({ id: 'p1', name: 'One' })],
    '/v1/tasks/reconcile': [aTask()],
  };

  async function boot(address: string): Promise<void> {
    stubMatchMedia(false);
    history.replaceState(null, '', address);
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = answers[new URL(url).pathname];
        return body === undefined
          ? new Promise<Response>(() => {})
          : Response.json(body);
      }),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
  }

  const page = (): Element | null =>
    container.querySelector('section[data-slot="task-detail"]');
  const row = (): HTMLElement | null =>
    container.querySelector('[data-task-id="t1"]');
  const back = (): HTMLElement =>
    page()!.querySelector<HTMLElement>('header button')!;

  it('writes the open task into the address, and takes it out as the page is left', async () => {
    await boot('#/tasks');
    await waitUntil(() => row() !== null);
    await act(async () => row()!.click());
    await flush();

    expect(location.hash).toBe('#/tasks/p1/t1');
    await act(async () => back().click());
    await flush();

    expect(page()).toBeNull();
    expect(location.hash).toBe('#/tasks');
  });

  it('opens the task named by the address it starts at, as a reload does', async () => {
    await boot('#/tasks/p1/t1');
    await waitUntil(() => page() !== null);

    expect(location.hash).toBe('#/tasks/p1/t1');
  });

  it('opens a task a link names, and the way back leads to where the link was pressed', async () => {
    await boot('#/chats');
    await act(async () => {
      location.hash = '#/tasks/p1/t1';
    });
    await flush();
    await waitUntil(() => page() !== null);

    await act(async () =>
      container
        .querySelector<HTMLElement>('[aria-label="Back to Chats"]')!
        .click(),
    );
    await flush();

    expect(location.hash).toContain('#/chats');
  });

  it('keeps reading a project’s link as the list of that project', async () => {
    await boot('#/tasks/p1');
    await waitUntil(() => row() !== null);

    expect(page()).toBeNull();
    expect(location.hash).toBe('#/tasks');
  });

  it('says a task that is not there is gone, and leads back to the list', async () => {
    await boot('#/tasks/p1/nowhere');
    const gone = (): Element | null =>
      container.querySelector('[data-slot="task-missing"]');
    await waitUntil(() => gone() !== null);

    expect(gone()!.textContent).toContain('This task no longer exists');
    expect(location.hash).toBe('#/tasks/p1/nowhere');
    await act(async () =>
      gone()!.querySelector<HTMLElement>('header button')!.click(),
    );
    await flush();

    expect(gone()).toBeNull();
    expect(row()).not.toBeNull();
    expect(location.hash).toBe('#/tasks');
  });

  it('keeps the way back through linked tasks after a browser Back on a wide screen', async () => {
    const bodies = {
      '/v1/projects': answers['/v1/projects'],
      '/v1/tasks/reconcile': [
        aTask({ title: 'Alpha' }),
        aTask({ id: 't2', title: 'Beta' }),
        aTask({ id: 't3', title: 'Gamma' }),
      ],
    };
    stubMatchMedia(false);
    history.replaceState(null, '', '#/tasks');
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = bodies[new URL(url).pathname as keyof typeof bodies];
        return body === undefined
          ? new Promise<Response>(() => {})
          : Response.json(body);
      }),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const title = (): string | undefined =>
      page()?.querySelector('[aria-label="Edit title"]')?.textContent ??
      undefined;
    const link = async (address: string): Promise<void> => {
      await act(async () => {
        location.hash = address;
      });
      await flush();
    };
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await waitUntil(() => row() !== null);
    await act(async () => row()!.click());
    await flush();
    await link('#/tasks/p1/t2');
    await link('#/tasks/p1/t3');

    await afterPopstate(() => history.back(), 'the browser back');
    await flush();
    expect(title()).toBe('Beta');
    await act(async () => back().click());
    await flush();

    expect(title()).toBe('Alpha');
  });

  it('answers a Back onto an address naming another project with Not found again', async () => {
    await boot('#/tasks');
    await waitUntil(() => row() !== null);
    const link = async (address: string): Promise<void> => {
      await act(async () => {
        location.hash = address;
      });
      await flush();
    };
    const missing = (): boolean =>
      container.textContent.includes('This task no longer exists');
    const goBack = async (): Promise<void> => {
      await afterPopstate(() => history.back(), 'the browser back');
      await flush();
    };
    const walk = async (): Promise<void> => {
      await link('#/tasks/p9/t1');
      expect(missing()).toBe(true);
      await link('#/tasks/p1/t1');
      expect(page()).not.toBeNull();

      await goBack();
      expect(missing()).toBe(true);
      expect(page()).toBeNull();
      expect(location.hash).toBe('#/tasks/p9/t1');
    };

    await walk();
    await walk();
  });

  it('does not take a linked card for the one another project’s address names', async () => {
    const bodies = {
      '/v1/projects': answers['/v1/projects'],
      '/v1/tasks/reconcile': [
        aTask({ title: 'Alpha' }),
        aTask({ id: 't2', title: 'Beta' }),
        aTask({ id: 't3', title: 'Gamma' }),
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = bodies[new URL(url).pathname as keyof typeof bodies];
        return body === undefined
          ? new Promise<Response>(() => {})
          : Response.json(body);
      }),
    );
    stubMatchMedia(false);
    history.replaceState(null, '', '#/tasks');
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const title = (): string | undefined =>
      page()?.querySelector('[aria-label="Edit title"]')?.textContent ??
      undefined;
    const link = async (address: string): Promise<void> => {
      await act(async () => {
        location.hash = address;
      });
      await flush();
    };
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await waitUntil(() => row() !== null);
    await act(async () => row()!.click());
    await flush();
    await link('#/tasks/p1/t2');
    await link('#/tasks/p9/t1');
    await link('#/tasks/p1/t3');
    expect(title()).toBe('Gamma');

    await afterPopstate(() => history.back(), 'the browser back');
    await flush();

    expect(location.hash).toBe('#/tasks/p9/t1');
    expect(container.textContent).toContain('This task no longer exists');
  });

  describe('on a phone, through links and Back', () => {
    const initiative = aTask({
      id: 'e1',
      type: TaskType.Epic,
      title: 'Guest payments',
      epic: {
        phase: EpicPhase.Draft,
        needs: null,
        done: 0,
        total: 1,
        proposal: null,
        unmet: null,
        unchecked: null,
        runId: null,
      },
    });
    const bodies: Record<string, unknown> = {
      '/v1/projects': answers['/v1/projects'],
      '/v1/tasks/reconcile': [
        initiative,
        aTask({
          title: 'Alpha',
          parent: { id: 'e1', number: null, title: 'Guest payments' },
        }),
        aTask({ id: 't2', title: 'Beta' }),
        aTask({ id: 't3', title: 'Gamma' }),
        aTask({
          id: 't4',
          title: 'Delta',
          parent: { id: 'e1', number: null, title: 'Guest payments' },
        }),
      ],
      '/v1/epics/e1': {
        taskId: 'e1',
        revision: 0,
        doneWhen: [],
        proposal: null,
        lastDeclined: null,
        check: null,
      },
    };
    const ALPHA = 'Task: Alpha #/tasks/p1/t1';
    const BETA = 'Task: Beta #/tasks/p1/t2';
    const GAMMA = 'Task: Gamma #/tasks/p1/t3';
    const INITIATIVE = 'initiative #/tasks/p1/e1';
    const LIST = 'list #/tasks';

    const shown = (selector: string): HTMLElement | null =>
      [...container.querySelectorAll<HTMLElement>(selector)].find(
        (node) => node.closest('[hidden]') === null,
      ) ?? null;
    const onScreen = (): string => {
      const task = shown('[aria-label^="Task: "]');
      const page =
        task?.getAttribute('aria-label') ??
        (shown('[data-task-id="t2"]')
          ? 'list'
          : shown('[data-task-id="t1"]')
            ? 'initiative'
            : 'other');
      return `${page} ${location.hash}`;
    };
    const pressShown = async (selector: string): Promise<void> => {
      await waitUntil(() => shown(selector) !== null);
      await act(async () => shown(selector)!.click());
      await flush();
    };
    const press = (id: string): Promise<void> =>
      pressShown(`[data-task-id="${id}"]`);
    const link = async (address: string): Promise<void> => {
      await act(async () => {
        location.hash = address;
      });
      await flush();
    };
    const chatsTab = (): Promise<void> =>
      pressShown('[data-slot="bottom-tab-bar"] button[aria-label^="Chats"]');
    const back = async (): Promise<string> => {
      await afterPopstate(() => history.back(), 'the platform back');
      await flush();
      return onScreen();
    };

    async function start(address: string): Promise<void> {
      stubMatchMedia(true);
      history.replaceState(null, '', address);
      window.geniro = createPreloadStub({
        ensureDaemon: () => Promise.resolve(HANDLE),
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          const body = bodies[new URL(url).pathname];
          return body === undefined
            ? new Promise<Response>(() => {})
            : Response.json(body);
        }),
      );
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      await act(async () => {
        root.render(<App />);
      });
      await flush();
    }

    it('goes back from a linked task to the one that linked it, then to the list', async () => {
      await start('#/tasks');
      await press('t1');
      await link('#/tasks/p1/t2');
      expect(onScreen()).toBe(BETA);

      expect(await back()).toBe(ALPHA);
      expect(await back()).toBe(LIST);
    });

    it('goes back one task at a time through a chain of links', async () => {
      await start('#/tasks');
      await press('t1');
      await link('#/tasks/p1/t2');
      await link('#/tasks/p1/t3');
      expect(onScreen()).toBe(GAMMA);

      expect(await back()).toBe(BETA);
      expect(await back()).toBe(ALPHA);
      expect(await back()).toBe(LIST);
    });

    it('does so again for a task opened after an earlier chain was left', async () => {
      await start('#/tasks');
      await press('t1');
      await link('#/tasks/p1/t2');
      expect(await back()).toBe(ALPHA);
      expect(await back()).toBe(LIST);

      await press('t1');
      await link('#/tasks/p1/t2');

      expect(await back()).toBe(ALPHA);
      expect(await back()).toBe(LIST);
    });

    it('keeps the initiative under the tasks a link leads through', async () => {
      await start('#/tasks');
      await press('e1');
      await press('t1');
      await link('#/tasks/p1/t2');
      expect(onScreen()).toBe(BETA);

      expect(await back()).toBe(ALPHA);
      expect(await back()).toBe(INITIATIVE);
      expect(await back()).toBe(LIST);
    });

    it('goes back through linked tasks to the chat the first link was in', async () => {
      await start('#/chats');
      await link('#/tasks/p1/t1');
      await link('#/tasks/p1/t2');
      expect(onScreen()).toBe(BETA);

      expect(await back()).toBe(ALPHA);
      expect(await back()).toContain('#/chats');
    });

    it('closes onto the initiative after stepping to its next task from the menu', async () => {
      await start('#/tasks');
      await press('e1');
      await press('t1');
      await pressShown('[data-slot="side-sheet"] [aria-label="More actions"]');
      await act(async () =>
        [...document.body.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
          .find((node) => node.textContent?.includes('Next task'))!
          .click(),
      );
      await flush();
      expect(onScreen()).toBe('Task: Delta #/tasks/p1/t4');

      // The menu left an entry of its own: the app steps back once more, over it.
      await back();
      await waitUntil(() => onScreen() === INITIATIVE);
      expect(onScreen()).toBe(INITIATIVE);
    });

    it('leaves the initiative it opened on Initiatives after a chain of links', async () => {
      const onPage = (): string => {
        const task = shown('[aria-label^="Task: "]');
        const page =
          task?.getAttribute('aria-label') ??
          (shown('[data-board-row][aria-label^="Guest payments"]')
            ? 'list'
            : shown('[data-task-id="t1"]')
              ? 'initiative'
              : 'other');
        return `${page} ${location.hash}`;
      };
      const goBackTo = async (page: string): Promise<void> => {
        await back();
        await waitUntil(() => onPage() === page);
      };
      const chain = async (): Promise<void> => {
        await pressShown('[data-board-row][aria-label^="Guest payments"]');
        await press('t1');
        await link('#/initiatives/p1/t4');
        expect(onPage()).toBe('Task: Delta #/initiatives/p1/t4');

        await goBackTo('Task: Alpha #/initiatives/p1/t1');
        await goBackTo('initiative #/initiatives/p1/e1');
        await goBackTo('list #/initiatives');
      };
      await start('#/tasks');
      await pressShown('[data-section-tab="initiatives"]');

      await chain();
      await chain();
    });

    it('does so when the link leads out of the initiative', async () => {
      await start('#/initiatives');
      await pressShown('[data-board-row][aria-label^="Guest payments"]');
      await press('t1');
      await link('#/initiatives/p1/t2');

      await back();
      expect(shown('[aria-label="Task: Alpha"]')).not.toBeNull();
      await back();
      expect(shown('[aria-label^="Task: "]')).toBeNull();
      expect(location.hash).toBe('#/initiatives/p1/e1');
      await back();
      expect(
        shown('[data-board-row][aria-label^="Guest payments"]'),
      ).not.toBeNull();
      expect(location.hash).toBe('#/initiatives');
    });

    it('restores Not found on a Back to another project’s address, then the list', async () => {
      await start('#/tasks');
      const walk = async (): Promise<void> => {
        await link('#/tasks/p9/t1');
        expect(shown('[data-slot="task-missing"]')).not.toBeNull();
        await link('#/tasks/p1/t1');
        expect(onScreen()).toBe(ALPHA);

        await back();
        expect(shown('[data-slot="task-missing"]')).not.toBeNull();
        expect(shown('[aria-label^="Task: "]')).toBeNull();
        expect(location.hash).toBe('#/tasks/p9/t1');
        expect(await back()).toBe(LIST);
      };

      await walk();
      await walk();
    });

    it('goes back to the task, then its initiative, then the list after a trip to another tab', async () => {
      await start('#/tasks');
      await press('e1');
      await press('t1');
      await chatsTab();

      expect(await back()).toBe(ALPHA);
      expect(await back()).toBe(INITIATIVE);
      expect(await back()).toBe(LIST);
    });
  });
});

describe('App — a dialog on a phone', () => {
  const answers: Record<string, unknown> = {
    '/v1/projects': [aProject({ id: 'p1', name: 'One' })],
    '/v1/tasks/reconcile': [aTask()],
  };
  const named = (label: string): HTMLButtonElement | undefined =>
    [...document.body.querySelectorAll('button')].find(
      (node) =>
        node.textContent?.trim() === label ||
        node.getAttribute('aria-label')?.startsWith(label),
    );
  const dialog = (): Element | null =>
    document.body.querySelector('[role="dialog"]');
  const openCard = async (): Promise<void> => {
    const row = (): HTMLElement | null =>
      document.body.querySelector('[data-task-id="t1"]');
    await waitUntil(() => row() !== null);
    await act(async () => {
      row()!.click();
    });
    await flush();
  };
  const press = async (label: string): Promise<void> => {
    await waitUntil(() => named(label) !== undefined);
    await act(async () => {
      named(label)!.click();
    });
    await flush();
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('closes on the first Back, leaving its card on the board it was opened from', async () => {
    stubMatchMedia(true);
    history.replaceState(null, '', '#/chats');
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = answers[new URL(url).pathname];
        return body === undefined
          ? new Promise<Response>(() => {})
          : Response.json(body);
      }),
    );
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await act(async () => {
      location.hash = '#/tasks';
    });
    await openCard();
    await press('Run task');
    await waitUntil(() => dialog() !== null);

    await afterPopstate(() => history.back(), 'the platform back');
    await flush();

    expect(dialog()).toBeNull();
    expect(location.hash).toBe('#/tasks/p1/t1');
    expect(named('Run task')).toBeDefined();
  });

  it('reads no route from Backs that land under a held dialog, so its screen stays', async () => {
    stubMatchMedia(true);
    history.replaceState(null, '', '#/chats');
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = answers[new URL(url).pathname];
        return body === undefined
          ? new Promise<Response>(() => {})
          : Response.json(body);
      }),
    );
    // jsdom has no Navigation API: one that counts the entries over the first.
    const push = vi.spyOn(history, 'pushState');
    let position: number | null = null;
    const top = (): number => push.mock.calls.length + 1;
    const here = (): number => position ?? top();
    Object.defineProperty(window, 'navigation', {
      configurable: true,
      value: {
        get currentEntry() {
          return { index: here(), key: `${here()}` };
        },
        entries: () =>
          Array.from({ length: top() + 1 }, (_, i) => ({ key: `${i}` })),
        // The current entry moves only once a traversal lands, as in a browser.
        traverseTo: (key: string) => {
          window.addEventListener(
            'popstate',
            () => {
              position = Number(key) === top() ? null : Number(key);
            },
            { once: true, capture: true },
          );
          history.go(Number(key) - here());
          return {};
        },
      },
    });
    try {
      await act(async () => {
        root.render(<App />);
      });
      await flush();
      await act(async () => {
        location.hash = '#/tasks';
      });
      await openCard();
      await press('More actions');
      await press('Delete task…');
      await press('Delete task');
      await waitUntil(() => named('Deleting…') !== undefined);

      const tabs = new Set<string | null | undefined>();
      const watch = new MutationObserver(() => {
        tabs.add(
          document.body
            .querySelector('[data-tab][aria-current="page"]')
            ?.getAttribute('data-tab'),
        );
      });
      watch.observe(document.body, { subtree: true, attributes: true });

      // Presses that queued while the page was busy arrive as one long step.
      const jump = top();
      position = 0;
      await afterPopstate(() => history.go(-jump), 'the queued platform backs');
      await act(async () => {
        await vi.waitFor(() => expect(position).toBeNull());
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 30);
        });
      });

      watch.disconnect();

      expect(tabs).not.toContain('chats');
      expect(location.hash).toBe('#/tasks/p1/t1');
      expect(
        named('Deleting…')?.closest('[role="dialog"]')?.textContent,
      ).toContain('Delete this task?');
    } finally {
      Reflect.deleteProperty(window, 'navigation');
      push.mockRestore();
    }
  });
});

describe('App — phone pages and the tab bar', () => {
  const press = async (label: string): Promise<void> => {
    const button = [...container.querySelectorAll('button')].find(
      (node) =>
        node.textContent?.trim() === label ||
        node.getAttribute('aria-label') === label,
    )!;
    await act(async () => {
      button.click();
    });
    await flush();
  };
  const tabBar = (): Element | null =>
    container.querySelector('[data-slot="bottom-tab-bar"]');
  const phoneBand = (): Element | null =>
    container.querySelector('[data-slot="phone-thread-bar"]');
  const pressTab = async (name: string): Promise<void> => {
    await act(async () => {
      tabBar()!
        .querySelector<HTMLButtonElement>('button[aria-label^="' + name + '"]')!
        .click();
    });
    await flush();
  };
  const pressSectionTab = async (view: string): Promise<void> => {
    await waitUntil(
      () => container.querySelector(`[data-section-tab="${view}"]`) !== null,
    );
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(`[data-section-tab="${view}"]`)!
        .click();
    });
    await flush();
  };
  const sectionsNav = (): Element | null =>
    container.querySelector('nav[aria-label="Settings sections"]');
  /** Whether the phone shows a Settings SECTION rather than the list of them. */
  const sectionOpen = (): boolean =>
    sectionsNav()?.classList.contains('max-sm:hidden') ?? false;
  /** Settings is a lazy chunk: wait for it to replace the Suspense fallback. */
  const waitForSettings = async (): Promise<void> => {
    for (
      let tries = 0;
      tries < 100 && !testOver && !sectionsNav();
      tries += 1
    ) {
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });
      });
    }
    if (!sectionsNav()) {
      throw new Error('Settings never replaced its Suspense fallback');
    }
  };
  const afterPop = async (go: () => void): Promise<void> => {
    await afterPopstate(go);
    await flush();
  };
  /** A link moves the app as a pasted one does: its `hashchange`, in this same tab. */
  const followLink = async (hash: string): Promise<void> => {
    await act(async () => {
      location.hash = hash;
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    });
    await flush();
  };
  const launchAt = async (hash: string): Promise<void> => {
    act(() => root.unmount());
    root = openRoot(container).root;
    history.replaceState(null, '', hash);
    await act(async () => {
      root.render(<App />);
    });
    await flush();
  };
  const currentSection = (): string | null | undefined =>
    sectionsNav()
      ?.querySelector('[aria-current="page"]')
      ?.getAttribute('data-section');
  const currentTab = (): string | null | undefined =>
    tabBar()
      ?.querySelector('button[aria-current="page"]')
      ?.getAttribute('aria-label');
  const teamRequestShown = (): string | null | undefined =>
    container.querySelector('[data-slot="teams-open-request"]')?.textContent;

  beforeEach(async () => {
    // App opens on the view the address names, and an earlier spec leaves
    // its own there.
    tasksMock.projectRequests.length = 0;
    history.replaceState(null, '', '#/chats');
    stubMatchMedia(true);
    const handle: DaemonHandle = {
      host: '127.0.0.1',
      port: 1,
      token: 't',
      version: '0.0.0',
      startedAt: '2026-01-01T00:00:00.000Z',
    };
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(handle),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    await act(async () => {
      root.render(<App />);
    });
    await flush();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens every MCP server from an old Settings link, whatever project the page stood on', async () => {
    await launchAt('#/mcp/p-atlas');
    expect(location.hash).toBe('#/mcp/p-atlas');

    await followLink('#/settings/mcp');

    expect(location.hash).toBe('#/mcp');
    expect(sectionsNav()).toBeNull();
  });

  it('opens every MCP server from its section tab, whatever project the page stood on', async () => {
    await launchAt('#/mcp/p-atlas');
    await pressSectionTab('knowledge');
    expect(location.hash).toBe('#/knowledge');
    expect(currentTab()).toBe('Agents');

    await pressSectionTab('mcp');

    expect(location.hash).toBe('#/mcp');
    expect(currentTab()).toBe('Agents');
  });

  it('opens Usage from the address the statistics page had, and Chats from the one More had', async () => {
    await launchAt('#/stats');
    await waitForSettings();
    expect(sectionOpen()).toBe(true);
    expect(currentSection()).toBe('usage');

    await launchAt('#/more');
    expect(currentTab()).toBe('Chats');
    expect(location.hash).toBe('#/chats');
  });

  it('sends an open chat back to the list on a link to the page More had, and leaves it open on a plain link to Chats', async () => {
    const asked = (): string | null | undefined =>
      container.querySelector('[data-slot="home-signal"]')?.textContent;
    const before = Number(asked());

    await followLink('#/tasks');
    await followLink('#/chats');
    expect(asked()).toBe(String(before));

    await followLink('#/more');
    expect(asked()).toBe(String(before + 1));
    expect(location.hash).toBe('#/chats');
  });

  it('keeps the tab bar on a phone chat page, with no thread band above its header', async () => {
    expect(tabBar()).not.toBeNull();
    expect(phoneBand()).toBeNull();
    expect(
      tabBar()!
        .querySelector('button[aria-current="page"]')
        ?.getAttribute('aria-label'),
    ).toBe('Chats');
  });

  it('puts the tab bar out of sight while a text field holds the focus, in its place until the window shrinks', async () => {
    // `stubMatchMedia(true)` answers every query, the touch screen's
    // `(pointer: coarse)` among them.
    const field = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="mock field"]',
    )!;

    await act(async () => {
      field.focus();
    });
    await flush();
    expect(tabBar()?.hasAttribute('data-held')).toBe(true);
    expect(tabBar()?.querySelector('button')?.classList).toContain('invisible');

    await act(async () => {
      field.blur();
    });
    await flush();
    expect(tabBar()?.hasAttribute('data-held')).toBe(false);
    expect(tabBar()?.querySelector('button')?.classList).not.toContain(
      'invisible',
    );
  });

  it('leaves the tab bar no room once the window is cut for the keyboard, and all of it under a keyboard laid over the window', async () => {
    const viewport = Object.assign(new EventTarget(), {
      offsetTop: 0,
      height: 677,
      scale: 1,
    });
    vi.stubGlobal('visualViewport', viewport);
    const windowHeight = vi
      .spyOn(document.documentElement, 'clientHeight', 'get')
      .mockReturnValue(677);
    const resize = async (window: number): Promise<void> => {
      windowHeight.mockReturnValue(window);
      await act(async () => {
        viewport.height = 342;
        viewport.dispatchEvent(new Event('resize'));
      });
      await flush();
    };
    await launchAt('#/chats');
    const field = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="mock field"]',
    )!;
    await act(async () => {
      field.focus();
    });

    const taken = (): string | undefined =>
      (tabBar() as HTMLElement | null)?.style.getPropertyValue(
        '--keyboard-taken',
      );

    await resize(677);
    expect(taken()).toBe('0px');

    await resize(342);
    expect(taken()).toBe('335px');
    windowHeight.mockRestore();
  });

  it('gives the keyboard the tab bar’s room a step at a time, so the message box never drops as the window shrinks', async () => {
    const viewport = Object.assign(new EventTarget(), {
      offsetTop: 0,
      height: 844,
      scale: 1,
    });
    vi.stubGlobal('visualViewport', viewport);
    const windowHeight = vi
      .spyOn(document.documentElement, 'clientHeight', 'get')
      .mockReturnValue(844);
    await launchAt('#/chats');
    const field = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="mock field"]',
    )!;
    await act(async () => {
      field.focus();
    });
    const barRoom = (): number => {
      const taken = (tabBar() as HTMLElement | null)?.style.getPropertyValue(
        '--keyboard-taken',
      );
      return taken === undefined
        ? 0
        : Math.max(0, 48 - parseFloat(taken || '0'));
    };

    const fieldBottoms = [844 - barRoom()];
    for (const height of [830, 800, 699, 689, 640, 559]) {
      windowHeight.mockReturnValue(height);
      await act(async () => {
        viewport.height = height;
        viewport.dispatchEvent(new Event('resize'));
      });
      await flush();
      fieldBottoms.push(height - barRoom());
    }

    expect(fieldBottoms).toEqual([796, 796, 796, 699, 689, 640, 559]);
    windowHeight.mockRestore();
  });

  it('brings the tab bar back when the keyboard goes away and the message box keeps the focus', async () => {
    // A phone browser's own button puts its keyboard away without a blur.
    const viewport = Object.assign(new EventTarget(), {
      offsetTop: 0,
      height: 677,
      scale: 1,
    });
    vi.stubGlobal('visualViewport', viewport);
    const resize = async (height: number): Promise<void> => {
      await act(async () => {
        viewport.height = height;
        viewport.dispatchEvent(new Event('resize'));
      });
      await flush();
    };
    await launchAt('#/chats');
    const field = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="mock field"]',
    )!;
    await act(async () => {
      field.focus();
    });
    await resize(342);
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, KEYBOARD_RISE_MS);
      });
    });
    expect(tabBar()?.hasAttribute('data-held')).toBe(true);

    await resize(677);

    expect(document.activeElement).toBe(field);
    expect(tabBar()?.hasAttribute('data-held')).toBe(false);
  });

  it('puts the part of the window the keyboard leaves visible on the root while a field holds the focus', async () => {
    const viewport = Object.assign(new EventTarget(), {
      offsetTop: 131,
      height: 449,
    });
    vi.stubGlobal('visualViewport', viewport);
    const field = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="mock field"]',
    )!;
    const published = (): string =>
      document.documentElement.style.getPropertyValue(
        '--visible-viewport-height',
      );

    await act(async () => {
      field.focus();
    });
    await flush();
    expect(published()).toBe('449px');
    expect(
      document.documentElement.style.getPropertyValue('--visible-viewport-top'),
    ).toBe('131px');

    await act(async () => {
      field.blur();
    });
    await flush();
    expect(published()).toBe('');
  });

  it('lays the board out on a phone only while its tab is open', async () => {
    const tasksView = (): Element =>
      container.querySelector('[data-slot="tasks-view"]')!;
    expect(tasksView().classList.contains('hidden')).toBe(true);

    await pressTab('Tasks');
    for (
      let tries = 0;
      tries < 250 && tasksView().classList.contains('hidden');
      tries += 1
    ) {
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });
      });
    }
    expect(tasksView().classList.contains('hidden')).toBe(false);

    await pressTab('Chats');
    expect(tasksView().classList.contains('hidden')).toBe(true);
  });

  it('bumps only the Agents view’s home signal when its tab is pressed again', async () => {
    const signal = (): string | null | undefined =>
      container.querySelector('[data-slot="agents-home-signal"]')?.textContent;
    await pressTab('Agents');
    await waitUntil(() => signal() !== undefined);
    expect(signal()).toBe('0');

    await pressTab('Agents');

    expect(signal()).toBe('1');
    expect(
      container.querySelector('[data-slot="home-signal"]')?.textContent,
    ).toBe('0');
  });

  it('goes back to the list of teams, not to the agents, when the lit tab is pressed on Teams', async () => {
    await followLink('#/teams/stand-team');
    await waitUntil(() => teamRequestShown() !== undefined);

    await pressTab('Agents');

    expect(
      container.querySelector('[data-slot="teams-home-signal"]')?.textContent,
    ).toBe('1');
    expect(location.hash.startsWith('#/teams')).toBe(true);
    expect(
      container.querySelector('[data-slot="agents-home-signal"]'),
    ).toBeNull();
  });

  it('caps the transcript page in a browser, which parses and draws every row it holds', async () => {
    // This suite's runtime has no preload, so `isRemoteRuntime()` reads as the
    // phone's page.
    expect(container.querySelector('[data-slot="page-cap"]')?.textContent).toBe(
      String(REMOTE_HISTORY_PAGE),
    );
  });

  it('offers a paired device no terminal, which only the Mac can open', async () => {
    expect(
      container.querySelector('[data-slot="terminal-offer"]')?.textContent,
    ).toBe('false,false');
  });

  it('sends Chats home when its tab is pressed again — the phone’s way back to the list', async () => {
    const signal = (): string | null | undefined =>
      container.querySelector('[data-slot="home-signal"]')?.textContent;
    expect(signal()).toBe('0');

    await act(async () => {
      tabBar()!
        .querySelector<HTMLButtonElement>('button[aria-label="Chats"]')!
        .click();
    });

    expect(signal()).toBe('1');
  });

  it('answers the phone’s own back gesture in a Settings section by returning to the list of sections', async () => {
    await pressTab('Settings');
    await waitForSettings();
    await press('Saved prompts');
    expect(sectionOpen()).toBe(true);

    // The real traversal, so the shell's `hashchange` handling runs too.
    await afterPop(() => history.back());

    expect(sectionOpen()).toBe(false);
    expect(sectionsNav()).not.toBeNull();
    expect(location.hash).toBe('#/settings');
  });

  it('runs onboarding again over the app, ending no open terminal, and Close setup brings the app back', async () => {
    const shell = (): Element | null | undefined =>
      tabBar()?.closest('[inert]');
    const writes = vi.spyOn(window.geniro, 'updateSettings');
    const onboarding = (): Element | null =>
      container.querySelector('[data-slot="onboarding"]');
    await pressTab('Settings');
    await waitForSettings();
    const unmounts = terminalMock.unmounts;
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-section="general"]')!
        .click();
    });
    await flush();

    await act(async () => {
      [
        ...container.querySelectorAll<HTMLButtonElement>(
          '[data-setting-id="general.runOnboarding"] button',
        ),
      ]
        .find((button) => button.textContent === 'Start')!
        .click();
    });
    await waitUntil(() => onboarding() !== null);
    expect(
      onboarding()
        ?.querySelector('[aria-current="step"]')
        ?.getAttribute('aria-label'),
    ).toContain('Step 1 of 4');
    expect(shell()).not.toBeNull();
    expect(terminalMock.mounts).toBeGreaterThan(0);

    await press('Close setup');
    await waitUntil(() => onboarding() === null);

    expect(onboarding()).toBeNull();
    expect(tabBar()).not.toBeNull();
    expect(shell()).toBeNull();
    expect(terminalMock.unmounts).toBe(unmounts);
    expect(writes).toHaveBeenLastCalledWith({ onboardingProgress: null });
    for (const [patch] of writes.mock.calls) {
      expect(Object.keys(patch)).toEqual(['onboardingProgress']);
    }
  });

  it('goes back from a section to the list through its back header, one history step', async () => {
    await pressTab('Settings');
    await waitForSettings();
    await press('Saved prompts');
    expect(sectionOpen()).toBe(true);

    const back = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Back to Settings"]',
    );
    expect(back).not.toBeNull();
    await afterPop(() => back?.click());
    expect(sectionOpen()).toBe(false);
    expect(location.hash).toBe('#/settings');
  });

  it('reuses the section’s entry after a hop to another tab and back, so one back still reaches the list', async () => {
    const push = vi.spyOn(history, 'pushState');
    await pressTab('Settings');
    await waitForSettings();
    await press('Saved prompts');
    await pressTab('Chats');
    await pressTab('Settings');
    await waitForSettings();
    expect(sectionOpen()).toBe(true);

    expect(push).toHaveBeenCalledTimes(2);
    await afterPop(() => history.back());
    await waitUntil(() => !sectionOpen());
    expect(location.hash).toBe('#/settings');
  });

  it('brings a Back from another tab to the section, and the next Back to the list', async () => {
    await pressTab('Settings');
    await waitForSettings();
    await press('Saved prompts');
    await pressTab('Chats');
    const push = vi.spyOn(history, 'pushState');

    await afterPop(() => history.back());
    await waitUntil(() => sectionOpen());
    expect(push).not.toHaveBeenCalled();
    await afterPop(() => history.back());
    await waitUntil(() => !sectionOpen());
    expect(location.hash).toBe('#/settings');
  });

  it('pushes no history entry for a Settings section on a WIDE window, where sections are not pages', async () => {
    act(() => root.unmount());
    root = openRoot(container).root;
    history.replaceState(null, '', '#/settings');
    stubMatchMedia(false);
    const push = vi.spyOn(history, 'pushState');
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    await waitForSettings();

    await press('Saved prompts');

    expect(push).not.toHaveBeenCalled();
  });

  it('lands a jump from the composer page INSIDE the Settings section, with the tab bar back', async () => {
    // The real jump ("Manage saved prompts") is pressed on the phone's chat
    // page, where the tab bar stays, and flips the view and the section open
    // in ONE commit.
    await press('manage saved prompts');
    await waitForSettings();
    expect(sectionOpen()).toBe(true);
    expect(tabBar()).not.toBeNull();

    await pressTab('Tasks');
    expect(sectionsNav()).toBeNull();
  });

  it('opens the Settings section a link names, on the phone’s section page', async () => {
    await followLink('#/settings/fast-actions');
    await waitUntil(() => sectionsNav() !== null);

    expect(sectionOpen()).toBe(true);
    expect(currentSection()).toBe('fast-actions');
    expect(location.hash).toBe('#/settings/fast-actions');
  });

  it('opens Settings at the GitHub accounts from the link that names them', async () => {
    const scrolled: (string | null)[] = [];
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (): void {
      scrolled.push(this.getAttribute('data-setting-id'));
    };
    try {
      await followLink('#/settings/integrations/github');
      await waitUntil(() => scrolled.length > 0);
    } finally {
      Element.prototype.scrollIntoView = before;
    }

    expect(currentSection()).toBe('integrations');
    expect(scrolled).toEqual(['integrations.github']);
  });

  it('goes to the phone’s list of sections when a link names Settings alone', async () => {
    await pressTab('Settings');
    await waitForSettings();
    await press('Saved prompts');
    expect(sectionOpen()).toBe(true);

    await followLink('#/settings');

    expect(sectionOpen()).toBe(false);
    expect(location.hash).toBe('#/settings');
  });

  it('leaves the view as it is for a Settings section a link names that does not exist', async () => {
    await followLink('#/settings/nowhere');

    expect(sectionsNav()).toBeNull();
    expect(currentTab()).toBe('Chats');
  });

  it('hands the team a link names to the Teams view', async () => {
    await followLink('#/teams/stand-team');
    await waitUntil(() => teamRequestShown() !== undefined);

    expect(teamRequestShown()).toBe('stand-team');
    expect(currentTab()).toBe('Agents');
  });

  it('selects the project a link names on the board', async () => {
    await followLink('#/tasks/p1');
    await waitUntil(() => tasksMock.projectRequests.includes('p1'));

    expect(tasksMock.projectRequests).toContain('p1');
  });

  it('writes the address back to the view when a link opens a team while Teams is on show', async () => {
    await followLink('#/teams');
    await waitUntil(() => teamRequestShown() !== undefined);
    await followLink('#/teams/stand-team');

    expect(teamRequestShown()).toBe('stand-team');
    expect(location.hash).toBe('#/teams');
  });

  it('opens on the Settings section a launch address names', async () => {
    await launchAt('#/settings/fast-actions');
    await waitUntil(() => sectionsNav() !== null);

    expect(sectionOpen()).toBe(true);
    expect(currentSection()).toBe('fast-actions');
  });
});

describe('App — ⇧⌘J to what waits on the user', () => {
  const approval: WaitReading = {
    runId: 'approval',
    state: 'asking',
    since: '2026-10-21T10:01:00.000Z',
  };
  const reply: WaitReading = {
    runId: 'reply',
    state: 'unseen',
    since: '2026-10-21T10:02:00.000Z',
  };

  async function boot(
    cards: readonly CommandCenterCard[] = [],
    preload: Parameters<typeof createPreloadStub>[0] = {},
  ): Promise<void> {
    chatsMock.opened = [];
    runtimeOverride.remote = false;
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      ...preload,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const answer = inboxAnswer(String(input), cards);
        return answer
          ? Promise.resolve(answer)
          : Promise.reject(new Error('no daemon in this spec'));
      }),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
  }

  async function report(waits: readonly WaitReading[]): Promise<void> {
    chatsMock.waits = waits;
    await act(async () => {
      buttonNamed('report waits')!.click();
    });
  }

  async function pressJump(): Promise<void> {
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          metaKey: true,
          shiftKey: true,
          code: 'KeyJ',
          key: 'J',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await flush();
  }

  it('goes round what the count holds, never an unread reply that asks nothing', async () => {
    const decided: WaitReading = {
      runId: 'decided',
      state: 'unseen',
      since: '2026-10-21T10:03:00.000Z',
    };
    await boot([needing('decided')]);
    await report([approval, reply, decided]);
    await act(() =>
      vi.waitFor(() =>
        expect(
          container.querySelector('[data-slot="titlebar"]')?.textContent,
        ).toContain('1 needs you'),
      ),
    );

    await pressJump();
    expect(chatsMock.opened).toEqual(['approval']);

    await pressJump();
    expect(chatsMock.opened).toEqual(['approval', 'decided']);

    await pressJump();
    expect(chatsMock.opened).toEqual(['approval', 'decided', 'approval']);
  });

  async function pressCount(): Promise<void> {
    await act(async () => {
      buttonNamed('jump to waiting')!.click();
    });
    await flush();
  }

  it('opens the most urgent thread the count holds, never a new reply', async () => {
    const decided: WaitReading = {
      runId: 'decided',
      state: 'unseen',
      since: '2026-10-21T10:03:00.000Z',
    };
    await boot([needing('decided')]);
    await report([reply, decided]);
    await act(() =>
      vi.waitFor(() =>
        expect(
          container.querySelector('[data-slot="titlebar"]')?.textContent,
        ).toContain('1 needs you'),
      ),
    );

    await pressCount();

    expect(chatsMock.opened).toEqual(['decided']);
  });

  it('opens the Inbox from the count when no thread is counted in it', async () => {
    await boot();
    await report([reply]);

    await pressCount();

    expect(chatsMock.opened).toEqual([]);
    await act(() =>
      vi.waitFor(() =>
        expect(
          document.querySelector('[data-slot="attention-gallery-empty"]'),
        ).not.toBeNull(),
      ),
    );
  });

  it('leaves the Inbox for the page a link in a card or a notification opens, the one under it too', async () => {
    let activate: Parameters<
      typeof window.geniro.onNotificationActivated
    >[0] = () => undefined;
    await boot([], {
      onNotificationActivated: (callback) => {
        activate = callback;
        return () => undefined;
      },
    });
    await report([]);
    const inboxOpen = (): boolean =>
      document.querySelector('[data-slot="attention-gallery"]') !== null;
    const leaves = async (go: () => void): Promise<void> => {
      await pressCount();
      expect(inboxOpen()).toBe(true);
      await act(async () => go());
      await flush();
      expect(inboxOpen()).toBe(false);
    };

    await leaves(() => {
      location.hash = '#/settings/memory';
    });
    expect(location.hash).toBe('#/settings/memory');

    // As a link to the address already shown does.
    await leaves(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
    expect(location.hash).toBe('#/settings/memory');

    await leaves(() => activate({ kind: 'run', runId: 'finished' }));
    expect(location.hash).toBe('#/chats');
  });

  describe('a window closing after the page under it changed', () => {
    const pressEscape = async (): Promise<void> => {
      await afterPopstate(
        () =>
          document.body.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'Escape',
              bubbles: true,
              cancelable: true,
            }),
          ),
        'Escape',
      );
      await flush();
    };
    const moveTo = async (runId: string | null): Promise<void> => {
      chatsMock.byHand = runId;
      await act(async () => {
        buttonNamed('open by hand')!.click();
      });
      await flush();
    };
    const windows = (): number =>
      document.querySelectorAll('[role="dialog"]').length;

    it('leaves a thread archived from the Inbox closed when the Inbox closes', async () => {
      history.replaceState(null, '', '#/chats/archived');
      await boot();
      await report([]);
      await pressCount();
      await moveTo(null);
      expect(location.hash).toBe('#/chats');

      await pressEscape();

      expect(windows()).toBe(0);
      expect(location.hash).toBe('#/chats');
      expect(chatsMock.opened).toEqual(['archived']);
    });

    it('stays on the thread a notification opened when the manager’s page closes', async () => {
      history.replaceState(null, '', '#/command-center');
      await boot();
      await act(async () => {
        buttonNamed('open a page full screen')!.click();
      });
      await flush();
      await moveTo('finished');
      expect(location.hash).toBe('#/chats/finished');

      await pressEscape();

      expect(windows()).toBe(0);
      expect(location.hash).toBe('#/chats/finished');
      expect(
        container.querySelector('[data-slot="manager-open"]')?.textContent,
      ).toBe('false');
    });
  });

  it('carries on down the queue past a thread the jump opened and the user then dealt with', async () => {
    const second: WaitReading = {
      runId: 'second',
      state: 'asking',
      since: '2026-10-21T10:01:30.000Z',
    };
    const third: WaitReading = {
      runId: 'third',
      state: 'asking',
      since: '2026-10-21T10:02:00.000Z',
    };
    await boot();
    await report([approval, second, third]);

    await pressJump();
    await pressJump();
    expect(chatsMock.opened).toEqual(['approval', 'second']);

    // Answered: the thread on show is working now, and leaves the queue.
    await report([approval, third, { ...second, state: 'working' }]);
    await pressJump();
    expect(chatsMock.opened).toEqual(['approval', 'second', 'third']);
  });

  it('starts again at the longest wait once a thread was opened some other way', async () => {
    const second: WaitReading = {
      runId: 'second',
      state: 'asking',
      since: '2026-10-21T10:02:00.000Z',
    };
    const later: WaitReading = {
      runId: 'later',
      state: 'asking',
      since: '2026-10-21T10:03:00.000Z',
    };
    await boot();
    await report([approval, second, later]);
    await pressJump();
    await pressJump();
    expect(chatsMock.opened).toEqual(['approval', 'second']);
    await report([approval, later]);

    const openByHand = async (runId: string): Promise<void> => {
      chatsMock.byHand = runId;
      await act(async () => {
        buttonNamed('open by hand')!.click();
      });
    };
    await openByHand('elsewhere');
    await openByHand('second');
    await pressJump();

    expect(chatsMock.opened).toEqual(['approval', 'second', 'approval']);
  });

  it('does not re-open the thread on show when it is the only wait', async () => {
    await boot();
    await report([approval]);

    await pressJump();
    await pressJump();

    expect(chatsMock.opened).toEqual(['approval']);
  });
});

describe('App — the menu counts what waits on you', () => {
  const jsonResponse = (body: unknown): Response =>
    new Response(JSON.stringify(body), {
      headers: { 'content-type': 'application/json' },
    });

  async function bootWithCounts(counts: {
    pending: number;
    knowledgeWaiting: number;
    cliUpdates?: number;
    lessonsWaiting?: number;
  }): Promise<void> {
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      detectClis: () =>
        Promise.resolve(
          CLI_KINDS.map((kind, index) => ({
            kind,
            found: true,
            path: `/bin/${kind}`,
            version: '1.0.0',
            loggedIn: null,
            update: {
              available: index < (counts.cliUpdates ?? 0),
              latestVersion: null,
              checkUnavailableReason: null,
            },
          })),
        ),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/v1/memories/review/summary')) {
          return Promise.resolve(jsonResponse({ pending: counts.pending }));
        }
        if (url.includes('/v1/lessons/proposals')) {
          return Promise.resolve(
            jsonResponse({
              proposals: Array.from(
                { length: counts.lessonsWaiting ?? 0 },
                () => ({}),
              ),
            }),
          );
        }
        if (url.includes('/v1/knowledge/counts')) {
          return Promise.resolve(
            jsonResponse({
              places: [],
              active: 0,
              waiting: counts.knowledgeWaiting,
            }),
          );
        }
        const answer = inboxAnswer(url, ['one', 'two', 'three'].map(needing));
        return answer
          ? Promise.resolve(answer)
          : Promise.reject(new Error('no daemon in this spec'));
      }),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
  }

  function railButton(label: string): HTMLButtonElement {
    const button = [
      ...container.querySelectorAll<HTMLButtonElement>('nav button'),
    ].find((candidate) => candidate.textContent?.startsWith(label));
    expect(button, `${label} in the rail`).toBeDefined();
    return button!;
  }

  function railCount(label: string): string | null {
    return (
      railButton(label).querySelector('[data-slot="count-badge"]')
        ?.textContent ?? null
    );
  }

  const railName = (label: string): string | null =>
    railButton(label).getAttribute('aria-label');

  function tabLabel(label: string): string | null {
    const tab = container.querySelector<HTMLButtonElement>(
      `[data-slot="bottom-tab-bar"] button[title^="${label}"]`,
    );
    expect(tab, `${label} in the tab bar`).not.toBeNull();
    return tab!.getAttribute('aria-label');
  }

  it('counts in the menu what waits on you for Chats and for each page once, marks Settings, and counts nothing elsewhere', async () => {
    localStorage.removeItem('geniro:menu-open:agents');
    await bootWithCounts({ pending: 4, knowledgeWaiting: 5 });
    await act(() => vi.waitFor(() => expect(railCount('Chats')).toBe('3')));

    expect(railCount('Tasks')).toBeNull();
    expect(railCount('Knowledge')).toBe('5');
    expect(railCount('Agents')).toBeNull();
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-nav-fold="agents"]')!
        .click(),
    );
    expect(railCount('Agents')).toBe('5');
    expect(railName('Settings')).toBe(
      'Settings, 4 waiting: 4 waiting for your review',
    );
    expect(railCount('Settings')).toBeNull();
    expect(railCount('Projects')).toBeNull();
  });

  it('adds the agent CLIs with an update waiting to what Settings holds', async () => {
    await bootWithCounts({ pending: 4, knowledgeWaiting: 0, cliUpdates: 2 });

    expect(railName('Settings')).toMatch(/^Settings, 6 waiting/);
  });

  it('gives the phone’s tab bar the same counts', async () => {
    stubMatchMedia(true);
    await bootWithCounts({ pending: 4, knowledgeWaiting: 5 });
    await act(() =>
      vi.waitFor(() => expect(tabLabel('Chats')).toBe('Chats, 3 waiting')),
    );

    expect(tabLabel('Tasks')).toBe('Tasks');
    expect(tabLabel('Projects')).toBe('Projects');
    expect(tabLabel('Agents')).toBe('Agents, 5 waiting: 5 documents to review');
    expect(tabLabel('Settings')).toBe(
      'Settings, 4 waiting: 4 waiting for your review',
    );
  });
});

describe('App — the title bar, the chat search and the notice host', () => {
  const jsonResponse = (body: unknown): Response =>
    new Response(JSON.stringify(body), {
      headers: { 'content-type': 'application/json' },
    });
  const lowDisk = {
    id: 'disk-1',
    kind: 'low-disk',
    raisedAt: '2026-10-21T10:00:00.000Z',
    runId: null,
    title: null,
    agentKind: null,
    memberId: null,
    command: null,
    threadRssBytes: null,
    growthBytesPerMinute: null,
    freeDiskBytes: 900_000_000,
    minFreeDiskBytes: 10_000_000_000,
    stoppable: false,
  };

  async function bootAt(
    hash: string,
    remote: boolean,
    alerts: readonly object[] = [],
  ): Promise<void> {
    history.replaceState(null, '', hash);
    runtimeOverride.remote = remote;
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) =>
        String(input).includes('/v1/resource-alerts')
          ? Promise.resolve(jsonResponse({ alerts }))
          : Promise.reject(new Error('no daemon in this spec')),
      ),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
  }

  const waitUntil = async (ready: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 100 && !ready(); tries += 1) {
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });
      });
    }
  };
  const railCurrent = (): string | null | undefined =>
    container
      .querySelector('[data-slot="main-menu"] button[aria-current="page"]')
      ?.getAttribute('aria-label');
  const chatSearchSignal = (): string | null | undefined =>
    container.querySelector('[data-slot="chat-search-signal"]')?.textContent;
  const findButton = (label: string): HTMLButtonElement | undefined =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === label,
    );

  it('draws the title bar with the chat search field on the desktop', async () => {
    await bootAt('#/chats', false);

    expect(container.querySelector('[data-slot="titlebar"]')).not.toBeNull();
    expect(
      container.querySelector('[data-slot="titlebar-search"]')?.textContent,
    ).toContain('Search chats…');
  });

  it('opens the chat search with ⌘K from another view, and switches to Chats', async () => {
    await bootAt('#/tasks', false);
    expect(railCurrent()).toBe('Tasks');

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          metaKey: true,
          code: 'KeyK',
          key: 'k',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await flush();

    expect(railCurrent()).toBe('Chats');
    expect(chatSearchSignal()).toBe('1');
  });

  for (const [keys, code, metaKey] of [
    ['⇧⌘K', 'KeyK', true],
    ['⇧⌘F', 'KeyF', true],
    ['⌃⇧F', 'KeyF', false],
  ] as const) {
    it(`opens the same chat search on ${keys}`, async () => {
      await bootAt('#/tasks', false);

      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            metaKey,
            ctrlKey: !metaKey,
            shiftKey: true,
            code,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      await flush();

      expect(railCurrent()).toBe('Chats');
      expect(chatSearchSignal()).toBe('1');
    });
  }

  it('opens the chat search from the title bar’s field the same way', async () => {
    await bootAt('#/tasks', false);

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-slot="titlebar-search"]')!
        .click();
    });
    await flush();

    expect(railCurrent()).toBe('Chats');
    expect(chatSearchSignal()).toBe('1');
  });

  it('draws an in-app notice inside the window’s main column', async () => {
    await bootAt('#/chats', false);

    await act(async () => {
      buttonNamed('show a notice')!.click();
    });
    await flush();

    const host = container.querySelector('[data-slot="notice-host"]');
    expect(host?.textContent).toContain('Saved to memory');
    expect(container.querySelector('main')!.contains(host)).toBe(true);
  });

  it('offers Open Storage for a low-disk alert on the desktop, and opens Settings on Storage', async () => {
    await bootAt('#/chats', false, [lowDisk]);
    await waitUntil(() => findButton('Open Storage') !== undefined);

    await act(async () => {
      findButton('Open Storage')!.click();
    });
    await waitUntil(
      () =>
        container.querySelector('nav[aria-label="Settings sections"]') !== null,
    );

    expect(
      container
        .querySelector(
          'nav[aria-label="Settings sections"] button[aria-current="page"]',
        )
        ?.textContent?.trim(),
    ).toBe('Storage');
  });

  it('offers no Open Storage in a browser, where the window cannot open its Storage', async () => {
    await bootAt('#/chats', true, [lowDisk]);
    await waitUntil(() => alertStrip() !== null);

    expect(alertStrip()?.textContent).toContain('free on the disk');
    expect(findButton('Open Storage')).toBeUndefined();
  });

  it('hands a disk warning to the surfaces drawn over the strip, and dismissing it there clears both', async () => {
    await bootAt('#/chats', true, [lowDisk]);
    await waitUntil(() => alertStrip() !== null);
    const covering = openRoot();
    await act(async () => {
      covering.root.render(<CoveredAlertStrip />);
    });
    expect(covering.container.textContent).toContain('free on the disk');

    await act(async () => {
      covering.container
        .querySelector<HTMLButtonElement>('[aria-label="Hide alert"]')!
        .click();
    });

    expect(covering.container.textContent).toBe('');
    expect(alertStrip()).toBeNull();
  });

  it('does nothing on ⌘K while no daemon answers, and Settings stays on show', async () => {
    history.replaceState(null, '', '#/settings');
    window.geniro = createPreloadStub({
      ensureDaemon: () => new Promise<DaemonHandle>(() => {}),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    expect(railCurrent()).toBe('Settings');

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          metaKey: true,
          code: 'KeyK',
          key: 'k',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await flush();

    expect(railCurrent()).toBe('Settings');
    expect(chatSearchSignal() ?? '0').toBe('0');
  });
});

describe('App — Settings → Integrations and the teams it starts', () => {
  const named = (label: string): HTMLButtonElement | undefined =>
    [...container.querySelectorAll('button')].find(
      (node) =>
        node.textContent?.trim() === label ||
        node.getAttribute('aria-label') === label,
    );
  const press = async (label: string): Promise<void> => {
    await waitUntil(() => named(label) !== undefined);
    await act(async () => named(label)!.click());
    await flush();
  };
  const CREW_A = { slug: 'crew-a', name: 'Crew A' };
  const FROM_DEV = {
    id: 't1',
    team: CREW_A,
    runs: CREW_A,
    enabled: true,
    placeName: 'dev',
  };

  async function launch(
    hash: string,
    state: 'connected' | 'none',
    triggers: object[],
    others: Record<string, unknown> = {},
  ): Promise<void> {
    history.replaceState(null, '', hash);
    runtimeOverride.remote = false;
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const { pathname } = new URL(
          input instanceof Request ? input.url : String(input),
        );
        const answer =
          pathname === '/v1/slack'
            ? slackStatus({ state })
            : pathname === '/v1/triggers'
              ? { triggers }
              : (others[pathname] ?? null);
        return answer === null
          ? Promise.reject(new Error('not in this spec'))
          : Promise.resolve(Response.json(answer));
      }),
    );
    await act(async () => root.render(<App />));
    await flush();
  }

  const { scrollIntoView } = Element.prototype;
  let scrolledTo: (string | null)[];
  beforeEach(() => {
    scrolledTo = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolledTo.push(this.getAttribute('data-setting-id'));
    };
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
    runtimeOverride.remote = null;
    vi.unstubAllGlobals();
  });

  for (const [when, state, triggers] of [
    ['before Slack is connected', 'none', []],
    ['while only another team starts from Slack', 'connected', [FROM_DEV]],
  ] as const) {
    it(`leads back to the team it was opened from ${when}`, async () => {
      await launch('#/teams', state, [...triggers]);
      await press('show a team');
      await press('integrations from a team');
      expect(location.hash).toBe('#/settings/integrations');
      await waitUntil(
        () =>
          container.querySelector('[data-setting-id~="integrations.slack"]') !==
          null,
      );
      await waitUntil(() => scrolledTo.includes('integrations.slack'));
      await press('Back to the team');
      expect(location.hash).toBe('#/teams');
      expect(
        container.querySelector('[data-slot="teams-open-request"]')
          ?.textContent,
      ).toBe('');
    });
  }

  it('shows the GitHub accounts a project leads to, and leads back to the project', async () => {
    await launch('#/projects/p1', 'none', [], {
      '/v1/projects': [
        aProject({ id: 'p1', name: 'One', githubAccount: 'alex-rivera' }),
      ],
      '/v1/code-accounts': codeAccounts({
        github: { accounts: [githubAccount('alex-rivera')] },
      }),
    });
    const row = (): HTMLButtonElement | null =>
      container.querySelector('[data-slot="code-account-row"] button');
    await waitUntil(() => row() !== null);
    await act(async () => row()!.click());
    const all = [
      ...document.body.querySelectorAll<HTMLElement>('[role="option"], button'),
    ].find((item) => item.textContent?.trim() === 'All accounts');
    await act(async () => all!.click());
    await flush();
    expect(location.hash).toBe('#/settings/integrations');
    await waitUntil(() => scrolledTo.includes('integrations.github'));
    await press('Back to the project');
    expect(location.hash).toBe('#/projects/p1');
  });

  it('opens Integrations at Linear from an empty board, and leads back to it', async () => {
    await launch('#/tasks', 'none', [], {
      '/v1/projects': [aProject({ id: 'p1', name: 'One' })],
      '/v1/tasks/reconcile': [],
      '/v1/mcp-registry/overview': {
        servers: [],
        projects: [{ id: 'p1', name: 'One', disabled: [] }],
        trackers: [],
        redirectUri: null,
      },
    });
    await press('Take tasks from Linear or Jira');
    expect(location.hash).toBe('#/settings/integrations');
    await waitUntil(() => scrolledTo.includes('integrations.linear'));
    await press('Back to Tasks');
    expect(location.hash).toBe('#/tasks');
  });

  it('opens no browser later for a Connect pressed in Take tasks when Integrations was left before it showed', async () => {
    await launch('#/tasks', 'none', [], {
      '/v1/projects': [aProject({ id: 'p1', name: 'One' })],
      '/v1/tasks/reconcile': [],
      '/v1/mcp-registry/overview': {
        servers: [
          aRegistryServer({
            id: 'global/jira',
            name: 'jira',
            tracker: 'jira',
            status: 'needs_sign_in',
          }),
        ],
        projects: [{ id: 'p1', name: 'One', disabled: [] }],
        trackers: [],
        redirectUri: null,
      },
      '/v1/task-trackers/connections': { connections: [] },
    });
    await press('Take tasks');
    const connect = (): HTMLButtonElement | null =>
      document.querySelector('button[aria-label="Connect Linear"]');
    await waitUntil(() => connect() !== null);
    await act(async () => {
      connect()!.click();
      history.replaceState(null, '', '#/chats');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await flush();
    expect(location.hash).toBe('#/chats');

    await act(async () => {
      location.hash = '#/settings/integrations';
    });
    await flush();
    await waitUntil(
      () => container.querySelector('[data-tracker="linear"]') !== null,
    );
    const asked = vi
      .mocked(fetch)
      .mock.calls.map(([input]) =>
        String(input instanceof Request ? input.url : input),
      );
    expect(asked.filter((url) => url.includes('/trackers/'))).toEqual([]);
  });

  it('starts connecting on Integrations the tracker whose Connect was pressed in Take tasks', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    await launch('#/tasks', 'none', [], {
      '/v1/projects': [aProject({ id: 'p1', name: 'One' })],
      '/v1/tasks/reconcile': [],
      '/v1/mcp-registry/overview': {
        servers: [
          aRegistryServer({
            id: 'global/linear',
            name: 'linear',
            tracker: 'linear',
            signIn: 'oauth',
            signedIn: false,
            status: 'needs_sign_in',
          }),
        ],
        projects: [{ id: 'p1', name: 'One', disabled: [] }],
        trackers: [],
        redirectUri: null,
      },
      '/v1/task-trackers/connections': { connections: [] },
      '/v1/mcp-registry/trackers/linear/connect': { name: 'linear' },
      '/v1/mcp-registry/servers/global/linear/sign-in': {
        signInId: 's1',
        authorizeUrl: 'https://auth.example.test/authorize',
        redirectUri: 'http://127.0.0.1:47615/v1/mcp/oauth/callback',
        clientRequired: null,
      },
    });
    await press('Take tasks');
    await waitUntil(
      () =>
        document.querySelector('button[aria-label="Connect Linear"]') !== null,
    );
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Connect Linear"]',
        )!
        .click(),
    );

    const asked = (): string[] =>
      vi
        .mocked(fetch)
        .mock.calls.map(([input]) =>
          String(input instanceof Request ? input.url : input),
        )
        .filter((url) => url.includes('/mcp-registry/'))
        .filter((url) => url.endsWith('/connect') || url.endsWith('/sign-in'))
        .map((url) => new URL(url).pathname);
    await waitUntil(() => asked().length >= 2);
    expect(location.hash).toBe('#/settings/integrations');
    expect(asked()).toEqual([
      '/v1/mcp-registry/trackers/linear/connect',
      '/v1/mcp-registry/servers/global/linear/sign-in',
    ]);
  });

  it('reads the MCP servers at once for a change made while Integrations is on show', async () => {
    await launch('#/settings/integrations', 'none', []);
    const reads = (): number =>
      vi
        .mocked(fetch)
        .mock.calls.filter(([input]) =>
          String(input instanceof Request ? input.url : input).includes(
            '/v1/mcp-registry/overview',
          ),
        ).length;
    await waitUntil(() => reads() > 0);
    const before = reads();
    const client = [...daemonClients.live].at(-1) as {
      mcpChangedListeners: ((event: object) => void)[];
    };
    await act(async () => {
      client.mcpChangedListeners.forEach((listener) =>
        listener({ scope: 'global', reason: 'changed' }),
      );
    });
    await flush();
    expect(reads()).toBeGreaterThan(before);
  });

  it('leads back to the page of the team it was opened from, after a visit to another team', async () => {
    await launch('#/teams', 'connected', [FROM_DEV]);
    const asked = (): (string | null | undefined)[] =>
      ['request', 'section'].map(
        (what) =>
          container.querySelector(`[data-slot="teams-open-${what}"]`)
            ?.textContent,
      );
    await press('show a team');
    await press('integrations from a team');
    const listed = (): HTMLAnchorElement | null =>
      container.querySelector('[data-slot="team-from-slack"]');
    await waitUntil(() => listed() !== null);
    await act(async () => listed()!.click());
    await waitUntil(() => asked()[0] === 'crew-a');
    expect(asked()).toEqual(['crew-a', 'triggers']);
    await press('show the linked team');
    await press('back from the team');
    expect(location.hash).toBe('#/settings/integrations');
    await press('Back to the team');
    expect(asked()).toEqual(['crew-b', 'triggers']);
  });
});

describe('App — a new chat from the Agents page', () => {
  it('opens Chats with the new chat set to that saved agent', async () => {
    history.replaceState(null, '', '#/agents');
    runtimeOverride.remote = false;
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no daemon in this spec'))),
    );
    onTestFinished(() => {
      runtimeOverride.remote = null;
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();

    await act(async () => {
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'chat with the agent')!
        .click();
    });
    await flush();

    expect(
      container.querySelector('[data-slot="first-launch"]')?.textContent,
    ).toBe('agent:a1');
    expect(
      container
        .querySelector('[data-slot="main-menu"] button[aria-current="page"]')
        ?.getAttribute('aria-label'),
    ).toBe('Chats');
  });
});

describe('App — the menu bar’s Claude Code commands', () => {
  async function boot(
    answer: (url: string) => Response | null = () => null,
    overrides: Parameters<typeof createPreloadStub>[0] = {},
  ): Promise<{
    send: (command: MenuCommand) => Promise<void>;
    closeWindow: ReturnType<typeof vi.fn>;
  }> {
    chatsMock.opened = [];
    runtimeOverride.remote = false;
    let listener: ((command: MenuCommand) => void) | null = null;
    const closeWindow = vi.fn(() => Promise.resolve());
    window.geniro = createPreloadStub({
      ensureDaemon: () => Promise.resolve(HANDLE),
      onMenuCommand: (next) => {
        listener = next;
        return () => {
          listener = null;
        };
      },
      closeWindow,
      ...overrides,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const response = answer(String(input));
        return response === null
          ? Promise.reject(new Error('no daemon in this spec'))
          : Promise.resolve(response);
      }),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await act(async () => {
      root.render(<App />);
    });
    await flush();
    return {
      send: async (command) => {
        await act(async () => {
          listener?.(command);
        });
        await flush();
      },
      closeWindow,
    };
  }

  const chatCommand = (): string | null | undefined =>
    container.querySelector('[data-slot="chat-command"]')?.textContent;
  const railCurrent = (): string | null | undefined =>
    container
      .querySelector('[data-slot="main-menu"] button[aria-current="page"]')
      ?.getAttribute('aria-label');

  const menuDrawn = (): string | null | undefined =>
    container
      .querySelector('[data-slot="main-menu"] nav')
      ?.getAttribute('data-slot');
  const menuRow = (view: string): HTMLButtonElement =>
    container.querySelector<HTMLButtonElement>(
      `[data-slot="main-menu"] [data-nav="${view}"]`,
    )!;
  const fold = (section: string): HTMLButtonElement =>
    container.querySelector<HTMLButtonElement>(`[data-nav-fold="${section}"]`)!;
  beforeEach(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('geniro:menu-')) {
        localStorage.removeItem(key);
      }
    }
  });

  it('closes the window on ⌘W when no thread is open, and hands the chat screen nothing', async () => {
    const { send, closeWindow } = await boot();

    await send('close-thread');

    expect(closeWindow).toHaveBeenCalledTimes(1);
    expect(chatCommand()).toBe('none');
  });

  it('hands ⌘W to the chat screen when a thread is open there, and keeps the window', async () => {
    const { send, closeWindow } = await boot();
    chatsMock.byHand = 'run-open';
    await act(async () => {
      buttonNamed('open by hand')!.click();
    });

    await send('close-thread');

    expect(closeWindow).not.toHaveBeenCalled();
    expect(chatCommand()).toBe('close-thread:1');
  });

  it('keeps the window on ⌘W while two chats are open, though the half in use holds a new one', async () => {
    const { send, closeWindow } = await boot();
    await act(async () => {
      buttonNamed('stand two chats')!.click();
    });

    await send('close-thread');

    expect(closeWindow).not.toHaveBeenCalled();
    expect(chatCommand()).toBe('close-thread:1');
  });

  it('opens a new thread on ⌘N, once per press', async () => {
    const { send } = await boot();

    await send('new-thread');
    await send('new-thread');

    expect(chatCommand()).toBe('new-thread:2');
  });

  it('opens Settings on ⌘, and hands ⌘B to the chat screen', async () => {
    const { send } = await boot();

    await send('toggle-sidebar');
    expect(chatCommand()).toBe('toggle-sidebar:1');

    await send('settings');
    expect(railCurrent()).toBe('Settings');
  });

  for (const address of ['#/tasks', '#/scheduled', '#/projects', '#/mcp']) {
    it(`folds the menu to the rail on ⌘B at ${address} and brings it back`, async () => {
      window.location.hash = address;
      const { send } = await boot();
      expect(menuDrawn()).toBe('nav-menu');

      await send('toggle-sidebar');
      expect(menuDrawn()).toBe('nav-rail');

      await send('toggle-sidebar');
      expect(menuDrawn()).toBe('nav-menu');
      expect(chatCommand()).toBe('none');
    });
  }

  it('starts folded where the window is narrower than 1200px, and keeps what was chosen there apart from a wide window', async () => {
    const real = window.matchMedia;
    onTestFinished(() => {
      window.matchMedia = real;
    });
    const at = async (width: number): Promise<void> => {
      window.matchMedia = (query: string) => ({
        ...real(query),
        matches: width <= Number(/max-width: (\d+)px/.exec(query)?.[1] ?? 0),
      });
      await act(async () => {
        root.render(<App key={`at-${width}`} />);
      });
      await flush();
    };
    window.location.hash = '#/tasks';
    const { send } = await boot();

    await at(1199);
    expect(menuDrawn()).toBe('nav-rail');
    await at(1200);
    expect(menuDrawn()).toBe('nav-menu');

    await at(960);
    await send('toggle-sidebar');
    expect(menuDrawn()).toBe('nav-menu');
    await at(1440);
    await send('toggle-sidebar');
    expect(menuDrawn()).toBe('nav-rail');
    await at(961);
    expect(menuDrawn()).toBe('nav-menu');
  });

  it('keeps the keyboard on the same row of the menu when ⌘B folds it', async () => {
    window.location.hash = '#/tasks';
    const { send } = await boot();
    act(() => menuRow('projects').focus());

    await send('toggle-sidebar');
    expect(menuDrawn()).toBe('nav-rail');
    expect(document.activeElement).toBe(menuRow('projects'));
  });

  it('folds the menu and brings it back in a tablet’s browser, which has no title bar', async () => {
    window.location.hash = '#/tasks';
    await boot();
    runtimeOverride.remote = true;
    onTestFinished(() => {
      runtimeOverride.remote = false;
    });
    await act(async () => {
      root.render(<App key="tablet" />);
    });
    await flush();
    const toggle = (): HTMLButtonElement =>
      container.querySelector<HTMLButtonElement>(
        '[data-slot="main-menu"] [data-slot="menu-toggle"]',
      )!;

    expect(menuDrawn()).toBe('nav-menu');
    await act(async () => toggle().click());
    expect(menuDrawn()).toBe('nav-rail');
    await act(async () => toggle().click());
    expect(menuDrawn()).toBe('nav-menu');
  });

  it('hides the list of settings on ⌘B there, and leaves the menu as it is', async () => {
    window.location.hash = '#/settings/general';
    const { send } = await boot();
    const hidden = (): string | null =>
      localStorage.getItem('geniro:column-hidden:settings');

    await send('toggle-sidebar');
    expect(hidden()).toBe('1');
    expect(menuDrawn()).toBe('nav-menu');

    await send('toggle-sidebar');
    expect(hidden()).toBe('0');
  });

  it('keeps the menu for a profile that had put a section’s old column away', async () => {
    localStorage.setItem('geniro:column-hidden:tasks-menu', '1');
    localStorage.setItem('geniro:column-hidden:agents-menu', '1');
    window.location.hash = '#/tasks';
    await boot();

    expect(menuDrawn()).toBe('nav-menu');
    expect(menuRow('scheduled').closest('[inert]')).toBeNull();
  });

  it('keeps a folded section folded over a link into it and over a restart, and still shows the page on show', async () => {
    window.location.hash = '#/chats';
    await boot();
    await act(async () => fold('agents').click());

    await act(async () => {
      window.location.hash = '#/knowledge';
    });
    await flush();
    const shown = (): (string | undefined)[] =>
      ['teams', 'knowledge', 'mcp'].filter(
        (page) => menuRow(page).closest('[inert]') === null,
      );
    expect(fold('agents').getAttribute('aria-expanded')).toBe('false');
    expect(shown()).toEqual(['knowledge']);

    await act(async () => {
      root.render(<App key="restarted" />);
    });
    await flush();
    expect(fold('agents').getAttribute('aria-expanded')).toBe('false');
    expect(shown()).toEqual(['knowledge']);
  });

  it('brings a page back as it was left from another section, and shows its list on a second press', async () => {
    window.location.hash = '#/teams';
    await boot();
    const homes = (): string | null | undefined =>
      container.querySelector('[data-slot="teams-home-signal"]')?.textContent;
    await vi.waitFor(() => expect(homes()).toBe('0'));

    await act(async () => menuRow('chats').click());
    await act(async () => menuRow('teams').click());
    expect(railCurrent()).toBe('Teams');
    expect(homes()).toBe('0');

    await act(async () => menuRow('teams').click());
    expect(homes()).toBe('1');
  });

  describe('what stood open on a page', () => {
    const PAGES = [
      {
        page: 'projects',
        open: '#/projects/p1',
        shows: 'Projects›',
        listed: '[data-slot="project-library"]',
        detail: '[data-slot="project-page"]',
      },
      {
        page: 'scheduled',
        open: '#/scheduled/s1',
        shows: 'Weekly check',
        listed: '[aria-label="Schedules"]',
        detail: '[data-slot="schedule-detail"]',
      },
      {
        page: 'knowledge',
        open: '#/knowledge/d1',
        shows: 'Clean tree first.',
        listed: '[data-slot="knowledge-list"] [data-slot="empty-state"]',
        detail: '[data-slot="knowledge-pane"]',
      },
      {
        page: 'mcp',
        open: '#/mcp/p1',
        shows: 'get no MCP servers',
        listed: 'main [data-slot="empty-state"]',
        detail: '[data-slot="mcp-project-gets"]',
      },
    ];
    const list = (page: string): string => `#/${page}`;

    /** A daemon that holds one of each; `gone` empties it. */
    async function bootWithOneOfEach(address: string): Promise<{
      gone: () => void;
    }> {
      let deleted = false;
      const project = aProject({ id: 'p1', name: 'geniro-app' });
      const missing = (): Response =>
        new Response('{"code":"KNOWLEDGE_NOT_FOUND"}', { status: 404 });
      const answers = (url: string): unknown => {
        const { pathname } = new URL(url);
        switch (pathname) {
          case '/v1/projects':
            return deleted ? [] : [project];
          case '/v1/schedules':
            return { schedules: deleted ? [] : [WEEKLY] };
          case '/v1/knowledge':
            return { documents: [], next: null, meaningNote: null };
          case '/v1/knowledge/d1':
            return aKnowledgeDocument({ body: 'Clean tree first.' });
          case '/v1/knowledge/d1/revisions':
            return { revisions: [] };
          case '/v1/mcp-registry/discovered':
            return { servers: [], unreadable: [] };
          case '/v1/mcp-registry/overview':
            return {
              servers: [],
              projects: deleted
                ? []
                : [{ id: 'p1', name: project.name, disabled: [] }],
            };
          default:
            return undefined;
        }
      };
      window.location.hash = address;
      await boot((url) => {
        if (deleted && url.includes('/v1/knowledge/d1')) {
          return missing();
        }
        const body = answers(url);
        return body === undefined
          ? null
          : new Response(JSON.stringify(body), {
              headers: { 'content-type': 'application/json' },
            });
      });
      return {
        gone: () => {
          deleted = true;
        },
      };
    }
    const main = (): string | null | undefined =>
      container.querySelector('main')?.textContent;
    const go = async (view: string): Promise<void> => {
      await act(async () => menuRow(view).click());
      await flush();
    };

    for (const { page, open, shows, listed, detail } of PAGES) {
      it(`is open again on ${page} after another section, and a press in its own section shows the list`, async () => {
        await bootWithOneOfEach(open);
        await waitUntil(() => main()?.includes(shows) === true);

        await go('chats');
        expect(location.hash).toBe('#/chats');
        await go(page);
        await waitUntil(() => main()?.includes(shows) === true);
        expect(location.hash).toBe(open);

        await go(page);
        expect(location.hash).toBe(list(page));
      });

      it(`shows the list of ${page} without an error once it was deleted meanwhile`, async () => {
        const { gone } = await bootWithOneOfEach(open);
        await waitUntil(() => main()?.includes(shows) === true);
        await go('chats');
        gone();
        const client = [...daemonClients.live].at(-1) as {
          reconnectListeners: (() => void)[];
        };
        await act(async () => {
          for (const reconnected of client.reconnectListeners) {
            reconnected();
          }
        });
        await flush();

        await go(page);
        await waitUntil(() => location.hash === list(page));
        await flush();
        expect(location.hash).toBe(list(page));
        expect(
          [...container.querySelectorAll('main [role="alert"]')].map(
            (alert) => alert.textContent,
          ),
        ).toEqual([]);
        expect(main()).not.toContain('no longer exists');
      });

      it(`gives way on ${page} to a link that asks for the whole page`, async () => {
        await bootWithOneOfEach(open);
        await waitUntil(() => main()?.includes(shows) === true);
        await go('chats');

        await act(async () => {
          location.hash = list(page);
        });
        await waitUntil(() => location.hash === list(page));
        const drawn = (selector: string): Element | null =>
          container.querySelector(selector);
        // Words are also absent before a page has drawn: wait for either screen.
        await waitUntil(() => drawn(listed) !== null || drawn(detail) !== null);
        expect(drawn(detail)).toBeNull();
        expect(drawn(listed)!.closest('[hidden]')).toBeNull();
      });
    }
  });

  it('asks before a row of the menu drops text typed in an open page', async () => {
    window.location.hash = '#/chats';
    await boot();
    const close = vi.fn();
    const unregister = registerOverlayCloser(close, () => 'lost');
    onTestFinished(unregister);

    await act(async () => menuRow('teams').click());
    expect(document.body.textContent).toContain('Leave without saving?');
    expect(railCurrent()).toBe('Chats');
    expect(close).not.toHaveBeenCalled();

    await act(async () =>
      [...document.querySelectorAll('button')]
        .find((button) => button.textContent === 'Leave')!
        .click(),
    );
    expect(close).toHaveBeenCalled();
    expect(railCurrent()).toBe('Teams');
  });

  describe('a window open while something else moves the app', () => {
    function Goals(): React.JSX.Element {
      const [draft] = useState(() => createLiveValue(''));
      const [closings] = useState<GoalClosings>(() => new Map());
      const done = async (): Promise<void> => undefined;
      return (
        <GoalsList
          goals={[
            {
              id: 'g1',
              text: 'the rollout is agreed',
              source: 'agent',
              status: 'open',
              evidence: null,
              memberId: null,
              createdAt: '2026-11-01T00:00:00.000Z',
              closedAt: null,
            },
          ]}
          draft={draft}
          closings={closings}
          actions={{
            add: done,
            edit: done,
            close: done,
            reopen: done,
            runCheck: done,
            stopCheck: done,
          }}
        />
      );
    }
    const closeGoalWindow = (): Element | undefined =>
      [...document.querySelectorAll('[role="dialog"]')].find((dialog) =>
        dialog.textContent?.includes('Close goal'),
      );

    for (const [how, move, address] of [
      [
        'a link',
        () => {
          window.location.hash = '#/teams';
        },
        '#/teams',
      ],
      [
        'a notification',
        (activate: (activation: NotificationActivation) => void) =>
          activate({ kind: 'schedule', scheduleId: 's1' }),
        '#/scheduled',
      ],
    ] as const) {
      it(`closes the Close goal window as ${how} moves to another section`, async () => {
        let activate: (activation: NotificationActivation) => void = () =>
          undefined;
        chatsMock.window = <Goals />;
        onTestFinished(() => {
          chatsMock.window = null;
        });
        window.location.hash = '#/chats';
        await boot(undefined, {
          onNotificationActivated: (callback) => {
            activate = callback;
            return () => undefined;
          },
        });
        await act(async () =>
          document
            .querySelector<HTMLElement>(
              'button[aria-label^="Close “the roll"]',
            )!
            .click(),
        );
        expect(closeGoalWindow()).toBeDefined();

        await act(async () => move(activate));
        await flush();

        expect(window.location.hash.startsWith(address)).toBe(true);
        expect(closeGoalWindow()).toBeUndefined();
      });
    }

    it('asks first where a link would drop typed words, the address left on the page shown', async () => {
      const close = vi.fn();
      chatsMock.window = (
        <Dialog open onClose={close} label="The window" holdsText={() => true}>
          <textarea aria-label="typed here" />
        </Dialog>
      );
      onTestFinished(() => {
        chatsMock.window = null;
      });
      window.location.hash = '#/chats';
      await boot();
      const field = (): HTMLTextAreaElement =>
        document.querySelector<HTMLTextAreaElement>(
          '[aria-label="typed here"]',
        )!;
      const press = (words: string): Promise<void> =>
        act(async () =>
          [...document.querySelectorAll('button')]
            .find((button) => button.textContent === words)!
            .click(),
        );
      const follow = async (): Promise<void> => {
        await act(async () => {
          window.location.hash = '#/teams';
        });
        await flush();
      };

      act(() => field().focus());
      await follow();

      expect(document.body.textContent).toContain('Leave without saving?');
      expect(window.location.hash).toBe('#/chats');
      expect(railCurrent()).toBe('Chats');
      expect(close).not.toHaveBeenCalled();

      await press('Keep editing');
      await flush();
      expect(document.activeElement).toBe(field());

      await follow();
      await press('Leave');
      await flush();

      expect(close).toHaveBeenCalled();
      expect(window.location.hash).toBe('#/teams');
    });

    it('leaves the windows alone on a Back onto an entry a phone page marked', async () => {
      window.location.hash = '#/chats';
      await boot();
      const close = vi.fn();
      onTestFinished(registerOverlayCloser(close));

      await act(async () => {
        history.replaceState({ geniroPhonePage: 'page' }, '', '#/teams');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      await flush();

      expect(railCurrent()).toBe('Teams');
      expect(close).not.toHaveBeenCalled();
    });
  });

  it('leaves Changes for a page picked in the menu over it with no question, keeping the comment being written', async () => {
    stubResizeObserver();
    const real = window.matchMedia;
    window.matchMedia = (query) => ({
      ...real(query),
      matches: 960 <= Number(/max-width: (\d+)px/.exec(query)?.[1] ?? 0),
    });
    const review: ReviewController = {
      comments: [],
      error: null,
      readError: null,
      retryRead: () => undefined,
      add: () => Promise.resolve(),
      edit: () => Promise.resolve(),
      remove: () => Promise.resolve(),
      setStatus: () => Promise.resolve(),
      send: () => Promise.resolve(),
      sending: 'idle',
      note: createLiveValue(''),
      cancelWaiting: () => undefined,
      keepContexts: async () => undefined,
    };
    const plan = changesPlanOf({
      folders: [
        {
          folder: '/work/shop',
          primary: true,
          changes: [
            {
              path: 'a.ts',
              status: 'modified',
              oldPath: null,
              added: 1,
              removed: 1,
              diff: [
                'diff --git a/a.ts b/a.ts',
                '--- a/a.ts',
                '+++ b/a.ts',
                '@@ -1 +1 @@',
                '-const a = 1;',
                '+const a = 2;',
              ].join('\n'),
            },
          ],
          upstreamBase: null,
          baseSha: null,
          pullRequest: null,
        },
      ],
      pullRequests: [],
      byKey: new Map(),
    });
    function Changes(): React.JSX.Element {
      const [open, setOpen] = useState(true);
      return (
        <ChangesReviewDialog
          open={open}
          onClose={() => setOpen(false)}
          folder="/work/shop"
          startSha={null}
          threadId="run-1"
          plan={plan}
          truncated={false}
          unreadFolders={[]}
          unavailableReason={null}
          error={null}
          loading={false}
          upstreamBase={null}
          review={review}
          onRefresh={() => undefined}
        />
      );
    }
    chatsMock.window = <Changes />;
    window.location.hash = '#/chats';
    await boot();
    onTestFinished(() => {
      chatsMock.window = null;
      Reflect.deleteProperty(globalThis, 'ResizeObserver');
      window.matchMedia = real;
    });
    const editor = (): HTMLTextAreaElement | null =>
      document.querySelector('textarea[aria-label="Review comment"]');
    const press = (name: string): Promise<void> =>
      act(async () =>
        [...document.querySelectorAll('button')]
          .find(
            (button) =>
              button.getAttribute('aria-label') === name ||
              button.textContent === name,
          )!
          .click(),
      );
    const over = (): HTMLElement | null =>
      container.querySelector('[data-slot="menu-over"]');
    const pickTeams = async (): Promise<void> => {
      await act(async () => {
        menuRow('agents').dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerType: 'touch',
          }),
        );
        menuRow('agents').click();
      });
      await waitUntil(() => over() !== null);
      await act(async () =>
        over()!.querySelector<HTMLElement>('[data-nav="teams"]')!.click(),
      );
    };

    await waitUntil(() => document.body.textContent.includes('const a = 2;'));
    await press('Comment on new line 1');
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(editor(), 'Name this one');
      editor()!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await pickTeams();
    expect(document.body.textContent).not.toContain('Leave without saving?');
    expect(railCurrent()).toBe('Agents');
    expect(window.location.hash).toBe('#/teams');
    await waitUntil(() => editor() === null);
    expect(Object.values(readReviewMemory('run-1').texts)).toEqual([
      'Name this one',
    ]);
  });

  it('keeps one project for the lists of tasks and of schedules, and over a restart', async () => {
    localStorage.removeItem('geniro:tasks:project');
    window.location.hash = '#/tasks';
    await boot();
    await vi.waitFor(() => expect(tasksMock.choice).not.toBeNull());
    expect(tasksMock.choice!.chosenProjectId).toBeNull();
    act(() => tasksMock.choice!.onChooseProject('p2'));

    await act(async () => {
      container.querySelector<HTMLElement>('[data-nav="scheduled"]')!.click();
    });
    await vi.waitFor(() => expect(scheduledMock.choice).not.toBeNull());
    expect(scheduledMock.choice!.chosenProjectId).toBe('p2');

    scheduledMock.choice = null;
    await act(async () => {
      root.render(<App key="restarted" />);
    });
    await vi.waitFor(() => expect(scheduledMock.choice).not.toBeNull());
    expect(scheduledMock.choice!.chosenProjectId).toBe('p2');
  });

  it('does nothing while a modal dialog holds the focus', async () => {
    const { send, closeWindow } = await boot();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const field = document.createElement('input');
    dialog.appendChild(field);
    document.body.appendChild(dialog);
    field.focus();
    onTestFinished(() => dialog.remove());

    await send('close-thread');
    await send('new-thread');

    expect(closeWindow).not.toHaveBeenCalled();
    expect(chatCommand()).toBe('none');
  });

  it('lists every shortcut on ⌘/', async () => {
    const { send } = await boot();
    expect(document.querySelector('[data-slot="shortcuts-dialog"]')).toBeNull();

    await send('shortcuts');

    expect(
      document.querySelector('[data-shortcut="close-thread"]')?.textContent,
    ).toBe('⌘W');
  });
});
