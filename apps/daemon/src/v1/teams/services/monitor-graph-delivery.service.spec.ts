import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MonitorOwner } from '../../agents/chat.types';
import { MonitorRegistry } from '../../agents/services/monitor.registry';
import type { MonitorRowWriter } from '../../agents/services/monitor-row.writer';
import type { MonitorStopNotes } from '../../agents/services/monitor-stop-notes.service';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { MonitorGraphDelivery } from './monitor-graph-delivery.service';
import type { MonitorWake, TeamExecutorService } from './team-executor.service';

const owner: MonitorOwner = {
  runId: 'run-1',
  memberId: 'dev',
  caller: 'dev',
  conversationId: null,
  callId: null,
  target: 'team',
};

/** An executor whose conversation is busy until told, recording its wakes. */
function fakeExecutor() {
  let answer: MonitorWake = 'busy';
  let turnEnded: (runId: string, caller: string) => void = () => undefined;
  let outputHeld: (runId: string, caller: string) => boolean = () => false;
  const wakeConversation = vi.fn<TeamExecutorService['wakeConversation']>(
    () => answer,
  );
  const reviewMonitorHold = vi.fn();
  const executor = {
    wakeConversation,
    reviewMonitorHold,
    onConversationTurnEnded: (
      listener: (runId: string, caller: string) => void,
    ) => {
      turnEnded = listener;
      return () => undefined;
    },
    setMonitorOutputHeld: (check: typeof outputHeld) => {
      outputHeld = check;
    },
  } as unknown as TeamExecutorService;
  return {
    executor,
    wakeConversation,
    reviewMonitorHold,
    answer: (next: MonitorWake) => {
      answer = next;
    },
    endTurn: () => turnEnded(owner.runId, owner.caller),
    held: () => outputHeld(owner.runId, owner.caller),
  };
}

describe('MonitorGraphDelivery', () => {
  let registry: MonitorRegistry;
  const writeEnds = vi.fn(async () => undefined);
  const record = vi.fn<MonitorStopNotes['record']>(async () => undefined);

  beforeEach(() => {
    registry = new MonitorRegistry(new ProcessRegistry());
    writeEnds.mockClear();
    record.mockClear();
  });

  afterEach(async () => {
    registry.stopRun(owner.runId, 'teardown');
    await registry.settled(owner.runId, 5000);
  });

  function delivery(fake: ReturnType<typeof fakeExecutor>): void {
    new MonitorGraphDelivery(
      registry,
      fake.executor,
      { writeEnds } as unknown as MonitorRowWriter,
      { record, takeBack: () => false } as unknown as MonitorStopNotes,
    ).onModuleInit();
  }

  it('holds output while the conversation works and wakes it once, merged, when its turn ends', async () => {
    const fake = fakeExecutor();
    delivery(fake);
    registry.start({
      owner,
      command: 'for i in 1 2; do echo $i; sleep 0.3; done',
      description: 'count',
      timeoutMs: 5000,
    });
    await registry.settled(owner.runId, 5000);
    // Every attempt so far found the conversation busy, so the output waits —
    // and a callee's hold reads it as owed.
    expect(fake.held()).toBe(true);
    const busyAttempts = fake.wakeConversation.mock.calls.length;

    fake.answer('woken');
    fake.endTurn();
    expect(fake.wakeConversation).toHaveBeenCalledTimes(busyAttempts + 1);
    const [runId, caller, prompt, row] =
      fake.wakeConversation.mock.calls.at(-1)!;
    expect([runId, caller]).toEqual(['run-1', 'dev']);
    expect(prompt).toContain('monitor="m1"');
    expect(row).toMatchObject({
      woke: true,
      monitors: [{ id: 'm1', event: 'end', lines: ['1', '2'] }],
    });
    expect(fake.held()).toBe(false);
  });

  it("names the conversation's monitors still running in its wake, never another conversation's", async () => {
    const fake = fakeExecutor();
    delivery(fake);
    registry.start({
      owner,
      command: 'echo SEED_EXIT=0; while true; do sleep 1; done',
      description: 'seed run',
      timeoutMs: 60_000,
    });
    registry.start({
      owner: { ...owner, caller: 'dev::call-2', conversationId: 'call-2' },
      command: 'while true; do sleep 1; done',
      description: 'someone else',
      timeoutMs: 60_000,
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 500);
    });
    fake.answer('woken');
    fake.endTurn();
    const prompt = fake.wakeConversation.mock.calls.at(-1)?.[2];
    expect(prompt).toContain('SEED_EXIT=0');
    expect(prompt).toContain('[geniro] Still running: m1 (seed run).');
    expect(prompt).not.toContain('someone else');
  });

  it('records the end of output no turn can take', async () => {
    const fake = fakeExecutor();
    fake.answer('refused');
    delivery(fake);
    registry.start({
      owner,
      command: 'echo done',
      description: 'once',
      timeoutMs: 5000,
    });
    await registry.settled(owner.runId, 5000);
    expect(writeEnds).toHaveBeenCalledWith(
      { runId: 'run-1', memberId: 'dev', callId: null, conversationId: null },
      [expect.objectContaining({ id: 'm1', end: { kind: 'exit', code: 0 } })],
    );
  });

  it('records the end of a wake the run dropped after taking it', async () => {
    const fake = fakeExecutor();
    fake.answer('woken');
    delivery(fake);
    registry.start({
      owner,
      command: 'echo done',
      description: 'once',
      timeoutMs: 5000,
    });
    await registry.settled(owner.runId, 5000);
    const call = fake.wakeConversation.mock.calls.find(([, , , row]) =>
      (row.monitors ?? []).some((entry) => entry.event === 'end'),
    );
    expect(writeEnds).not.toHaveBeenCalled();
    // The run was stopped before the turn could start.
    call![4]!(false);
    expect(writeEnds).toHaveBeenCalledWith(
      { runId: 'run-1', memberId: 'dev', callId: null, conversationId: null },
      [expect.objectContaining({ id: 'm1', end: { kind: 'exit', code: 0 } })],
    );
  });

  it("holds output again when a user's message started the run's next pass first, and wakes that pass's turn with it", async () => {
    const fake = fakeExecutor();
    fake.answer('woken');
    delivery(fake);
    registry.start({
      owner,
      command: 'echo done',
      description: 'once',
      timeoutMs: 5000,
    });
    await registry.settled(owner.runId, 5000);
    const calls = fake.wakeConversation.mock.calls.length;
    const handBack = fake.wakeConversation.mock.calls.at(-1)![4]!;
    handBack(true);
    expect(writeEnds).not.toHaveBeenCalled();
    expect(fake.held()).toBe(true);

    fake.endTurn();
    expect(fake.wakeConversation).toHaveBeenCalledTimes(calls + 1);
    expect(fake.wakeConversation.mock.calls.at(-1)![3]).toMatchObject({
      monitors: [{ id: 'm1', event: 'end' }],
    });
  });

  it("wakes no lead for the user's Stop, and hands its unread output over", async () => {
    const fake = fakeExecutor();
    delivery(fake);
    registry.start({
      owner,
      command: 'echo unread; while true; do sleep 1; done',
      description: 'CI',
      timeoutMs: 60_000,
    });
    await vi.waitFor(() => expect(fake.held()).toBe(true));
    const attempts = fake.wakeConversation.mock.calls.length;

    await registry.stopForUser(owner.runId, 'm1');
    fake.answer('woken');
    fake.endTurn();

    expect(fake.wakeConversation).toHaveBeenCalledTimes(attempts);
    expect(fake.held()).toBe(false);
    expect(record.mock.calls[0]?.[1]).toMatchObject({
      end: { kind: 'stopped', by: 'user' },
      batch: { lines: ['unread'] },
    });
  });

  it("still wakes a callee for the user's Stop, so its call does not settle on its wait", async () => {
    const fake = fakeExecutor();
    fake.answer('woken');
    delivery(fake);
    registry.start({
      owner: { ...owner, caller: 'dev::call-2', conversationId: 'call-2' },
      command: 'while true; do sleep 1; done',
      description: 'CI',
      timeoutMs: 60_000,
    });

    await registry.stopForUser(owner.runId, 'm1');
    await registry.settled(owner.runId, 5000);

    expect(record).not.toHaveBeenCalled();
    expect(fake.wakeConversation).toHaveBeenCalledTimes(1);
    expect(fake.wakeConversation.mock.calls[0]![1]).toBe('dev::call-2');
    expect(fake.wakeConversation.mock.calls[0]![2]).toContain(
      'The user stopped it.',
    );
  });

  it('lets a held callee settle when its monitor ends unannounced', async () => {
    const fake = fakeExecutor();
    delivery(fake);
    registry.start({
      owner,
      command: 'while true; do sleep 1; done',
      description: 'loop',
      timeoutMs: 60_000,
    });
    registry.stop(owner.runId, 'm1', 'agent');
    await registry.settled(owner.runId, 5000);
    expect(fake.reviewMonitorHold).toHaveBeenCalledWith('run-1', 'dev');
    expect(fake.held()).toBe(false);
  });
});
