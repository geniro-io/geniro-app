import { describe, expect, it } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aSavedAgent } from '../__fixtures__/saved-agents';
import {
  inheritsProjectRunConfig,
  runConfigSource,
  targetLabel,
  targetOf,
  targetPatch,
} from './task-target';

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

/**
 * Which of the project's run settings reach a card.
 *
 * The daemon decides this for real (`resolveRunTarget`); the panel restates it
 * so it can show what a card would actually run with, and the two must agree —
 * a `PROJECT` tag beside a value that will never be sent is worse than no tag.
 */
describe('inheritsProjectRunConfig', () => {
  it('inherits everything when the card names no agent of its own', () => {
    expect(inheritsProjectRunConfig(null, 'claude')).toBe(true);
  });

  it('inherits NOTHING when the card names a different agent', () => {
    // The defect this exists to prevent, from the daemon's own doc: handing a
    // claude model to a cursor run. A card that overrides the agent overrides
    // everything that belongs to it.
    expect(inheritsProjectRunConfig('cursor-agent', 'claude')).toBe(false);
    expect(inheritsProjectRunConfig('team:review', 'claude')).toBe(false);
  });
});

describe('runConfigSource', () => {
  const blank = {
    agentKind: null,
    teamSlug: null,
    model: null,
    effort: null,
    approval: null,
    configDir: null,
    folder: null,
    modelParameters: {},
  };

  it('is the project when the card sets nothing of its own', () => {
    expect(runConfigSource(blank, 'claude')).toBe('project');
  });

  it('is the card when it names another agent or a team', () => {
    expect(
      runConfigSource({ ...blank, agentKind: 'cursor-agent' }, 'claude'),
    ).toBe('task');
    expect(runConfigSource({ ...blank, teamSlug: 'review' }, 'claude')).toBe(
      'task',
    );
  });
});
