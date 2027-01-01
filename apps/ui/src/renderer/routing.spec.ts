import { describe, expect, it } from 'vitest';

import { formatRoute, parseRoute, type Route } from './routing';
import { SETTINGS_SECTIONS } from './settings/settings-sections';

/** One example per arm, plus an id needing percent-encoding on both sides. */
const EXAMPLES: readonly { label: string; hash: string; route: Route }[] = [
  {
    label: 'an open chat',
    hash: '#/chats/run-123',
    route: { view: 'chats', runId: 'run-123' },
  },
  {
    label: 'the chat list with nothing open',
    hash: '#/chats',
    route: { view: 'chats', runId: null },
  },
  {
    label: 'an open agent',
    hash: '#/agents/rosa',
    route: { view: 'agents', agentId: 'rosa' },
  },
  {
    label: 'the agents page with nothing open',
    hash: '#/agents',
    route: { view: 'agents', agentId: null },
  },
  {
    label: 'an open team',
    hash: '#/teams/dev-team',
    route: { view: 'teams', slug: 'dev-team' },
  },
  {
    label: 'the triggers of a team',
    hash: '#/teams/dev-team/triggers',
    route: { view: 'teams', slug: 'dev-team', section: 'triggers' },
  },
  {
    label: 'the team library with nothing open',
    hash: '#/teams',
    route: { view: 'teams', slug: null },
  },
  {
    label: 'an open project page',
    hash: '#/projects/proj-9',
    route: { view: 'projects', projectId: 'proj-9' },
  },
  {
    label: 'a project page on its instructions',
    hash: '#/projects/proj-9/instructions',
    route: { view: 'projects', projectId: 'proj-9', section: 'instructions' },
  },
  {
    label: 'the projects page with nothing chosen',
    hash: '#/projects',
    route: { view: 'projects', projectId: null },
  },
  {
    label: 'an open task project',
    hash: '#/tasks/proj-9',
    route: { view: 'tasks', projectId: 'proj-9' },
  },
  {
    label: 'the task board with nothing open',
    hash: '#/tasks',
    route: { view: 'tasks', projectId: null },
  },
  {
    label: 'one task',
    hash: '#/tasks/proj-9/t-1',
    route: { view: 'tasks', projectId: 'proj-9', taskId: 't-1' },
  },
  {
    label: 'the initiatives page',
    hash: '#/initiatives',
    route: { view: 'initiatives' },
  },
  {
    label: 'one initiative',
    hash: '#/initiatives/proj-9/e-1',
    route: { view: 'initiatives', projectId: 'proj-9', taskId: 'e-1' },
  },
  {
    label: 'the scheduled list',
    hash: '#/scheduled',
    route: { view: 'scheduled', scheduleId: null },
  },
  {
    label: 'one schedule',
    hash: '#/scheduled/sched-1',
    route: { view: 'scheduled', scheduleId: 'sched-1' },
  },
  {
    label: 'settings',
    hash: '#/settings',
    route: { view: 'settings', section: null },
  },
  {
    label: 'one settings section',
    hash: '#/settings/knowledge',
    route: { view: 'settings', section: 'knowledge' },
  },
  {
    label: 'the GitHub accounts in Settings',
    hash: '#/settings/integrations/github',
    route: { view: 'settings', section: 'integrations', setting: 'github' },
  },
  {
    label: 'Linear in Settings',
    hash: '#/settings/integrations/linear',
    route: { view: 'settings', section: 'integrations', setting: 'linear' },
  },
  {
    label: 'Jira in Settings',
    hash: '#/settings/integrations/jira',
    route: { view: 'settings', section: 'integrations', setting: 'jira' },
  },
  {
    label: 'the knowledge list',
    hash: '#/knowledge',
    route: { view: 'knowledge', documentId: null },
  },
  {
    label: 'one knowledge document',
    hash: '#/knowledge/doc-1',
    route: { view: 'knowledge', documentId: 'doc-1' },
  },
  {
    label: 'every MCP server',
    hash: '#/mcp',
    route: { view: 'mcp', projectId: null },
  },
  {
    label: 'the MCP servers one project gets',
    hash: '#/mcp/p-1',
    route: { view: 'mcp', projectId: 'p-1' },
  },
  {
    label: 'one MCP server of a project',
    hash: '#/mcp/p-1/my%20server',
    route: { view: 'mcp', projectId: 'p-1', server: 'my server' },
  },
  {
    label: 'one MCP server of every project',
    hash: '#/mcp/global/linear',
    route: { view: 'mcp', projectId: null, server: 'linear' },
  },
  {
    label: 'the command center',
    hash: '#/command-center',
    route: { view: 'command-center' },
  },
  {
    label: 'a run id with characters that need encoding',
    hash: '#/chats/a%2Fb%20c%3F%23d',
    route: { view: 'chats', runId: 'a/b c?#d' },
  },
];

describe('parseRoute', () => {
  for (const { label, hash, route } of EXAMPLES) {
    it(`parses ${label}`, () => {
      expect(parseRoute(hash)).toEqual(route);
    });
  }

  it('opens the teams view from a link saved before the rename', () => {
    expect(parseRoute('#/workflows/dev-team')).toEqual({
      view: 'teams',
      slug: 'dev-team',
    });
    expect(parseRoute('#/workflows')).toEqual({ view: 'teams', slug: null });
  });

  it('opens every MCP server from a link to the settings section the page was', () => {
    expect(parseRoute('#/settings/mcp')).toEqual({
      view: 'mcp',
      projectId: null,
    });
  });

  it('opens Usage from a link to the statistics page it was, and Chats from the phone’s old More page', () => {
    expect(parseRoute('#/stats')).toEqual({
      view: 'settings',
      section: 'usage',
    });
    expect(parseRoute('#/more')).toEqual({
      view: 'chats',
      runId: null,
      list: true,
    });
  });

  it('opens Integrations from a link to the GitHub and GitLab section it was', () => {
    expect(parseRoute('#/settings/code-accounts')).toEqual({
      view: 'settings',
      section: 'integrations',
    });
  });

  it('opens Knowledge and search from a link to the Search section it was', () => {
    expect(parseRoute('#/settings/search')).toEqual({
      view: 'settings',
      section: 'knowledge',
    });
  });

  it('answers null for an empty hash', () => {
    expect(parseRoute('')).toBeNull();
    expect(parseRoute('#')).toBeNull();
  });

  it('opens the project from a link saved when its page had tabs', () => {
    for (const tab of ['team', 'settings']) {
      expect(parseRoute(`#/projects/proj-9/${tab}`)).toEqual({
        view: 'projects',
        projectId: 'proj-9',
      });
    }
  });

  it('answers null for a task address with a malformed id, and for a half-written initiative one', () => {
    expect(parseRoute('#/tasks/proj-9/%')).toBeNull();
    expect(parseRoute('#/initiatives/proj-9')).toBeNull();
  });

  it('answers null for a project section it does not know', () => {
    expect(parseRoute('#/projects/proj-9/nowhere')).toBeNull();
  });

  it('opens every settings section by its name, and no other name', () => {
    for (const section of SETTINGS_SECTIONS) {
      expect(parseRoute(`#/settings/${section}`)).toEqual({
        view: 'settings',
        section,
      });
    }
    expect(parseRoute('#/settings/nowhere')).toBeNull();
  });

  it('answers null for malformed percent-encoding in the id segment', () => {
    // A lone `%` is not a valid escape — `decodeURIComponent` throws on it,
    // and a hash this build cannot decode names no route at all.
    expect(parseRoute('#/chats/%')).toBeNull();
    expect(parseRoute('#/teams/100%')).toBeNull();
  });
});

describe('formatRoute', () => {
  for (const { label, hash, route } of EXAMPLES) {
    it(`formats ${label}`, () => {
      expect(formatRoute(route)).toBe(hash);
    });
  }
});

describe('round-trip', () => {
  for (const { label, route } of EXAMPLES) {
    it(`parseRoute(formatRoute(route)) recovers ${label}`, () => {
      expect(parseRoute(formatRoute(route))).toEqual(route);
    });
  }
});
