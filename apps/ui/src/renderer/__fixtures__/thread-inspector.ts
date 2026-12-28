import type { ThreadInspectorProps } from '../chats/thread-inspector';

const noop = (): void => undefined;

/** The Details of a chat that has made nothing yet, on their list. */
export function threadInspectorProps(
  over: Partial<ThreadInspectorProps> = {},
): ThreadInspectorProps {
  return {
    view: 'list',
    onOpen: noop,
    onBack: noop,
    placement: 'column',
    title: 'Checkout: retry failed payments',
    onClose: noop,
    details: {
      steps: { done: 0, total: 0, tasks: [], live: false },
      changes: {
        reading: null,
        comments: { drafts: 0, sent: 0 },
        reviewWaiting: false,
        onOpen: noop,
      },
      goals: null,
      stage: null,
      metrics: {
        settledMs: 0,
        activeSpans: null,
        pausedSpans: [],
        workingSince: null,
        workingUntil: null,
        turnCount: 0,
        openTurns: [],
        costUsd: null,
        estimatedCostUsd: null,
        costedTurns: 0,
      },
      onOpenTimeAndCost: noop,
      place: {
        agentKind: 'claude',
        cwd: null,
        worktreeOf: null,
        configDir: null,
        configDirPin: null,
        project: null,
        workplace: null,
      },
      card: null,
      scheduleId: null,
    },
    agents: { agents: [], onOpenThread: noop },
    helpers: { workflows: [] },
    pages: { published: [], links: [] },
    goals: {
      goals: { runId: 'run-1', goals: [], outcome: null },
      stages: undefined,
      agentName: () => 'Agent',
    },
    history: {
      agentName: () => 'Agent',
      timeline: {
        timeline: {
          runId: 'run-1',
          status: 'ready',
          markers: [],
          partialReason: null,
          events: [],
          eventsPartialReason: null,
        },
        inProgress: false,
        onJump: noop,
      },
    },
    pullRequests: { results: [], outcomes: [] },
    notes: { threadNotes: null, teamNotes: [], agentName: () => 'Agent' },
    commands: { shells: [] },
    watching: { monitors: [] },
    messages: {
      messages: [],
      onDeliver: () => Promise.reject(new Error('nothing waits')),
      onRemove: () => Promise.resolve(),
    },
    plugins: { parts: [], api: null, onOpenFile: noop, onOpenLarge: noop },
    ...over,
  };
}
