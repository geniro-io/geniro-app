import { describe, expect, it } from 'vitest';

import { changeRows, createRows, noticesOf } from './project-card';

const names = {
  groupName: (id: string) => id,
  profileName: (dir: string) => dir,
};

const next = (approval: string | null) => ({
  autopilotEnabled: false,
  autopilotIntakeStatus: 'todo' as const,
  autopilotMaxConcurrent: 1,
  approval,
});

describe('the Model row', () => {
  it('names the project’s agent beside the model a create card shows, and none for a team or no model', () => {
    const modelRow = (values: Record<string, unknown>) =>
      createRows({ name: 'Atlas', ...values }, names).find(
        (row) => row.label === 'Model',
      );

    expect(modelRow({ agentKind: 'claude', model: 'claude-opus-5-5' })).toEqual(
      {
        label: 'Model',
        value: 'claude-opus-5-5',
        modelAgent: 'claude',
      },
    );
    expect(modelRow({ teamSlug: 'crew', model: 'claude-opus-5-5' })).toEqual({
      label: 'Model',
      value: 'claude-opus-5-5',
    });
    expect(modelRow({ agentKind: 'claude' })).toEqual({
      label: 'Model',
      value: 'default',
    });
  });

  it('names each side’s agent on a model change, the agent before and after it', () => {
    expect(
      changeRows(
        [{ field: 'model', was: 'claude-opus-5-5', becomes: 'gpt-x' }],
        names,
        { was: 'claude', becomes: 'codex' },
      ),
    ).toEqual([
      {
        label: 'Model',
        was: 'claude-opus-5-5',
        becomes: 'gpt-x',
        tag: 'changed',
        modelAgents: { was: 'claude', becomes: 'codex' },
      },
    ]);
    expect(
      changeRows([{ field: 'model', was: 'gpt-x', becomes: null }], names, {
        was: 'codex',
        becomes: 'codex',
      })[0]?.modelAgents,
    ).toEqual({ was: 'codex', becomes: null });
    expect(
      changeRows([{ field: 'name', was: 'A', becomes: 'B' }], names, {
        was: 'codex',
        becomes: 'codex',
      })[0],
    ).not.toHaveProperty('modelAgents');
  });
});

describe('noticesOf', () => {
  it('warns when approval becomes auto', () => {
    expect(noticesOf(next('auto'), new Set(['approval']))).toEqual([
      'Runs without asking: the agent runs every tool without a question.',
    ]);
  });

  it('never says cards start from done, for a project saved with that intake', () => {
    const [notice] = noticesOf(
      {
        ...next(null),
        autopilotEnabled: true,
        autopilotIntakeStatus: 'done',
      },
      new Set(['autopilotEnabled']),
    );

    expect(notice).toContain('starts nothing');
  });

  it('stays quiet for autoReview, which can still ask', () => {
    expect(noticesOf(next('autoReview'), new Set(['approval']))).toEqual([]);
  });
});
