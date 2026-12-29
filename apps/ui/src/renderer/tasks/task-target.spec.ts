import { describe, expect, it } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aSavedAgent } from '../__fixtures__/saved-agents';
import { targetLabel, targetOf, targetPatch } from './task-target';

describe('targetOf', () => {
  it('reads an agent row as its CLI kind', () => {
    expect(targetOf({ agentKind: 'claude', teamSlug: null })).toBe('claude');
  });

  it('lets a team win, matching the daemon’s own resolution order', () => {
    // Both columns set is reachable — a project pinning an agent and later a
    // team — and `resolveRunTarget` answers the team. Disagreeing here
    // would draw a picker on `claude` over a board that runs the graph.
    expect(targetOf({ agentKind: 'claude', teamSlug: 'dev-team' })).toBe(
      'team:dev-team',
    );
  });

  it('answers null when the row names nothing', () => {
    expect(targetOf({ agentKind: null, teamSlug: null })).toBeNull();
    expect(targetOf({})).toBeNull();
  });
});

describe('targetPatch', () => {
  it('CLEARS the team when an agent is chosen', () => {
    // The whole reason both fields are always written: without the explicit
    // null a card moved from a team to an agent keeps its slug, and the
    // daemon — which reads a team first — goes on running the graph while
    // the picker shows the agent.
    expect(targetPatch('claude')).toEqual({
      agentKind: 'claude',
      teamSlug: null,
      agentId: null,
    });
  });

  it('CLEARS the agent when a team is chosen', () => {
    expect(targetPatch('team:dev-team')).toEqual({
      agentKind: null,
      teamSlug: 'dev-team',
      agentId: null,
    });
  });

  it('CLEARS both when a saved agent is chosen, and reads it back', () => {
    const patch = targetPatch('agent:ada');

    expect(patch).toEqual({ agentKind: null, teamSlug: null, agentId: 'ada' });
    expect(targetOf(patch)).toBe('agent:ada');
  });

  it('clears both for the reset, which is what hands a card back to its project', () => {
    expect(targetPatch(null)).toEqual({
      agentKind: null,
      teamSlug: null,
      agentId: null,
    });
  });

  it('round-trips a slug carrying a colon of its own', () => {
    // `team:` is a PREFIX, not a separator: the pattern is greedy past the first
    // colon, so a slug with one survives.
    expect(targetPatch('team:team:v2').teamSlug).toBe('team:v2');
  });
});

describe('targetLabel', () => {
  const library = [{ slug: 'dev-team', name: 'Dev team' }];

  it('names a team by its NAME, not the slug the wire carries', () => {
    expect(targetLabel('team:dev-team', library, [])).toBe('Dev team');
  });

  it('names a saved agent without its job, and one based on another whole', () => {
    const agents = [
      aSavedAgent('ada', { name: 'Ada · Planner' }),
      aSavedAgent('rosa-web', { name: 'Rosa · acme-web' }, { basedOn: 'rosa' }),
    ];

    expect(targetLabel('agent:ada', library, [], agents)).toBe('Ada');
    expect(targetLabel('agent:rosa-web', library, [], agents)).toBe(
      'Rosa · acme-web',
    );
  });

  it('names an agent by the short name the daemon published, never its wire id', () => {
    expect(targetLabel('cursor-agent', library, PUBLISHED_IDENTITIES)).toBe(
      'Cursor',
    );
  });
});
