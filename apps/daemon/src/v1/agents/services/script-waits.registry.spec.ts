import { describe, expect, it } from 'vitest';

import type { RunStatusEvent } from '../chat.types';
import type { AgentEventBus } from './agent-events.bus';
import { ScriptWaits } from './script-waits.registry';

function setup(): { waits: ScriptWaits; announced: RunStatusEvent[] } {
  const announced: RunStatusEvent[] = [];
  const waits = new ScriptWaits({
    publishRunStatus: (event: RunStatusEvent) => {
      announced.push(event);
    },
  } as unknown as AgentEventBus);
  return { waits, announced };
}

describe('ScriptWaits', () => {
  it('names every call a run waits on, oldest first, and announces each change', () => {
    const { waits, announced } = setup();
    const endRead = waits.begin('run-a', 'read_analyzed_thread');
    waits.begin('run-a', 'browser_snapshot');
    waits.begin('run-b', 'call_agent');

    expect(waits.toolsOf('run-a')).toEqual([
      'read_analyzed_thread',
      'browser_snapshot',
    ]);
    endRead();
    expect(waits.toolsOf('run-a')).toEqual(['browser_snapshot']);
    expect(waits.toolsOf('run-b')).toEqual(['call_agent']);
    expect(
      announced.map((event) => [event.runId, event.status, event.scriptWaits]),
    ).toEqual([
      ['run-a', null, ['read_analyzed_thread']],
      ['run-a', null, ['read_analyzed_thread', 'browser_snapshot']],
      ['run-b', null, ['call_agent']],
      ['run-a', null, ['browser_snapshot']],
    ]);
  });

  it('ends a wait once, however often its end is called', () => {
    const { waits, announced } = setup();
    const first = waits.begin('run-a', 'show_chart');
    waits.begin('run-a', 'show_chart');

    first();
    first();

    expect(waits.toolsOf('run-a')).toEqual(['show_chart']);
    expect(announced.map((event) => event.scriptWaits)).toEqual([
      ['show_chart'],
      ['show_chart', 'show_chart'],
      ['show_chart'],
    ]);
  });

  it('announces an empty list once the run waits on nothing', () => {
    const { waits, announced } = setup();
    waits.begin('run-a', 'call_agent')();

    expect(waits.toolsOf('run-a')).toEqual([]);
    expect(announced.at(-1)?.scriptWaits).toEqual([]);
  });
});
