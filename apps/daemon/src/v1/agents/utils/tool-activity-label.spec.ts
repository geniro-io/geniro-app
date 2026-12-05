import { describe, expect, it } from 'vitest';

import {
  MAX_ACTIVITY_DESCRIPTION_LENGTH,
  toolActivityLabel,
} from './tool-activity-label';

const SERVER = 'geniro-1a2b3c4d';

describe('toolActivityLabel', () => {
  it("names geniro's script tool by the description its caller wrote", () => {
    expect(
      toolActivityLabel(
        `mcp__${SERVER}__execute`,
        { code: 'return 1', description: 'Count the open threads' },
        SERVER,
      ),
    ).toBe('Count the open threads');
  });

  it('reads the description out of a cursor-wrapped script call', () => {
    expect(
      toolActivityLabel(
        `mcp__${SERVER}__execute`,
        {
          providerIdentifier: SERVER,
          toolName: 'execute',
          args: { code: 'return 1', description: 'List the team' },
        },
        SERVER,
      ),
    ).toBe('List the team');
  });

  it('joins a multi-line description into one line', () => {
    expect(
      toolActivityLabel(
        `mcp__${SERVER}__execute`,
        { description: '  Sum the costs\n  of the\tweek  ' },
        SERVER,
      ),
    ).toBe('Sum the costs of the week');
  });

  it('cuts a long description to the limit, ellipsis included', () => {
    const label = toolActivityLabel(
      `mcp__${SERVER}__execute`,
      { description: 'word '.repeat(40) },
      SERVER,
    );

    expect(label.length).toBe(MAX_ACTIVITY_DESCRIPTION_LENGTH);
    expect(label.endsWith('…')).toBe(true);
    expect(label).not.toMatch(/\s…$/);
  });

  it('falls back to the tool name when the script gave no description', () => {
    expect(
      toolActivityLabel(
        `mcp__${SERVER}__execute`,
        { code: 'return 1' },
        SERVER,
      ),
    ).toBe('running execute');
    expect(
      toolActivityLabel(
        `mcp__${SERVER}__execute`,
        { description: '   ' },
        SERVER,
      ),
    ).toBe('running execute');
  });

  it("names another geniro tool by its short name, not its run's server", () => {
    expect(toolActivityLabel(`mcp__${SERVER}__show_chart`, {}, SERVER)).toBe(
      'running show_chart',
    );
  });

  it('keeps the full name of a tool served by some other MCP server', () => {
    expect(toolActivityLabel('mcp__github__search_issues', {}, SERVER)).toBe(
      'running mcp__github__search_issues',
    );
  });

  it('keeps the CLI name of every other tool', () => {
    expect(toolActivityLabel('Bash', { command: 'ls' }, SERVER)).toBe(
      'running Bash',
    );
  });

  it("does not treat a geniro-named tool as the run server's without a server", () => {
    expect(
      toolActivityLabel(
        `mcp__${SERVER}__execute`,
        { description: 'Count' },
        null,
      ),
    ).toBe(`running mcp__${SERVER}__execute`);
  });
});
