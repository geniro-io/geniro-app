import { describe, expect, it } from 'vitest';

import {
  listedToolName,
  MCP_TOOL_NAME_LIMIT,
  originalToolName,
} from './gateway-tool-names';

const SERVER = 'geniro_linear';
/** The room a tool name has once the CLI's `mcp__<server>__` prefix is counted. */
const ROOM = MCP_TOOL_NAME_LIMIT - `mcp__${SERVER}__`.length;

describe('listedToolName', () => {
  it('lists a tool whose CLI name fits the limit exactly as the server names it', () => {
    const fits = 'a'.repeat(ROOM);

    expect(listedToolName(SERVER, fits)).toBe(fits);
    expect(listedToolName(SERVER, 'create_issue')).toBe('create_issue');
  });

  it('shortens a tool one character past the limit, keeping its start', () => {
    const listed = listedToolName(SERVER, 'b'.repeat(ROOM + 1));

    expect(listed).not.toHaveLength(ROOM + 1);
    expect(listed.startsWith('b'.repeat(10))).toBe(true);
    expect(listed).toMatch(/_[0-9a-f]{8}$/);
  });

  it('keeps every listed name within the limit with its prefix, whatever the length', () => {
    for (let length = 1; length <= 160; length += 1) {
      const listed = listedToolName(SERVER, 'x'.repeat(length));

      expect(`mcp__${SERVER}__${listed}`.length).toBeLessThanOrEqual(
        MCP_TOOL_NAME_LIMIT,
      );
    }
  });

  it('gives two long tools that share their start two different names', () => {
    const shared = 'create_issue_with_every_field_the_tracker_offers_';

    expect(listedToolName(SERVER, `${shared}today`)).not.toBe(
      listedToolName(SERVER, `${shared}tomorrow`),
    );
  });

  it('gives one tool the same listed name every time', () => {
    const tool = 'c'.repeat(ROOM + 7);

    expect(listedToolName(SERVER, tool)).toBe(listedToolName(SERVER, tool));
  });
});

describe('originalToolName', () => {
  it('maps a listed name back to the server tool it shortens', () => {
    const tool = 'd'.repeat(ROOM + 3);
    const listed = listedToolName(SERVER, tool);

    expect(originalToolName(SERVER, listed, ['create_issue', tool])).toBe(tool);
  });

  it('answers a name the server lists as it is with that same name', () => {
    expect(
      originalToolName(SERVER, 'create_issue', ['create_issue', 'list_issues']),
    ).toBe('create_issue');
  });

  it('answers null for a name none of the server’s tools lists', () => {
    expect(
      originalToolName(SERVER, 'delete_everything', ['create_issue']),
    ).toBeNull();
  });
});
