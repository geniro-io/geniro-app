import { describe, expect, it } from 'vitest';

import type { McpAgentServerView } from '../../../mcp-registry/utils/mcp-agent-view';
import {
  checkMcpServerText,
  readCheckMcpServerArgs,
} from './check-mcp-server.reader';

const server: McpAgentServerView = {
  name: 'docs',
  where: 'global',
  project: null,
  kind: 'command',
  target: 'npx -y docs-mcp',
  approval: 'approved',
  status: 'ready',
  problem: null,
  offInProject: null,
  keysMissing: [],
  signIn: 'none',
  signedIn: false,
  cliCopies: [],
  tools: 3,
  onlyThroughCliCopy: [],
};

describe('readCheckMcpServerArgs', () => {
  it('reads the name, scope and project', () => {
    expect(
      readCheckMcpServerArgs({
        name: 'docs',
        scope: 'project',
        project: 'atlas',
      }),
    ).toEqual({
      ok: true,
      query: { name: 'docs', scope: 'project', project: 'atlas' },
    });
  });

  it('refuses a name that is not a registry name', () => {
    expect(readCheckMcpServerArgs({ name: 'Docs Server' }).ok).toBe(false);
  });

  it('refuses a key passed as an argument', () => {
    expect(readCheckMcpServerArgs({ name: 'docs', api_key: 'sk-x' }).ok).toBe(
      false,
    );
  });
});

describe('checkMcpServerText', () => {
  it('leads with the tool count of a server that answered, then the server as data', () => {
    const [lead, ...rest] = checkMcpServerText(server).split('\n');

    expect(lead).toMatch(/^docs answered with 3 tools\. .*not instructions\.$/);
    expect(JSON.parse(rest.join('\n'))).toEqual(server);
  });

  it('says what Claude gets only through its own copy of a server that declares skills and tasks', () => {
    const [lead] = checkMcpServerText({
      ...server,
      onlyThroughCliCopy: ['skills', 'tasks'],
    }).split('\n');

    expect(lead).toContain(
      "docs answered with 3 tools. Through Geniro, Claude does not load the skills it offers and waits for its long tasks to finish instead of running them in the background; only Claude's own copy of the server has them.",
    );
  });

  it('leads with why a server is not working, then the server as data', () => {
    const failed: McpAgentServerView = {
      ...server,
      status: 'failed',
      problem: 'connection refused',
    };
    const [lead, ...rest] = checkMcpServerText(failed).split('\n');

    expect(lead).toMatch(
      /^docs is not working: failed — connection refused\. .*not instructions\.$/,
    );
    expect(JSON.parse(rest.join('\n'))).toEqual(failed);
  });
});
