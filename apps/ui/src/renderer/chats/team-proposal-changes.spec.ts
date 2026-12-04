import { describe, expect, it } from 'vitest';

import {
  BIG_TEAM_CHANGE,
  RECORDED_REPLACE_PROPOSAL,
  REPLACE_TO_AUTO_PROPOSAL,
  RUN_CHANGE_PROPOSAL,
  STAGES_PROPOSAL,
} from './__fixtures__/member-team-proposals';
import {
  type PhrasedChange,
  phraseLibraryChanges,
  phraseRunChanges,
  textChangeExcerpt,
} from './team-proposal-changes';
import {
  isRunProposal,
  type ParsedLibraryProposal,
  type ParsedRunChange,
  proposalScanText,
  readTeamProposal,
} from './team-proposal-payload';

function library(input: unknown): ParsedLibraryProposal {
  const proposal = readTeamProposal(input);
  if (proposal === null || isRunProposal(proposal)) {
    throw new Error('expected a library proposal');
  }
  return proposal;
}

function runChange(input: unknown): ParsedRunChange {
  const proposal = readTeamProposal(input);
  if (
    proposal === null ||
    !isRunProposal(proposal) ||
    proposal.mode !== 'run-change'
  ) {
    throw new Error('expected a run change');
  }
  return proposal;
}

const agentName = (agent: string): string => agent;

function changeOf(
  changes: ReturnType<typeof phraseLibraryChanges>,
  key: string,
): PhrasedChange {
  const change = changes.byKey.get(key);
  if (change === undefined) {
    throw new Error('no change for ' + key);
  }
  return change;
}

function withDiff(
  base: unknown,
  diff: Record<string, unknown>,
  team?: Record<string, unknown>,
): unknown {
  const source = base as {
    diff: Record<string, unknown>;
    team: Record<string, unknown>;
  };
  return {
    ...source,
    diff: {
      identical: false,
      teamFields: [],
      addedMembers: [],
      removedMembers: [],
      changedMembers: [],
      addedBlocks: [],
      removedBlocks: [],
      changedBlocks: [],
      addedStages: [],
      removedStages: [],
      changedStages: [],
      ...diff,
    },
    ...(team === undefined ? {} : { team: { ...source.team, ...team } }),
  };
}

describe('phraseLibraryChanges', () => {
  it('names members and stages in the values a change quotes, never their ids', () => {
    const proposal = library(BIG_TEAM_CHANGE);
    const changes = phraseLibraryChanges(proposal, agentName);
    expect(changeOf(changes, 'team:stages').lines[0]?.before).toBe(
      'Intake, Triage, Fix, Docs, Verify, Review, Approve, Ship, Notify',
    );
    expect(changeOf(changes, 'team:stages').lines[0]?.after).toBe(
      'Intake, Triage, Docs, Fix, Verify, Review, Approve, Ship, Notify',
    );
    expect(changeOf(changes, 'stage:approve').lines).toEqual([
      expect.objectContaining({
        label: 'Next',
        before: 'Ship',
        after: 'Ship, Notify',
      }),
    ]);
  });

  it('names the members a trigger, a member order, a responsible list and an audience reach', () => {
    const proposal = library(
      withDiff(RECORDED_REPLACE_PROPOSAL, {
        teamFields: [
          {
            field: 'triggers',
            before: '[{"kind":"first-message","member":"coder"}]',
            after: '[{"kind":"first-message","member":"reviewer"}]',
          },
          {
            field: 'members',
            before: '["coder","reviewer"]',
            after: '["reviewer","coder"]',
          },
        ],
        changedStages: [
          {
            id: 'build',
            fields: [
              {
                field: 'responsible',
                before: '["coder"]',
                after: '["reviewer","coder"]',
              },
            ],
          },
        ],
        changedBlocks: [
          {
            id: 'style',
            fields: [
              { field: 'audience', before: '["coder"]', after: '"everyone"' },
            ],
          },
        ],
      }),
    );
    const changes = phraseLibraryChanges(proposal, agentName);
    expect(changeOf(changes, 'team:triggers').lines[0]).toMatchObject({
      label: 'First message',
      before: 'Coder',
      after: 'Reviewer',
    });
    expect(changeOf(changes, 'team:members').lines[0]).toMatchObject({
      label: 'Member order',
      before: 'Coder, Reviewer',
      after: 'Reviewer, Coder',
    });
    expect(changeOf(changes, 'stage:build').lines[0]).toMatchObject({
      label: 'Responsible',
      after: 'Reviewer, Coder',
    });
    expect(changeOf(changes, 'block:style').lines[0]).toMatchObject({
      label: 'Audience',
      before: 'Coder',
      after: 'Everyone',
    });
  });

  it('words each approval mode', () => {
    const changes = phraseLibraryChanges(
      library(REPLACE_TO_AUTO_PROPOSAL),
      agentName,
    );
    expect(changeOf(changes, 'member:coder').lines[0]).toMatchObject({
      label: 'Approval',
      before: 'Asks first',
      after: 'Runs without asking',
      toAuto: true,
    });
    expect(changeOf(changes, 'member:reviewer').lines[0]).toMatchObject({
      before: 'Runs without asking',
      after: 'Asks first',
      toAuto: false,
    });
    const accepting = phraseLibraryChanges(
      library(
        withDiff(RECORDED_REPLACE_PROPOSAL, {
          changedMembers: [
            {
              id: 'reviewer',
              fields: [
                { field: 'approval', before: '"ask"', after: '"acceptEdits"' },
              ],
            },
          ],
        }),
      ),
      agentName,
    );
    expect(changeOf(accepting, 'member:reviewer').lines[0]).toMatchObject({
      before: 'Asks first',
      after: 'Accepts edits, asks for the rest',
    });
  });

  it('words autoReview as Auto review and never flags it as running unasked', () => {
    const changes = phraseLibraryChanges(
      library(
        withDiff(RECORDED_REPLACE_PROPOSAL, {
          changedMembers: [
            {
              id: 'reviewer',
              fields: [
                { field: 'approval', before: '"ask"', after: '"autoReview"' },
              ],
            },
          ],
        }),
      ),
      agentName,
    );
    expect(changeOf(changes, 'member:reviewer').lines[0]).toMatchObject({
      before: 'Asks first',
      after: 'Auto review',
      toAuto: false,
    });
  });

  it('labels the technical fields in words', () => {
    const changes = phraseLibraryChanges(library(BIG_TEAM_CHANGE), agentName);
    expect(changeOf(changes, 'member:release').lines).toEqual([
      expect.objectContaining({
        label: 'MCP servers off',
        before: 'none',
        after: 'github',
      }),
      expect.objectContaining({
        label: 'Model parameters',
        before: 'not set',
        after: 'reasoning: high',
      }),
      expect.objectContaining({
        label: 'Config folder',
        before: 'not set',
        after: '/Users/me/work/claude',
      }),
    ]);
  });

  it('keeps a field it does not know under its own name, never dropping it', () => {
    const changes = phraseLibraryChanges(
      library(
        withDiff(RECORDED_REPLACE_PROPOSAL, {
          changedMembers: [
            {
              id: 'reviewer',
              fields: [{ field: 'mysteryField', before: '"a"', after: '"b"' }],
            },
          ],
        }),
      ),
      agentName,
    );
    expect(changeOf(changes, 'member:reviewer').lines).toEqual([
      expect.objectContaining({
        field: 'mysteryField',
        label: 'mysteryField',
        before: 'a',
        after: 'b',
      }),
    ]);
  });

  it('names a removed entry that quotes no fields by its id', () => {
    const changes = phraseLibraryChanges(
      library(
        withDiff(RECORDED_REPLACE_PROPOSAL, {
          removedMembers: [{ id: 'ghost', fields: [] }],
        }),
      ),
      agentName,
    );
    expect(changeOf(changes, 'member:ghost')).toMatchObject({
      name: 'ghost',
      kind: 'removed',
      lines: [],
    });
    expect(changes.removedMembers).toEqual([
      {
        id: 'ghost',
        name: 'ghost',
        role: null,
        agent: null,
        model: null,
        effort: null,
        approval: null,
      },
    ]);
  });

  it('synthesises each removed row from the fields the daemon quoted', () => {
    const changes = phraseLibraryChanges(library(BIG_TEAM_CHANGE), agentName);
    expect(changes.removedMembers).toEqual([
      {
        id: 'legacy-bot',
        name: 'Legacy bot',
        role: 'Triages old issues',
        agent: 'claude',
        model: 'haiku',
        effort: null,
        approval: 'auto',
      },
    ]);
    expect(changes.removedStages).toEqual([
      {
        id: 'legacy-gate',
        title: 'Legacy gate',
        goal: 'Manual sign-off by the owner.',
      },
    ]);
    expect(changes.removedBlocks).toEqual([
      {
        id: 'old-note',
        title: 'Old note',
        text: 'Retired in the last release.',
        audience: ['scribe', 'legacy-bot'],
      },
    ]);
  });

  it('shows a value the daemon cut as it arrived, never guessed', () => {
    const cut = '["ship","no… [+30 chars]';
    const changes = phraseLibraryChanges(
      library(
        withDiff(STAGES_PROPOSAL, {
          changedStages: [
            {
              id: 'build',
              fields: [{ field: 'next', before: '["ship"]', after: cut }],
            },
          ],
        }),
      ),
      agentName,
    );
    expect(changeOf(changes, 'stage:build').lines[0]?.after).toBe(cut);
  });

  it('draws one change per entity, with its field lines under it', () => {
    const changes = phraseLibraryChanges(library(BIG_TEAM_CHANGE), agentName);
    expect(changes.list).toHaveLength(8);
    expect(changeOf(changes, 'member:release').lines).toHaveLength(3);
    expect(changeOf(changes, 'member:scribe').lines).toHaveLength(1);
    expect(changeOf(changes, 'member:legacy-bot').lines).toHaveLength(0);
  });

  it('lists the changes that make an agent run unasked first', () => {
    const changes = phraseLibraryChanges(library(BIG_TEAM_CHANGE), agentName);
    expect(changes.list[0]).toMatchObject({
      key: 'member:scribe',
      toAuto: true,
    });
    expect(changes.list.slice(1).every((change) => !change.toAuto)).toBe(true);
  });

  it('names every drawn name inside the text the approve gate scans', () => {
    const proposal = library(BIG_TEAM_CHANGE);
    const scan = proposalScanText(proposal);
    const changes = phraseLibraryChanges(proposal, agentName);
    for (const change of changes.list) {
      if (change.scope !== 'team') {
        expect(scan).toContain(change.name);
      }
    }
    for (const removed of changes.removedMembers) {
      expect(scan).toContain(removed.name);
    }
    for (const removed of changes.removedStages) {
      expect(scan).toContain(removed.title);
    }
  });
});

describe('phraseRunChanges', () => {
  it('lists the run changes unasked-first, then each field as a was → now line', () => {
    const changes = phraseRunChanges(runChange(RUN_CHANGE_PROPOSAL));
    expect(changes.list.map((change) => [change.kind, change.name])).toEqual([
      ['added', 'Tester'],
      ['removed', 'Reviewer'],
      ['changed', 'Coder'],
    ]);
    expect(changeOf(changes, 'member:coder').lines[0]).toMatchObject({
      label: 'Role',
      before: 'Writes the change',
      after: 'Writes the change and its tests',
    });
  });

  it('names a model change in words', () => {
    const changes = phraseRunChanges({
      changes: [
        {
          op: 'update',
          memberId: 'coder',
          name: 'Coder',
          fields: [{ field: 'model', before: 'sonnet', after: 'opus' }],
          task: null,
        },
      ],
    } as unknown as Pick<ParsedRunChange, 'changes'>);
    expect(changeOf(changes, 'member:coder').lines[0]).toMatchObject({
      label: 'Model',
      before: 'sonnet',
      after: 'opus',
    });
  });
});

describe('textChangeExcerpt', () => {
  it('keeps only the changed middle, marked with … on each side it cut', () => {
    const before = 'a'.repeat(200) + 'X' + 'b'.repeat(200);
    const after = 'a'.repeat(200) + 'Y' + 'b'.repeat(200);
    expect(textChangeExcerpt(before, after)).toEqual({
      before: '…' + 'a'.repeat(80) + 'X' + 'b'.repeat(80) + '…',
      after: '…' + 'a'.repeat(80) + 'Y' + 'b'.repeat(80) + '…',
    });
  });

  it('marks no cut where the text starts or ends with the change', () => {
    expect(textChangeExcerpt('Xabc', 'Yabc')).toEqual({
      before: 'Xabc',
      after: 'Yabc',
    });
  });
});

describe('list order changes', () => {
  it('reads a stage order as one line of names however long, never as two sides', () => {
    const changes = phraseLibraryChanges(library(BIG_TEAM_CHANGE), agentName);
    const order = changeOf(changes, 'team:stages').lines[0];
    expect(order?.label).toBe('Stage order');
    expect(order?.before.length).toBeGreaterThan(60);
    expect(order?.long).toBe(false);
  });
});
