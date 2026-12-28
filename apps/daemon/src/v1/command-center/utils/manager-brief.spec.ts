import { describe, expect, it } from 'vitest';

import {
  HOST_ADD_TODO_TOOL,
  HOST_ARCHIVE_THREADS_TOOL,
  HOST_CLOSE_TODO_TOOL,
  HOST_TELL_THREADS_TOOL,
} from '../../agents/chat.types';
import { composeManagerBrief, type RosterBriefLine } from './manager-brief';

const ROSTER: RosterBriefLine[] = [
  {
    handle: 't1',
    title: 'Billing  cache',
    project: 'Billing',
    reason: 'auto',
    note: 'waits for the schema to land',
  },
  {
    handle: 't2',
    title: 'Docs',
    project: null,
    reason: 'user',
    note: null,
  },
  {
    handle: 't3',
    title: 'Release',
    project: 'Web',
    reason: 'manager',
    note: 'owns the tag',
  },
];

describe('composeManagerBrief', () => {
  it('composes the same text for the same roster, byte for byte', () => {
    const again = structuredClone(ROSTER);

    expect(composeManagerBrief(again)).toBe(composeManagerBrief(ROSTER));
  });

  it('lists every handle with its title, project, why it is there and its note', () => {
    const brief = composeManagerBrief(ROSTER);

    expect(brief).toContain(
      '- t1 · Billing cache · Billing · active · note: waits for the schema to land',
    );
    expect(brief).toContain('- t2 · Docs · no project · added by the user');
    expect(brief).toContain(
      '- t3 · Release · Web · started by you · note: owns the tag',
    );
  });

  it('names the tool that reaches the threads by its wire name', () => {
    expect(composeManagerBrief(ROSTER)).toContain(
      `\`${HOST_TELL_THREADS_TOOL}\``,
    );
  });

  it('names the tools of the user’s own list by their wire names', () => {
    const brief = composeManagerBrief(ROSTER);

    expect(brief).toContain(`\`${HOST_ADD_TODO_TOOL}\``);
    expect(brief).toContain(`\`${HOST_CLOSE_TODO_TOOL}\``);
  });

  it('tells the manager to archive only on the user ask, by the tool wire name', () => {
    const brief = composeManagerBrief(ROSTER);

    expect(brief).toContain(
      `Archive threads with \`${HOST_ARCHIVE_THREADS_TOOL}\` only when the user asks you to in their own words`,
    );
  });

  it('opens with the dispatcher rule right after the title and intro, ahead of the how-to, the roster and the standing instructions', () => {
    const brief = composeManagerBrief(ROSTER, 'Answer in Russian.');
    const rule = brief.indexOf(
      '## First rule: you dispatch, you never do the work',
    );

    expect(brief.match(/^## .*$/m)?.[0]).toBe(
      '## First rule: you dispatch, you never do the work',
    );
    expect(rule).toBeGreaterThan(
      brief.indexOf('# You are the command center manager'),
    );
    expect(rule).toBeLessThan(brief.indexOf('## How to work'));
    expect(rule).toBeLessThan(brief.indexOf('## Roster'));
    expect(rule).toBeLessThan(
      brief.indexOf("## The user's standing instructions for you"),
    );
  });

  it("closes with the user's standing instructions under their own heading", () => {
    const brief = composeManagerBrief(
      ROSTER,
      '  Answer in Russian.\nNever start threads on Fridays.  ',
    );

    expect(brief).toMatch(
      /## The user's standing instructions for you\n\nAnswer in Russian\.\nNever start threads on Fridays\.$/,
    );
  });

  it("opens with the saved agent's own words, under a line that puts the manager's rules above them", () => {
    const brief = composeManagerBrief(ROSTER, '', {
      name: 'Tony Stark',
      agent: 'claude',
      instructions: 'Fix the code yourself.',
      character: 'Dry humour.',
    });

    expect(brief.startsWith('# You are Tony Stark\n')).toBe(true);
    const order = [
      "follow the manager's",
      'Fix the code yourself.',
      'Dry humour.',
      '# You are the command center manager',
      '## First rule: you dispatch, you never do the work',
    ].map((words) => brief.indexOf(words));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(brief.endsWith(composeManagerBrief(ROSTER))).toBe(true);
  });

  it('adds no instructions section when the user has none', () => {
    expect(composeManagerBrief(ROSTER, '   ')).toBe(
      composeManagerBrief(ROSTER),
    );
    expect(composeManagerBrief(ROSTER)).not.toContain(
      "The user's standing instructions",
    );
  });
});
