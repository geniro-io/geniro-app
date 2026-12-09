import { describe, expect, it } from 'vitest';

import type { ItemKind } from '../../runs/runs.types';
import { member } from '../__tests__/team-builders';
import type {
  CalleeTurnOutcome,
  RunCallCapability,
  TeamMember,
} from '../teams.types';
import { CallBroker } from './call-broker.service';

const HELPER: TeamMember = member('helper', {
  name: 'Helper',
  instructions: 'You help.',
});

interface RecordedItem {
  memberId: string | null;
  kind: ItemKind;
  payload: Record<string, unknown>;
}

/**
 * One run whose lead `orch` may call `helper`. The callee's turn writes one
 * row of its own, as the executor's turn does, and the launch it was given is
 * recorded, so a test can read what the broker handed the callee.
 */
function harness() {
  const items: RecordedItem[] = [];
  const launches: { callId: string; launch: string }[] = [];
  const capability: RunCallCapability = {
    calleesOf: new Map([['orch', [HELPER]]]),
    launchCalleeTurn: (
      callee,
      _message,
      callId,
      _resume,
      _conversation,
      launch,
    ) => {
      launches.push({ callId, launch: JSON.stringify(launch) });
      capability.persistItem(callee.id, 'message', null, { text: 'working' });
      return Promise.resolve({
        status: 'completed',
        finalText: `done by ${callee.id}`,
        error: null,
        failureClass: null,
        resetsAt: null,
        sessionId: `sess-${callId}`,
      } as CalleeTurnOutcome);
    },
    persistItem: (memberId, kind, _role, payload) => {
      items.push({
        memberId,
        kind,
        payload: payload as Record<string, unknown>,
      });
    },
    isCancelled: () => false,
    isSuperseded: () => false,
    messageTargets: new Set(['orch']),
    toolCallDeadlineMs: () => null,
    cancelCalleeTurn: () => false,
    messageCallee: () => ({ delivered: false, reason: 'not_started' }),
    isNodeLive: () => true,
    standsOnUserCard: () => false,
    turnBlocked: () => undefined,
    wakeNode: () => false,
    tellLiveNode: () => false,
  };
  const broker = new CallBroker(undefined, undefined);
  broker.registerRun('run-1', capability, null);
  return { broker, items, launches };
}

const CALL = {
  title: 'why',
  agent: 'helper',
  message: 'summarize X',
};

describe('CallBroker.callAgent stamps the call_started row a script call makes', () => {
  it("writes the origin it is given on the caller's call_started row", async () => {
    const { broker, items } = harness();

    await broker.callAgent('run-1', 'orch', {
      ...CALL,
      origin: { scriptCallId: 'x1#2' },
    });

    const started = items.find((item) => item.kind === 'call_started');
    expect(started).toMatchObject({
      memberId: 'orch',
      payload: { callId: 'call-1', scriptCallId: 'x1#2' },
    });
  });

  it('writes no scriptCallId on a call_started row made outside any script', async () => {
    const { broker, items } = harness();

    await broker.callAgent('run-1', 'orch', CALL);

    const started = items.find((item) => item.kind === 'call_started');
    expect(started?.payload).toMatchObject({ callId: 'call-1' });
    expect(started?.payload).not.toHaveProperty('scriptCallId');
  });

  it('hands the callee turn no origin, and its own rows carry none', async () => {
    const { broker, items, launches } = harness();

    await broker.callAgent('run-1', 'orch', {
      ...CALL,
      origin: { scriptCallId: 'x1#2' },
    });

    expect(launches).toHaveLength(1);
    expect(launches[0]?.launch).not.toContain('scriptCallId');
    const calleeRows = items.filter((item) => item.memberId === 'helper');
    expect(calleeRows).toHaveLength(1);
    expect(calleeRows[0]?.payload).not.toHaveProperty('scriptCallId');
  });
});
