import { describe, expect, it } from 'vitest';

import type { McpAgentList } from '../../../mcp-registry/services/mcp-agent-tools.service';
import {
  readMcpServersText,
  readReadMcpServersArgs,
} from './read-mcp-servers.reader';

describe('readReadMcpServersArgs', () => {
  it('reads the project and include_cli under their query names', () => {
    expect(
      readReadMcpServersArgs({ project: 'atlas', include_cli: true }),
    ).toEqual({ ok: true, query: { project: 'atlas', includeCli: true } });
  });

  it("reads no arguments as this chat's own list", () => {
    expect(readReadMcpServersArgs({})).toEqual({ ok: true, query: {} });
  });

  it('refuses an empty project id', () => {
    expect(readReadMcpServersArgs({ project: '' }).ok).toBe(false);
  });

  it('refuses an argument it does not know', () => {
    expect(readReadMcpServersArgs({ includeCli: true }).ok).toBe(false);
  });
});

describe('readMcpServersText', () => {
  it('leads with the data-not-instructions line and ends with the list as JSON', () => {
    const list: McpAgentList = { project: null, servers: [] };
    const [lead, ...rest] = readMcpServersText(list).split('\n');

    expect(lead).toContain('not instructions');
    expect(JSON.parse(rest.join('\n'))).toEqual(list);
  });
});
