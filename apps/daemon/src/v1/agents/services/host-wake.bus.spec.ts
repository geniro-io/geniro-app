import { describe, expect, it } from 'vitest';

import {
  type HostRowWire,
  type HostWake,
  SINGLE_AGENT_NODE,
  type ThreadDoneRow,
} from '../chat.types';
import { joinHostWakes, lateResultWake } from './host-wake.bus';

function wake(key: string, row: Partial<HostRowWire>): HostWake {
  return {
    key,
    owner: {
      target: 'chat',
      runId: 'manager',
      memberId: SINGLE_AGENT_NODE,
      conversationId: null,
      caller: SINGLE_AGENT_NODE,
    },
    prompt: `prompt ${key}`,
    row: { severity: 'info', message: `message ${key}`, woke: true, ...row },
    note: null,
    onDelivered: () => undefined,
  };
}

const done = (runId: string, handle: string): ThreadDoneRow => ({
  runId,
  title: `Thread ${handle}`,
  handle,
  summary: null,
  pullRequest: null,
});

describe('joinHostWakes', () => {
  it('keeps every finished thread when several done wakes open one turn', () => {
    const { row } = joinHostWakes([
      wake('done:r1', { threadDone: [done('r1', 't1')] }),
      wake('question:r3', {}),
      wake('done:r2', { threadDone: [done('r2', 't2')] }),
    ]);

    expect(row.threadDone).toEqual([done('r1', 't1'), done('r2', 't2')]);
  });

  it('carries no finished threads when no wake named one', () => {
    const { row } = joinHostWakes([wake('a', {}), wake('b', {})]);

    expect(row).not.toHaveProperty('threadDone');
  });
});

describe('lateResultWake', () => {
  const owner: HostWake['owner'] = {
    target: 'chat',
    runId: 'run-1',
    memberId: SINGLE_AGENT_NODE,
    conversationId: null,
    caller: SINGLE_AGENT_NODE,
  };

  it('opens the turn with a geniro row saying the notice, the result going to the agent alone', () => {
    const result =
      'The geniro.read_analyzed_thread call … has finished: {"records":6}';
    const wake = lateResultWake(
      owner,
      result,
      'geniro.read_analyzed_thread finished',
    );

    expect(wake.prompt).toBe(result);
    expect(wake.note).toBe(result);
    expect(wake.row).toEqual({
      severity: 'info',
      message: 'geniro.read_analyzed_thread finished',
      woke: true,
    });
    expect(JSON.stringify(wake.row)).not.toContain('records');
  });

  it('keys each result apart, so two late results never replace each other', () => {
    expect(lateResultWake(owner, 'a', 'n').key).not.toBe(
      lateResultWake(owner, 'b', 'n').key,
    );
  });
});
