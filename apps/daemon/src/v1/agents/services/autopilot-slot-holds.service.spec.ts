import { describe, expect, it } from 'vitest';

import { MachineLinks } from '../../machines/services/machine-links.service';
import type {
  ProjectQueueService,
  SlotRun,
} from '../../projects/services/project-queue.service';
import { ApprovalRegistry } from './approval-registry';
import { AutopilotSlotHolds } from './autopilot-slot-holds.service';
import type { RunLiveWork } from './run-live-work.service';

const here = (id: string): SlotRun => ({
  id,
  location: null,
  remoteState: null,
});

/** A run of a server, with what that server last said of it. */
const there = (said: Record<string, unknown>): SlotRun => ({
  id: 'run-there',
  location: 'machine:dev-server',
  remoteState: JSON.stringify({
    machine: { id: 'dev-server', name: 'Dev server', geniroId: 'g' },
    wire: said,
    heardAt: '2026-01-01T00:00:00.000Z',
  }),
});

function setUp(heldBy: (runId: string) => string | null = () => null): {
  approvals: ApprovalRegistry;
  links: MachineLinks;
  installed: () => ((run: SlotRun) => boolean) | null;
} {
  const approvals = new ApprovalRegistry();
  const links = new MachineLinks();
  let reader: ((run: SlotRun) => boolean) | null = null;
  const queue = {
    useSlotHoldsBetweenTurns: (next: (run: SlotRun) => boolean) => {
      reader = next;
    },
  } as unknown as ProjectQueueService;
  new AutopilotSlotHolds(
    queue,
    approvals,
    { heldBy } as unknown as RunLiveWork,
    links,
  ).onModuleInit();
  return { approvals, links, installed: () => reader };
}

function linked(links: MachineLinks, state: 'ready' | 'no-answer'): void {
  links.set({
    machines: [
      {
        id: 'dev-server',
        name: 'Dev server',
        geniroId: 'g',
        state,
        silentSince: null,
        port: state === 'ready' ? 1 : null,
        session: state === 'ready' ? 'session' : null,
      },
    ],
  });
}

describe('AutopilotSlotHolds', () => {
  it('holds the slot of a run whose question card waits on the user', () => {
    const { approvals, installed } = setUp();
    approvals.track({
      runId: 'run-1',
      memberId: 'main',
      requestId: 'q-1',
      toolName: 'ask_user_question',
      input: {},
      question: true,
      origin: 'geniro',
      deferred: true,
      respond: () => true,
    });

    expect(installed()?.(here('run-1'))).toBe(true);
    expect(installed()?.(here('run-2'))).toBe(false);
  });

  it('holds the slot of a run whose work outside a turn is still out', () => {
    const { installed } = setUp((runId) =>
      runId === 'run-1' ? 'monitor' : null,
    );

    expect(installed()?.(here('run-1'))).toBe(true);
    expect(installed()?.(here('run-2'))).toBe(false);
  });

  it.each<[string, Record<string, unknown>]>([
    ['a question card', { awaiting: 'question' }],
    ['a monitor', { monitorsOpen: 1 }],
    ['a background command', { shellsOpen: 1 }],
    ['a sub-agent', { subagentsOut: 1 }],
    ['a script call', { scriptWaits: ['bash'] }],
  ])(
    'holds the slot of a chat of a server that says it has %s, while it answers',
    (_, said) => {
      const { links, installed } = setUp();
      linked(links, 'ready');

      expect(installed()?.(there(said))).toBe(true);
      expect(installed()?.(there({ monitorsOpen: 0 }))).toBe(false);

      linked(links, 'no-answer');
      expect(installed()?.(there(said))).toBe(false);
    },
  );
});
