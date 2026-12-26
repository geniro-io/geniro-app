import { describe, expect, it } from 'vitest';

import { member } from '../__tests__/team-builders';
import type { TeamMember } from '../teams.types';
import { calleeSummary, joinedCalleesLine } from './callee-text';

function agent(patch: Partial<TeamMember> = {}): TeamMember {
  return member('reviewer', patch);
}

describe('calleeSummary — agent pool', () => {
  it('numbers a pooled callee’s members the way call_agent takes them', () => {
    expect(
      calleeSummary(
        agent({
          name: 'Reviewer',
          role: 'Reviews a diff.',
          model: 'opus',
          configDir: '/profiles/work',
          pool: [{ agent: 'codex', model: 'gpt-5.5' }],
        }),
        200,
      ),
    ).toBe(
      'Reviewer (agent id: reviewer) — Reviews a diff. [agent pool — 1: claude · opus · separate profile; 2: codex · gpt-5.5]',
    );
  });
});

describe('calleeSummary', () => {
  it('NEVER leaks the callee instructions or character — that is private text', () => {
    // The isolation guarantee: a caller learns what a callee is FOR (its
    // public role), never how it works. If private text ever reaches a caller,
    // this fails.
    const summary = calleeSummary(
      agent({
        name: 'Reviewer',
        role: 'Reviews a diff.',
        instructions: 'Run the geniro:review skill and write a handoff file.',
        character: 'Blunt and terse.',
      }),
      200,
    );
    expect(summary).toContain('Reviews a diff.');
    expect(summary).not.toContain('geniro:review');
    expect(summary).not.toContain('handoff');
    expect(summary).not.toContain('Blunt');
  });

  it('falls back to the bare label when a callee has no role', () => {
    // A role-less callee is still addressable — the caller just gets no
    // routing signal for it (which the builder warns about).
    expect(calleeSummary(agent({ name: 'Reviewer' }), 200)).toBe(
      'Reviewer (agent id: reviewer)',
    );
    expect(
      calleeSummary(
        agent({ name: 'Reviewer', instructions: 'Secret instructions.' }),
        200,
      ),
    ).not.toContain('Secret instructions.');
  });

  it('drops the redundant id when the name IS the id', () => {
    expect(calleeSummary(agent({ role: 'Reviews a diff.' }), 200)).toBe(
      'reviewer — Reviews a diff.',
    );
    expect(calleeSummary(agent(), 200)).toBe('reviewer');
  });

  it('flattens and caps a long multi-line role', () => {
    const summary = calleeSummary(
      agent({ name: 'Reviewer', role: 'Reviews\ncode\nand diffs.' }),
      10,
    );
    expect(summary).toBe('Reviewer (agent id: reviewer) — Reviews co…');
  });
});

describe('joinedCalleesLine', () => {
  it('says nothing while nobody joined', () => {
    expect(joinedCalleesLine([])).toBeNull();
  });

  it('names who joined by the handle call_agent takes, and never their instructions', () => {
    const line = joinedCalleesLine([
      agent({ name: 'Rosa', role: 'Writes copy.', instructions: 'Secret.' }),
    ]);

    expect(line).toContain('Rosa (agent id: reviewer) — Writes copy.');
    expect(line).not.toContain('Secret.');
  });
});
