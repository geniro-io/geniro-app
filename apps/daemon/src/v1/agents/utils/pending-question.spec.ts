import { describe, expect, it } from 'vitest';

import { pluginProposal } from '../__tests__/plugin-proposal';
import {
  pendingCardRequestIds,
  readPendingCards,
  readPendingQuestion,
  serializePendingCards,
  serializePendingQuestion,
} from './pending-question';

describe('pending question snapshots', () => {
  const SNAPSHOT = {
    kind: 'question' as const,
    requestId: 'req-1',
    title: 'Pick a database',
    questions: [
      {
        question: 'Which database?',
        options: [{ label: 'Postgres' }, { label: 'SQLite' }],
      },
    ],
  };

  const PLUGIN_PROPOSAL = pluginProposal();

  it('round-trips what re-tracking a standing card needs', () => {
    expect(readPendingQuestion(serializePendingQuestion(SNAPSHOT))).toEqual(
      SNAPSHOT,
    );
  });

  it('keeps a card that carried no title', () => {
    const untitled = { ...SNAPSHOT, title: null };

    expect(readPendingQuestion(serializePendingQuestion(untitled))).toEqual(
      untitled,
    );
  });

  it('normalizes the stored questions rather than trusting them', () => {
    // One normalizer for the live path and this one, so a snapshot can never
    // carry a shape the ask itself would have refused. Here: an option with no
    // label, which `readHostQuestions` drops.
    const stored = JSON.stringify({
      kind: 'question',
      requestId: 'req-1',
      title: null,
      questions: [
        {
          question: 'Which database?',
          options: [{ label: 'Postgres' }, { nope: true }],
        },
      ],
    });

    const read = readPendingQuestion(stored);
    const questions = read?.kind === 'question' ? read.questions : [];
    expect(questions[0]?.options).toEqual([{ label: 'Postgres' }]);
  });

  it.each([
    [
      'a card no reader accepts',
      '{"kind":"patch","requestId":"old-patch"}',
      ['old-patch'],
    ],
    [
      'a list with one no reader accepts',
      '[{"requestId":"a"},null,{"requestId":"b"}]',
      ['a', 'b'],
    ],
    ['a row with no id', '{"kind":"patch"}', []],
    ['text that is not JSON', '{not json', []],
    ['an empty column', null, []],
  ])('reads the card ids of %s', (_name, stored, ids) => {
    expect(pendingCardRequestIds(stored)).toEqual(ids);
  });

  it('round-trips the cards of a run: none, one as a build before lists stored it, and several', () => {
    const second = { ...SNAPSHOT, requestId: 'req-2' };

    expect(serializePendingCards([])).toBeNull();
    expect(readPendingCards(null)).toEqual([]);
    expect(serializePendingCards([SNAPSHOT])).toBe(
      serializePendingQuestion(SNAPSHOT),
    );
    expect(readPendingCards(serializePendingCards([SNAPSHOT]))).toEqual([
      SNAPSHOT,
    ]);
    expect(readPendingCards(serializePendingCards([SNAPSHOT, second]))).toEqual(
      [SNAPSHOT, second],
    );
  });

  it('round-trips a plan', () => {
    const plan = {
      kind: 'plan' as const,
      requestId: 'req-plan',
      title: 'Make the queue test deterministic',
      steps: [{ title: 'Replace the sleep', detail: 'wait for the queue' }],
    };

    expect(readPendingQuestion(serializePendingQuestion(plan))).toEqual(plan);
  });

  it('round-trips a project-instructions card, and drops one that does not read', () => {
    const project = {
      kind: 'project' as const,
      requestId: 'req-project',
      change: {
        projectId: 'p-billing',
        project: 'Billing',
        previous: null,
        next: 'Use pnpm.',
        blocks: [{ id: 'b1', title: '', text: 'Use pnpm.' }],
        baseRevision: 2,
        ids: ['P-1', 'P-2'],
        cardSeq: 9,
      },
    };
    expect(readPendingQuestion(serializePendingQuestion(project))).toEqual(
      project,
    );
    expect(
      readPendingQuestion(
        JSON.stringify({
          ...project,
          change: { ...project.change, ids: ['W-1'] },
        }),
      ),
    ).toBeNull();
  });

  it('round-trips a resource card, and drops one whose card does not read', () => {
    const resource = {
      kind: 'resource' as const,
      requestId: 'req-resource',
      card: {
        toolName: 'delete_group' as const,
        plan: { groupId: 'g-1', hash: 'abc' },
        input: {
          resource: 'group' as const,
          action: 'delete' as const,
          name: 'Clients',
          summary: 'Delete group Clients',
          primary: 'Delete group',
        },
      },
    };
    expect(readPendingQuestion(serializePendingQuestion(resource))).toEqual(
      resource,
    );
    expect(
      readPendingQuestion(
        JSON.stringify({
          ...resource,
          card: { ...resource.card, toolName: 'read_settings' },
        }),
      ),
    ).toBeNull();
  });

  it('round-trips a plugin card, and drops one whose proposal does not read', () => {
    const plugin = {
      kind: 'plugin' as const,
      requestId: 'req-plugin',
      proposal: PLUGIN_PROPOSAL,
    };
    expect(readPendingQuestion(serializePendingQuestion(plugin))).toEqual(
      plugin,
    );
    expect(
      readPendingQuestion(
        JSON.stringify({
          ...plugin,
          proposal: { ...PLUGIN_PROPOSAL, refreshMinutes: 0 },
        }),
      ),
    ).toBeNull();
  });

  it('writes a question with its kind, so every row names what it is', () => {
    expect(JSON.parse(serializePendingQuestion(SNAPSHOT))).toMatchObject({
      kind: 'question',
    });
  });

  it.each([
    [
      'a question from an older build that names no kind',
      JSON.stringify({
        requestId: 'req-1',
        title: null,
        questions: SNAPSHOT.questions,
      }),
    ],
    ['an empty column', ''],
    ['a null column', null],
    ['text that is not JSON', '{not json'],
    ['JSON that is not an object', '"hello"'],
    ['a snapshot with no request id', '{"kind":"question","questions":[]}'],
    [
      'a snapshot whose questions read as nothing',
      '{"kind":"question","requestId":"req-1","questions":[{"question":"?"}]}',
    ],
    [
      'a card whose kind is not one this build writes',
      JSON.stringify({
        kind: 'poll',
        requestId: 'req-1',
        title: null,
        questions: SNAPSHOT.questions,
      }),
    ],
    [
      'a plan with no readable step',
      '{"kind":"plan","requestId":"req-1","title":"T","steps":[]}',
    ],
    [
      'a plugin card whose proposal does not read',
      JSON.stringify({
        kind: 'plugin',
        requestId: 'req-1',
        proposal: { ...PLUGIN_PROPOSAL, buttons: [{ id: 'x', command: 'y' }] },
      }),
    ],
    [
      'a patch card stored by a build that still raised one',
      JSON.stringify({
        kind: 'patch',
        requestId: 'req-1',
        fingerprint: null,
        file_path: 'a.ts',
        old_string: 'const timeout = 30;',
        new_string: 'const timeout = 60;',
        summary: 'Raise the timeout',
      }),
    ],
  ])('answers null for %s', (_name, stored) => {
    // The column is TEXT that outlives the process that wrote it, so a row from
    // an older build or a database browser must cost the card rather than the
    // boot — the rehydration clears exactly what this refuses.
    expect(readPendingQuestion(stored)).toBeNull();
  });
});
