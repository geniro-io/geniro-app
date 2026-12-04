import { describe, expect, it } from 'vitest';

import {
  HOST_ARCHIVE_THREADS_TOOL,
  HOST_RESTORE_THREADS_TOOL,
  HOST_START_THREAD_TOOL,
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

  it('says no thread is active for an empty roster, and lists no handle', () => {
    const brief = composeManagerBrief([]);

    expect(brief).toContain('No threads are active right now.');
    expect(brief).not.toMatch(/^- t\d/m);
  });

  it('tells the manager to speak only when a thread is done or asks, never about statuses', () => {
    const brief = composeManagerBrief(ROSTER);

    expect(brief).toContain(
      'Write to the user only when a thread is done, when it asks something, or when a reply answers what the user asked.',
    );
    expect(brief).toContain("Never comment on a thread's status");
    expect(brief).not.toContain('you are told when it has started');
  });

  it('names the tool that reaches the threads by its wire name', () => {
    expect(composeManagerBrief(ROSTER)).toContain(
      `\`${HOST_TELL_THREADS_TOOL}\``,
    );
  });

  it('tells the manager to archive only on the user ask, by the tool wire name', () => {
    const brief = composeManagerBrief(ROSTER);

    expect(brief).toContain(
      `Archive threads with \`${HOST_ARCHIVE_THREADS_TOOL}\` only when the user asks you to in their own words`,
    );
  });

  it('tells the manager to restore only on the user ask, by the tool wire name', () => {
    const brief = composeManagerBrief(ROSTER);

    expect(brief).toContain(
      `Restore archived threads with \`${HOST_RESTORE_THREADS_TOOL}\` the same way: only when the user asks you to in their own words`,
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

  it('states the dispatcher rule and names the thread tools by wire name inside that section', () => {
    const brief = composeManagerBrief(ROSTER);
    const rule = brief.slice(
      brief.indexOf('## First rule'),
      brief.indexOf('## How to work'),
    );

    expect(rule).toContain(
      'You are a dispatcher. You never do the work yourself: you always hand it to a thread.',
    );
    expect(rule).toContain(
      'A bare link to a pull request, a ticket or a Slack message is a request in itself: start a thread for it.',
    );
    expect(rule).toContain(
      'Unsure whether it is work or a lookup? It is work: delegate it.',
    );
    expect(rule).toContain(
      "Your CLI's own sub-agents, tasks and shell are not threads: never hand work to them or start it there.",
    );
    expect(rule).toContain(
      'even when the user asks you to just take a quick look yourself',
    );
    expect(rule).toContain(`\`${HOST_START_THREAD_TOOL}\``);
    expect(rule).toContain(`\`${HOST_TELL_THREADS_TOOL}\``);
  });

  it('no longer tells the manager it does no coding, that it starts threads only when asked, or that a new thread files a card', () => {
    const brief = composeManagerBrief(ROSTER);

    expect(brief).not.toContain('You do no coding yourself');
    expect(brief).not.toContain('start new threads when asked');
    expect(brief).not.toContain(
      'it files a task card with its own worktree and branch',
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

  it('adds no instructions section when the user has none', () => {
    expect(composeManagerBrief(ROSTER, '   ')).toBe(
      composeManagerBrief(ROSTER),
    );
    expect(composeManagerBrief(ROSTER)).not.toContain(
      "The user's standing instructions",
    );
  });
});
