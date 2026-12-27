import { describe, expect, it } from 'vitest';

import {
  goalsLeadOnlyText,
  goalsListText,
  goalsResultText,
  readGoals,
} from './goals.reader';
import { goalsIndexHint, goalsSchema } from './goals.schema';
import { GoalsTool } from './goals.tool';

describe('readGoals, a goal with no source', () => {
  it.each(['add', 'set'])(
    "records it as the agent's on %s, and names it",
    (action) => {
      expect(
        readGoals({
          action,
          goals: [{ text: 'Ships' }, { text: 'Is tested', source: 'user' }],
        }),
      ).toEqual({
        action,
        goals: [
          { text: 'Ships', source: 'agent' },
          { text: 'Is tested', source: 'user' },
        ],
        unsourced: ['Ships'],
      });
    },
  );

  it('names none when every goal says its source', () => {
    expect(
      readGoals({ action: 'add', goals: [{ text: 'a', source: 'user' }] }),
    ).not.toHaveProperty('unsourced');
  });

  it('still refuses a source that is neither', () => {
    expect(
      readGoals({ action: 'add', goals: [{ text: 'a', source: 'team' }] }),
    ).toHaveProperty('error');
  });

  it("says in the receipt which goals were recorded as the agent's", () => {
    const reply = goalsResultText(
      'add',
      {
        status: 'written',
        goals: [],
        changed: [
          { id: 'g2', text: 'Ships' },
          { id: 'g3', text: 'Is tested' },
        ],
      } as never,
      ['Ships'],
    );

    expect(reply.text).toContain(
      'No source was sent for g2, so it is recorded as agent',
    );
    expect(reply.text).not.toContain('g3, so');
  });

  it('does not require source in the listed schema', () => {
    const schema = goalsSchema() as {
      properties: { goals: { items: { required?: string[] } } };
    };

    expect(schema.properties.goals.items.required ?? []).not.toContain(
      'source',
    );
  });

  it('keeps naming source on the index line, though a goal may leave it out', () => {
    expect(goalsIndexHint().input).toBe(
      '{action, goals?: [{text, source: "user"|"agent", check?}]}',
    );
  });
});

describe('goals in the execute catalog', () => {
  it('is what the tool lists its own function with, and no other name', () => {
    const tool = new GoalsTool({} as never, {} as never);
    expect(tool.indexHint('goals')).toEqual(goalsIndexHint());
    expect(tool.indexHint('record_outcome')).toBeNull();
  });

  it('shows a call the reader takes for each status it names, and refuses the first guess that lost a status', () => {
    for (const status of ['achieved', 'not_achieved', 'dropped']) {
      expect(
        readGoals({ action: 'complete', id: 'g1', status, evidence: 'ran it' }),
      ).toEqual({ action: 'complete', id: 'g1', status, evidence: 'ran it' });
    }
    expect(readGoals({ action: 'close', id: 'g1' })).toMatchObject({
      error: expect.stringContaining('action'),
    });
    expect(
      readGoals({ action: 'complete', id: 'g1', evidence: 'ran it' }),
    ).toEqual({ error: 'complete needs "id" and "status"' });
  });
});

describe('readGoals', () => {
  it('reads each action into its call', () => {
    expect(readGoals({ action: 'list' })).toEqual({ action: 'list' });
    expect(
      readGoals({
        action: 'set',
        goals: [{ text: '  ship it ', source: 'user' }],
      }),
    ).toEqual({ action: 'set', goals: [{ text: 'ship it', source: 'user' }] });
    expect(readGoals({ action: 'update', id: 'g2', text: 'b' })).toEqual({
      action: 'update',
      id: 'g2',
      text: 'b',
    });
    expect(
      readGoals({
        action: 'complete',
        id: 'g1',
        status: 'not_achieved',
        evidence: ' tests red ',
      }),
    ).toEqual({
      action: 'complete',
      id: 'g1',
      status: 'not_achieved',
      evidence: 'tests red',
    });
    expect(readGoals({ action: 'reopen', id: 'g1' })).toEqual({
      action: 'reopen',
      id: 'g1',
    });
  });

  it('takes a check off with null sent alone, and leaves it where null only fills a field', () => {
    expect(readGoals({ action: 'update', id: 'g1', check: null })).toEqual({
      action: 'update',
      id: 'g1',
      check: null,
    });
    expect(
      readGoals({ action: 'update', id: 'g1', text: 'b', check: null }),
    ).toEqual({ action: 'update', id: 'g1', text: 'b' });
  });

  it.each([
    [{ kind: 'picture', command: 'true' }],
    [{ kind: 'person', timeout_minutes: 5 }],
    [{ kind: 'command' }],
    [{}],
  ])('refuses the check %o, whose fields do not go together', (check) => {
    expect(
      readGoals({ action: 'add', goals: [{ text: 'a', check }] }),
    ).toHaveProperty('error');
  });

  it('takes a picture and a page beside achieved alone', () => {
    const close = { action: 'complete', id: 'g1', evidence: 'the new screen' };
    expect(
      readGoals({ ...close, status: 'achieved', picture: 'a.png' }),
    ).toEqual({
      ...close,
      status: 'achieved',
      attachments: { picture: 'a.png' },
    });
    expect(
      readGoals({ ...close, status: 'dropped', page: 'plan' }),
    ).toHaveProperty('error');
  });

  it('reads outcome as the status a goal is closed with, on complete only', () => {
    const close = {
      action: 'complete',
      id: 'g1',
      evidence: 'tests green',
    };
    expect(readGoals({ ...close, outcome: 'achieved' })).toEqual({
      ...close,
      status: 'achieved',
    });
    expect(
      readGoals({ ...close, outcome: 'achieved', status: 'achieved' }),
    ).toEqual({ ...close, status: 'achieved' });
    expect(
      readGoals({ ...close, status: 'achieved', outcome: 'dropped' }),
    ).toEqual({
      error:
        'send status once — status and outcome name the same argument and disagree ("achieved" and "dropped")',
    });
    const reopen = readGoals({
      action: 'reopen',
      id: 'g1',
      outcome: 'achieved',
    });
    expect('error' in reopen && reopen.error).toContain('outcome');
  });

  it('declares outcome beside status, so a client that checks arguments sends it', () => {
    expect(goalsSchema().properties).toHaveProperty('outcome');
  });

  it('reads title as text, the same words under both names included', () => {
    for (const goal of [
      { title: 'Ship X' },
      { text: 'Ship X', title: 'Ship X' },
    ]) {
      expect(
        readGoals({ action: 'set', goals: [{ ...goal, source: 'user' }] }),
      ).toEqual({ action: 'set', goals: [{ text: 'Ship X', source: 'user' }] });
    }
  });

  it.each(['set', 'add'])(
    'refuses on %s a goal whose text and title disagree',
    (action) => {
      expect(
        readGoals({
          action,
          goals: [{ text: 'A', title: 'B', source: 'user' }],
        }),
      ).toEqual({ error: expect.stringContaining('send text once') });
    },
  );

  it('refuses an unknown key in a goal, title beside it or not', () => {
    const read = readGoals({
      action: 'set',
      goals: [{ text: 'A', foo: 1, source: 'user' }],
    });
    expect('error' in read && read.error).toContain('foo');
  });

  it('declares title beside text in the goal item, and requires only action at the top', () => {
    const schema = goalsSchema();
    const goals = (
      schema.properties as Record<
        string,
        {
          items: {
            properties: Record<string, { description?: string }>;
            required?: string[];
          };
        }
      >
    ).goals!;

    expect(schema.required).toEqual(['action']);
    expect(goals.items.properties.title?.description).toBe(
      'Same as `text` — send one of them.',
    );
    expect(goals.items.required).toBeUndefined();
  });

  it('refuses a title sent beside the action with one line that names it, what the tool takes and a call it accepts', () => {
    const read = readGoals({ action: 'add', title: 'Ship the migration' });
    expect(read).toEqual({
      error: expect.stringMatching(
        /^unknown argument 'title' — this tool takes 'action', 'goals', 'id', 'text', 'check', 'status', 'evidence', 'picture', 'page'; for example \{.*\}$/,
      ),
    });
    const error = 'error' in read ? read.error : '';
    expect(error).not.toContain('\n');
    const example = JSON.parse(error.slice(error.indexOf('for example ') + 12));
    expect(readGoals(example)).toEqual({
      action: 'add',
      goals: [{ text: 'The migration is shipped', source: 'agent' }],
    });
  });

  it('shows, with a refusal, a call for the action that was attempted and no other', () => {
    const exampleOf = (args: Record<string, unknown>): unknown => {
      const read = readGoals(args);
      const error = 'error' in read ? read.error : '';
      const at = error.indexOf('; for example ');
      return at < 0 ? null : JSON.parse(error.slice(at + 14));
    };
    const attempts: Record<string, unknown>[] = [
      { action: 'list' },
      { action: 'set' },
      { action: 'add' },
      { action: 'update' },
      { action: 'remove' },
      { action: 'reopen' },
      { action: 'complete' },
    ];
    for (const attempt of attempts) {
      const example = exampleOf({ ...attempt, note: 'x' }) as Record<
        string,
        unknown
      >;
      expect(example.action).toBe(attempt.action);
      expect('error' in readGoals(example)).toBe(false);
    }
    expect(exampleOf({ action: 'complete', title: 'x' })).toEqual({
      action: 'complete',
      id: 'g1',
      status: 'achieved',
      evidence: 'the failing spec passes: pnpm test:unit',
    });
  });

  it('shows no call when the action itself is the problem', () => {
    for (const args of [
      { title: 'x' },
      { action: 'close', title: 'x' },
      { action: 7, title: 'x' },
    ]) {
      const read = readGoals(args);
      expect('error' in read && read.error).not.toContain('for example');
    }
  });

  it('refuses what an action lacks, a blank evidence and unknown arguments', () => {
    const error = (args: Record<string, unknown>): string => {
      const read = readGoals(args);
      if (!('error' in read)) {
        throw new Error(`expected a refusal for ${JSON.stringify(args)}`);
      }
      return read.error;
    };
    expect(error({ action: 'set' })).toContain('set needs "goals"');
    expect(error({ action: 'remove' })).toContain('remove needs "id"');
    expect(error({ action: 'reopen' })).toContain('reopen needs "id"');
    expect(error({ action: 'update', id: 'g1' })).toContain('update needs');
    expect(
      error({
        action: 'complete',
        id: 'g1',
        status: 'achieved',
        evidence: '  ',
      }),
    ).toContain('complete needs "evidence"');
    expect(error({ action: 'complete', id: 'g1', evidence: 'x' })).toContain(
      'status',
    );
    expect(
      error({ action: 'set', goals: [{ text: 'x', source: 'boss' }] }),
    ).toContain('source');
    expect(error({ action: 'list', run_id: 'r' })).toContain('run_id');
  });
});

describe('goalsResultText', () => {
  const goal = {
    id: 'g1',
    text: 'a',
    source: 'agent' as const,
    status: 'achieved' as const,
    evidence: 'ran',
    memberId: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    closedAt: '2026-11-01T00:01:00.000Z',
  };

  it('answers a close of a closed goal as nothing changed, with the goals after it', () => {
    expect(
      goalsResultText('complete', {
        status: 'unchanged',
        goals: [goal],
        reason: 'g1 is already closed (achieved) — nothing changed',
      }),
    ).toEqual({
      text: 'g1 is already closed (achieved) — nothing changed.\n1 goal, 0 open:\n- g1 [achieved] a — evidence: ran',
      isError: false,
    });
  });

  it('names what changed and lists the goals after it', () => {
    expect(
      goalsResultText('complete', {
        status: 'ok',
        goals: [goal],
        changed: [goal],
      }),
    ).toEqual({
      text: 'Closed g1 as achieved.\n1 goal, 0 open:\n- g1 [achieved] a — evidence: ran',
      isError: false,
    });
    const kept = goalsResultText('set', {
      status: 'ok',
      goals: [goal, { ...goal, id: 'g2' }],
      changed: [{ ...goal, id: 'g2' }],
      kept: [goal],
    });
    expect(kept.text.split('\n')[1]).toContain('g1');
    expect(
      goalsResultText('add', {
        status: 'refused',
        code: 'TOO_MANY_GOALS',
        reason: 'too many',
      }),
    ).toEqual({
      text: 'Not changed (TOO_MANY_GOALS): too many.',
      isError: true,
    });
    expect(goalsListText([])).toBe(
      'This run has no goals yet. Record them with action "set".',
    );
    expect(goalsListText([], false)).toBe(
      'This run has no goals yet; its lead records them.',
    );
    expect(goalsLeadOnlyText()).toMatch(
      /^Not changed: only the lead of this team run writes its goals, in its own conversation/,
    );
  });
});
