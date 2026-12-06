import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PRACTICE,
  EMPTY_PRACTICE_SAMPLE,
  type PracticeProgress,
  type PracticeSample,
} from '../../shared/contracts';
import {
  currentStep,
  doneCount,
  hasSampleItems,
  MAX_SAMPLE_CONFIGS,
  minutesLeft,
  practiceActive,
  type PracticeFacts,
  practicePanelShown,
  practiceSettled,
  practiceStepView,
  reachedSteps,
  type SampleProjectFacts,
  sampleProjectOf,
  type SampleRunFacts,
  withReachedSteps,
} from './practice-steps';

function run(overrides: Partial<SampleRunFacts> = {}): SampleRunFacts {
  return {
    id: 'r1',
    pinnedPosition: null,
    color: null,
    groupId: null,
    ...overrides,
  };
}

function project(
  overrides: Partial<SampleProjectFacts> = {},
): SampleProjectFacts {
  return {
    id: 'p1',
    name: 'Shop',
    folder: '/practice/shop-website',
    agentKind: null,
    model: null,
    teamSlug: null,
    instructionBlocks: [],
    ...overrides,
  };
}

function facts(overrides: Partial<PracticeFacts> = {}): PracticeFacts {
  return {
    runs: [run()],
    project: null,
    runConfigs: [],
    overlay: null,
    ...overrides,
  };
}

function practice(overrides: Partial<PracticeProgress> = {}): PracticeProgress {
  return {
    ...DEFAULT_PRACTICE,
    startedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('reachedSteps', () => {
  it('reads nothing from untouched sample threads', () => {
    expect([...reachedSteps(facts(), EMPTY_PRACTICE_SAMPLE)]).toEqual([]);
  });

  it('ticks pin from a pinned position, including position 0', () => {
    const reached = reachedSteps(
      facts({ runs: [run(), run({ id: 'r2', pinnedPosition: 0 })] }),
      EMPTY_PRACTICE_SAMPLE,
    );
    expect([...reached]).toEqual(['pin']);
  });

  it('ticks color from a set color', () => {
    const reached = reachedSteps(
      facts({ runs: [run({ color: 'red' })] }),
      EMPTY_PRACTICE_SAMPLE,
    );
    expect([...reached]).toEqual(['color']);
  });

  it('ticks group only for a group made after the practice started', () => {
    const sample = { ...EMPTY_PRACTICE_SAMPLE, groupIdsAtStart: ['old'] };

    expect([
      ...reachedSteps(facts({ runs: [run({ groupId: 'old' })] }), sample),
    ]).toEqual([]);
    expect([
      ...reachedSteps(facts({ runs: [run({ groupId: 'new' })] }), sample),
    ]).toEqual(['group']);
  });

  it('ticks project only with an agent and a model, or a team, not an agent alone', () => {
    const agentOnly = project({ agentKind: 'claude', model: null });
    const modelOnly = project({ agentKind: null, model: 'sonnet' });
    const withModel = project({ agentKind: 'claude', model: 'sonnet' });
    const withTeam = project({ teamSlug: 'support' });

    expect([
      ...reachedSteps(facts({ project: agentOnly }), EMPTY_PRACTICE_SAMPLE),
    ]).toEqual([]);
    expect([
      ...reachedSteps(facts({ project: modelOnly }), EMPTY_PRACTICE_SAMPLE),
    ]).toEqual([]);
    expect([
      ...reachedSteps(facts({ project: withModel }), EMPTY_PRACTICE_SAMPLE),
    ]).toEqual(['project']);
    expect([
      ...reachedSteps(facts({ project: withTeam }), EMPTY_PRACTICE_SAMPLE),
    ]).toEqual(['project', 'team']);
  });

  it('ticks config only when a runConfig points at the sample project', () => {
    const configs = [{ id: 'c1', projectId: 'other' }];

    expect([
      ...reachedSteps(
        facts({ project: project(), runConfigs: configs }),
        EMPTY_PRACTICE_SAMPLE,
      ),
    ]).toEqual([]);
    expect([
      ...reachedSteps(
        facts({
          project: project(),
          runConfigs: [{ id: 'c2', projectId: 'p1' }],
        }),
        EMPTY_PRACTICE_SAMPLE,
      ),
    ]).toEqual(['config']);
    expect([
      ...reachedSteps(
        facts({ project: null, runConfigs: [{ id: 'c2', projectId: 'p1' }] }),
        EMPTY_PRACTICE_SAMPLE,
      ),
    ]).toEqual([]);
  });
});

describe('sampleProjectOf', () => {
  const sample: PracticeSample = {
    ...EMPTY_PRACTICE_SAMPLE,
    folder: '/practice/shop-website',
  };

  it('picks only a project whose folder is exactly the sample folder', () => {
    expect(
      sampleProjectOf([project({ id: 'parent', folder: '/practice' })], sample),
    ).toBeNull();
    expect(
      sampleProjectOf(
        [project({ id: 'child', folder: '/practice/shop-website/src' })],
        sample,
      ),
    ).toBeNull();
    expect(sampleProjectOf([project({ id: 'own' })], sample)?.id).toBe('own');
  });

  it('prefers the recorded project when two share the sample folder', () => {
    const projects = [project({ id: 'a' }), project({ id: 'b' })];

    expect(sampleProjectOf(projects, { ...sample, projectId: 'b' })?.id).toBe(
      'b',
    );
    expect(sampleProjectOf(projects, sample)?.id).toBe('a');
  });

  it('picks nothing when the sample has no folder', () => {
    expect(
      sampleProjectOf([project()], { ...sample, folder: null }),
    ).toBeNull();
  });
});

describe('withReachedSteps', () => {
  it('marks reached steps done and records the new group once', () => {
    const start = practice({
      sample: { ...EMPTY_PRACTICE_SAMPLE, groupIdsAtStart: ['old'] },
    });
    const reached = facts({
      runs: [run({ pinnedPosition: 1, groupId: 'new' })],
    });

    const next = withReachedSteps(start, reached);

    expect(next?.steps).toEqual({ pin: 'done', group: 'done' });
    expect(next?.sample.groupIds).toEqual(['new']);
    expect(withReachedSteps(next as PracticeProgress, reached)).toBeNull();
  });

  it('turns a skipped step into done when it is reached', () => {
    const start = practice({ steps: { color: 'skipped' } });

    const next = withReachedSteps(
      start,
      facts({ runs: [run({ color: 'blue' })] }),
    );

    expect(next?.steps.color).toBe('done');
  });

  it('records a new group in groupIds even when its step is already done', () => {
    const start = practice({ steps: { group: 'done' } });

    const next = withReachedSteps(
      start,
      facts({ runs: [run({ groupId: 'g1' })] }),
    );

    expect(next?.sample.groupIds).toEqual(['g1']);
  });

  it('ticks project and config for a project of the user in the sample folder but records none of it', () => {
    const next = withReachedSteps(
      practice(),
      facts({
        project: project({ agentKind: 'claude', model: 'sonnet' }),
        runConfigs: [{ id: 'c1', projectId: 'p1' }],
      }),
    );

    expect(next?.steps).toEqual({ project: 'done', config: 'done' });
    expect(next?.sample.projectId).toBeNull();
    expect(next?.sample.configIds).toEqual([]);
  });

  it('records the configurations of the project the practice made, once', () => {
    const start = practice({
      sample: { ...EMPTY_PRACTICE_SAMPLE, projectId: 'p1' },
    });
    const withProject = facts({
      project: project({ agentKind: 'claude', model: 'sonnet' }),
      runConfigs: [{ id: 'c1', projectId: 'p1' }],
    });

    const next = withReachedSteps(start, withProject);

    expect(next?.steps).toEqual({ project: 'done', config: 'done' });
    expect(next?.sample.projectId).toBe('p1');
    expect(next?.sample.configIds).toEqual(['c1']);

    const again = withReachedSteps(next as PracticeProgress, withProject);
    expect(again).toBeNull();

    const added = withReachedSteps(
      next as PracticeProgress,
      facts({
        project: project({ agentKind: 'claude', model: 'sonnet' }),
        runConfigs: [
          { id: 'c1', projectId: 'p1' },
          { id: 'c2', projectId: 'p1' },
        ],
      }),
    );
    expect(added?.sample.configIds).toEqual(['c1', 'c2']);
  });

  it('caps the recorded configurations at MAX_SAMPLE_CONFIGS, keeping the earliest', () => {
    const earlier = Array.from(
      { length: MAX_SAMPLE_CONFIGS - 1 },
      (_, index) => `old${index}`,
    );
    const start = practice({
      sample: { ...EMPTY_PRACTICE_SAMPLE, projectId: 'p1', configIds: earlier },
    });

    const next = withReachedSteps(
      start,
      facts({
        project: project(),
        runConfigs: [
          { id: 'c1', projectId: 'p1' },
          { id: 'c2', projectId: 'p1' },
        ],
      }),
    );

    expect(next?.sample.configIds).toHaveLength(MAX_SAMPLE_CONFIGS);
    expect(next?.sample.configIds).toEqual([...earlier, 'c1']);
  });

  it('returns null when nothing changes', () => {
    expect(withReachedSteps(practice(), facts())).toBeNull();
    expect(
      withReachedSteps(
        practice({ steps: { pin: 'done' } }),
        facts({ runs: [run({ pinnedPosition: 0 })] }),
      ),
    ).toBeNull();
  });
});

describe('step progress', () => {
  it('currentStep is the first step with no state, skipping done and skipped ones', () => {
    expect(currentStep(practice())).toBe('pin');
    expect(currentStep(practice({ steps: { pin: 'done' } }))).toBe('color');
    expect(
      currentStep(practice({ steps: { pin: 'done', color: 'skipped' } })),
    ).toBe('group');
    expect(
      currentStep(
        practice({ steps: { pin: 'done', color: 'skipped', group: 'done' } }),
      ),
    ).toBe('project');
    expect(
      currentStep(
        practice({
          steps: {
            pin: 'done',
            color: 'skipped',
            group: 'done',
            project: 'done',
            config: 'skipped',
          },
        }),
      ),
    ).toBe('team');
    expect(
      currentStep(
        practice({
          steps: {
            pin: 'done',
            color: 'skipped',
            group: 'done',
            project: 'done',
            config: 'skipped',
            team: 'done',
          },
        }),
      ),
    ).toBe('rule');
    expect(
      currentStep(
        practice({
          steps: {
            pin: 'done',
            color: 'skipped',
            group: 'done',
            project: 'done',
            config: 'skipped',
            team: 'done',
            rule: 'skipped',
          },
        }),
      ),
    ).toBeNull();
  });

  it('doneCount counts done steps and not skipped ones', () => {
    expect(
      doneCount(practice({ steps: { pin: 'done', color: 'skipped' } })),
    ).toBe(1);
  });

  it('practiceSettled holds once every step is done or skipped', () => {
    expect(practiceSettled(practice({ steps: { pin: 'done' } }))).toBe(false);
    expect(
      practiceSettled(
        practice({ steps: { pin: 'done', color: 'skipped', group: 'done' } }),
      ),
    ).toBe(false);
    expect(
      practiceSettled(
        practice({
          steps: {
            pin: 'done',
            color: 'skipped',
            group: 'done',
            project: 'done',
            config: 'skipped',
          },
        }),
      ),
    ).toBe(false);
    expect(
      practiceSettled(
        practice({
          steps: {
            pin: 'done',
            color: 'skipped',
            group: 'done',
            project: 'done',
            config: 'skipped',
            team: 'done',
            rule: 'skipped',
          },
        }),
      ),
    ).toBe(true);
  });

  it('minutesLeft counts open steps and never drops under one', () => {
    expect(minutesLeft(practice())).toBe(7);
    expect(minutesLeft(practice({ steps: { pin: 'done' } }))).toBe(6);
    expect(
      minutesLeft(
        practice({
          steps: {
            pin: 'done',
            color: 'done',
            group: 'done',
            project: 'done',
            config: 'done',
          },
        }),
      ),
    ).toBe(2);
    expect(
      minutesLeft(
        practice({
          steps: {
            pin: 'done',
            color: 'done',
            group: 'done',
            project: 'done',
            config: 'done',
            team: 'done',
            rule: 'done',
          },
        }),
      ),
    ).toBe(1);
  });
});

describe('practiceActive', () => {
  it('needs a start and an open outcome', () => {
    expect(practiceActive(practice())).toBe(true);
    expect(practiceActive(DEFAULT_PRACTICE)).toBe(false);
    expect(practiceActive(practice({ outcome: 'kept' }))).toBe(false);
    expect(practiceActive(practice({ outcome: 'removed' }))).toBe(false);
  });
});

describe('practicePanelShown', () => {
  it('shows an open, unhidden practice on the desktop', () => {
    expect(practicePanelShown(practice(), false)).toBe(true);
    expect(practicePanelShown(practice({ panelHidden: true }), false)).toBe(
      false,
    );
  });

  it('never shows the practice on a paired device, however wide', () => {
    expect(practicePanelShown(practice(), true)).toBe(false);
  });
});

describe('hasSampleItems', () => {
  it('is true for a recorded thread, group or folder', () => {
    expect(
      hasSampleItems(
        practice({ sample: { ...EMPTY_PRACTICE_SAMPLE, runIds: ['a'] } }),
      ),
    ).toBe(true);
    expect(
      hasSampleItems(
        practice({ sample: { ...EMPTY_PRACTICE_SAMPLE, groupIds: ['g'] } }),
      ),
    ).toBe(true);
    expect(
      hasSampleItems(
        practice({ sample: { ...EMPTY_PRACTICE_SAMPLE, folder: '/p' } }),
      ),
    ).toBe(true);
    expect(
      hasSampleItems(
        practice({
          sample: { ...EMPTY_PRACTICE_SAMPLE, teamSlug: 'plan-build-review' },
        }),
      ),
    ).toBe(true);
  });

  it('is false for an empty sample, and once the items are removed', () => {
    expect(hasSampleItems(practice())).toBe(false);
    expect(
      hasSampleItems(
        practice({
          outcome: 'removed',
          sample: { ...EMPTY_PRACTICE_SAMPLE, runIds: ['a'] },
        }),
      ),
    ).toBe(false);
  });
});

describe('practiceStepView', () => {
  it.each([
    ['pin', 'chats'],
    ['color', 'chats'],
    ['group', 'chats'],
    ['project', 'projects'],
    ['config', 'chats'],
    ['team', 'projects'],
    ['rule', 'projects'],
  ] as const)('opens "Show me" for %s on %s', (step, view) => {
    expect(practiceStepView(step)).toBe(view);
  });
});

describe('the team and project rule steps', () => {
  it('never ticks team for an empty team slug', () => {
    expect(
      reachedSteps(
        facts({ project: project({ teamSlug: '' }) }),
        EMPTY_PRACTICE_SAMPLE,
      ).has('team'),
    ).toBe(false);
  });

  it('ticks rule from a project block with text', () => {
    const reached = reachedSteps(
      facts({
        project: project({
          instructionBlocks: [
            { id: 'b1', title: 'Tests', text: 'Run the e2e tests.' },
          ],
        }),
      }),
      EMPTY_PRACTICE_SAMPLE,
    );
    expect(reached.has('rule')).toBe(true);
  });

  it('ticks rule from a member’s extra instructions in the overlay', () => {
    const reached = reachedSteps(
      facts({
        project: project({ teamSlug: 'crew' }),
        overlay: {
          members: { reviewer: { extraInstructions: 'Also run e2e.' } },
        },
      }),
      EMPTY_PRACTICE_SAMPLE,
    );
    expect(reached.has('rule')).toBe(true);
  });

  it('ticks rule from a team block only in this project', () => {
    const reached = reachedSteps(
      facts({
        project: project({ teamSlug: 'crew' }),
        overlay: {
          instructionBlocks: [
            { id: 'o1', title: '', text: 'Ship small.', audience: 'everyone' },
          ],
        },
      }),
      EMPTY_PRACTICE_SAMPLE,
    );
    expect(reached.has('rule')).toBe(true);
  });

  it('does not tick rule for blank blocks, blank extra instructions or no project', () => {
    expect(
      reachedSteps(
        facts({
          project: project({
            teamSlug: 'crew',
            instructionBlocks: [{ id: 'b1', title: 'Empty', text: '   ' }],
          }),
          overlay: {
            members: { reviewer: { extraInstructions: '  ' } },
            instructionBlocks: [
              { id: 'o1', title: 'x', text: '', audience: 'everyone' },
            ],
          },
        }),
        EMPTY_PRACTICE_SAMPLE,
      ).has('rule'),
    ).toBe(false);
    expect(
      reachedSteps(
        facts({
          overlay: { members: { reviewer: { extraInstructions: 'x' } } },
        }),
        EMPTY_PRACTICE_SAMPLE,
      ).has('rule'),
    ).toBe(false);
  });

  it('marks team and rule done in the practice record', () => {
    const next = withReachedSteps(
      practice(),
      facts({
        project: project({
          teamSlug: 'crew',
          instructionBlocks: [{ id: 'b1', title: 'T', text: 'Rule.' }],
        }),
      }),
    );
    expect(next?.steps).toMatchObject({ team: 'done', rule: 'done' });
  });
});
