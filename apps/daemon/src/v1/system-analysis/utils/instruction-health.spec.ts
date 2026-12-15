import { describe, expect, it } from 'vitest';

import { Run } from '../../runs/entity/run.entity';
import {
  InstructionSample,
  LESSON_SAMPLE_LIMIT,
  lessonHealth,
} from './instruction-health';

describe('system instruction health', () => {
  it('compares titles in both index formats without reporting the titles', () => {
    const sample = new InstructionSample(new Date(1), new Date(10));
    const title = 'Check the deployment logs before closing the ticket';
    sample.add(
      Object.assign(new Run(), {
        id: 'index',
        createdAt: new Date(4),
        memoryIndex: '- m12 [feedback] ' + title + ' (project, used today)',
        knowledgeIndex:
          '- release — ' + title + '. When: On a release (team, 3 KB)',
      }),
    );
    expect(sample.summary().crossSourceRepeats).toBe(1);
    expect(JSON.stringify(sample.summary())).not.toContain(title);
  });
  it('compares the oldest and newest selected run within each scope, omitting text and non-comparable runs', () => {
    const sample = new InstructionSample(new Date(1), new Date(10));
    const rule =
      'Check the selected branch and ticket before starting a deployment.';
    for (const [id, start, projectId, projectInstructions] of [
      ['late', 8, 'project', rule],
      ['outside', 0, 'project', 'old'],
      ['other', 9, 'other', 'other'],
      ['start', 2, 'project', 'abc'],
      ['mid', 6, 'project', 'x'],
    ] as const) {
      sample.add(
        Object.assign(new Run(), {
          id,
          createdAt: new Date(start),
          projectId,
          projectInstructions,
          customInstructions: rule,
        }),
      );
    }
    sample.add(
      Object.assign(new Run(), {
        teamId: 'broken',
        teamSnapshot: '{',
        createdAt: new Date(4),
      }),
    );
    const out = sample.summary();
    expect(out).toMatchObject({
      comparedScopes: 1,
      growingScopes: 1,
      crossSourceRepeats: 1,
      unreadableTeams: 1,
      largestIncreases: [
        {
          fromRunId: 'start',
          toRunId: 'late',
          chars: rule.length - 3,
          delta: { project: rule.length - 3, custom: 0 },
        },
      ],
    });
    expect(JSON.stringify(out)).not.toContain(rule);
  });
  it('counts repeats per source scope and separates saved volume from reviewed candidates', () => {
    const row = {
      status: 'saved' as const,
      rule: 'Do this.',
      projectId: 'alpha',
      teamSlug: null,
      target: JSON.stringify({ kind: 'knowledge', handle: null }),
      dedup: JSON.stringify({ verdict: 'new', handle: null }),
    };
    expect(
      lessonHealth([
        row,
        {
          ...row,
          status: 'skipped_duplicate',
          dedup: JSON.stringify({ verdict: 'refines', handle: 'm12' }),
        },
        {
          ...row,
          status: 'proposed',
          projectId: 'other',
          dedup: JSON.stringify({
            verdict: 'broken_again',
            handle: 'm3',
            reviewReason: 'Possible overlap',
          }),
        },
        { ...row, target: '{}' },
      ]),
    ).toMatchObject({
      repeatedRules: 1,
      skippedDuplicates: 1,
      savedChars: { 'knowledge.project': 8 },
      overlaps: 1,
      brokenAgain: 1,
      refinements: 1,
      unavailableTargets: 1,
    });
    expect(
      lessonHealth(Array.from({ length: LESSON_SAMPLE_LIMIT + 1 }, () => row)),
    ).toMatchObject({ sampled: LESSON_SAMPLE_LIMIT, truncated: true });
  });
});
