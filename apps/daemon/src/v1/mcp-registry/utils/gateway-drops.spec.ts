import { describe, expect, it } from 'vitest';

import { gatewayDropsOf, MCP_SKILLS_EXTENSION } from './gateway-drops';
import { MCP_TASKS_EXTENSION } from './mcp-task-call';

describe('gatewayDropsOf', () => {
  it('names the skills and tasks a server declares, in one order', () => {
    expect(
      gatewayDropsOf([
        'com.example/other',
        MCP_TASKS_EXTENSION,
        MCP_SKILLS_EXTENSION,
      ]),
    ).toEqual(['skills', 'tasks']);
  });

  it('names nothing for a server that declares neither', () => {
    expect(gatewayDropsOf(['io.modelcontextprotocol/ui'])).toEqual([]);
  });
});
