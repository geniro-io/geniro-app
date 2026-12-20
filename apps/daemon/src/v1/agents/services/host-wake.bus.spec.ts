import { describe, expect, it } from 'vitest';

import {
  type HostRowWire,
  type HostWake,
  SINGLE_AGENT_NODE,
  type ThreadDoneRow,
} from '../chat.types';
import { lateResultNotice } from '../utils/late-script-result';
import { joinHostWakes, lateResultRow, lateResultWake } from './host-wake.bus';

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

  it('leaves a late script result out of a row it shares with a wake that is drawn', () => {
    const { row } = joinHostWakes([
      wake('late', { lateResult: true }),
      wake('share', {}),
    ]);

    expect(row.message).toBe('message share');
    expect(row).not.toHaveProperty('lateResult');
  });

  it('keeps the mark when every wake joined is a late script result', () => {
    const { row } = joinHostWakes([
      wake('a', { lateResult: true }),
      wake('b', { lateResult: true }),
    ]);

    expect(row).toMatchObject({
      lateResult: true,
      message: 'message a message b',
    });
  });

  it('names the tool of every late script result it joins, each once', () => {
    const { row } = joinHostWakes([
      wake('a', { lateResult: true, lateResultTools: ['call_agent'] }),
      wake('b', { lateResult: true, lateResultTools: ['show_chart'] }),
      wake('c', { lateResult: true, lateResultTools: ['call_agent'] }),
    ]);

    expect(row.lateResult).toBe(true);
    expect(row.lateResultTools).toEqual(['call_agent', 'show_chart']);
  });

  it('carries no tools for late results that name none', () => {
    const { row } = joinHostWakes([wake('a', { lateResult: true })]);

    expect(row).not.toHaveProperty('lateResultTools');
  });

  it('keeps the tools out of a row a drawn wake shares', () => {
    const { row } = joinHostWakes([
      wake('late', { lateResult: true, lateResultTools: ['call_agent'] }),
      wake('share', {}),
    ]);

    expect(row).not.toHaveProperty('lateResult');
    expect(row).not.toHaveProperty('lateResultTools');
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

  it('opens the turn with a geniro row naming the tool, the result going to the agent alone', () => {
    const result =
      'The geniro.read_analyzed_thread call … has finished: {"records":6}';
    const wake = lateResultWake(owner, result, 'read_analyzed_thread');

    expect(wake.prompt).toBe(result);
    expect(wake.note).toBe(result);
    expect(wake.row).toEqual({
      severity: 'info',
      message: lateResultNotice('read_analyzed_thread', result),
      woke: true,
      lateResult: true,
      lateResultTools: ['read_analyzed_thread'],
    });
    expect(JSON.stringify(wake.row)).not.toContain('records');
  });

  it('keys each result apart, so two late results never replace each other', () => {
    expect(lateResultWake(owner, 'a', 'tool').key).not.toBe(
      lateResultWake(owner, 'b', 'tool').key,
    );
  });
});

describe('lateResultRow', () => {
  it('names the tool on a row that only joins a running turn too', () => {
    expect(lateResultRow('sh.run', 'done', false)).toEqual({
      severity: 'info',
      message: lateResultNotice('sh.run', 'done'),
      woke: false,
      lateResult: true,
      lateResultTools: ['sh.run'],
    });
  });
});
