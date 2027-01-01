// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { AgentsStartedRow } from './agents-started-row';
import { readSystemRowView } from './system-row-view';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const startedRow = (names: readonly string[], words?: string) => ({
  severity: 'info',
  message: 'Started agents.',
  agentCalls: {
    phase: 'started',
    calls: names.map((name) => ({
      callId: `call-${name}`,
      launchId: `launch-${name}`,
      name,
      agent: 'codex',
    })),
    ...(words === undefined ? {} : { words }),
  },
});

async function drawn(payload: unknown): Promise<string | null> {
  const view = readSystemRowView(payload);
  if (view.kind !== 'agents-started') {
    throw new Error(`read as ${view.kind}`);
  }
  return (await render(<AgentsStartedRow started={view.started} />))
    .textContent;
}

describe('the line that agents were started', () => {
  it('names up to three with what each runs on, and quotes the user where no card asked', async () => {
    expect(
      await drawn(startedRow(['rules', 'tests', 'copy'], 'split it in three')),
    ).toBe(
      'Started rules on codex, tests on codex and copy on codex.You asked: “split it in three”',
    );
  });

  it('gives each request its own line and quote when two started agents at once', async () => {
    const row = startedRow(['rules', 'tests', 'docs']);
    row.agentCalls.calls.forEach((call, at) =>
      Object.assign(call, {
        words: at < 2 ? 'do it with two agents' : 'and a third for the docs',
      }),
    );

    expect(await drawn(row)).toBe(
      'Started rules on codex and tests on codex.You asked: “do it with two agents”Started docs on codex.You asked: “and a third for the docs”',
    );
  });

  it('counts more than three', async () => {
    expect(await drawn(startedRow(['a', 'b', 'c', 'd']))).toBe(
      'Started 4 agents.',
    );
  });

  it('leaves a row of an older build its own sentence', () => {
    expect(
      readSystemRowView({
        severity: 'info',
        message: 'Grace starts',
        agentCalls: { phase: 'started', calls: [{ callId: 'call-1' }] },
      }),
    ).toEqual({ kind: 'info-note', message: 'Grace starts' });
  });
});
