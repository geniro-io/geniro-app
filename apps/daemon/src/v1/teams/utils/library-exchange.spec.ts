import { describe, expect, it } from 'vitest';

import { sharedAgent } from './library-exchange';

describe('sharedAgent', () => {
  it('leaves out the account folders of the connection switches, and keeps off on an app what any of its accounts has off', () => {
    const shared = sharedAgent({
      name: 'Ada',
      agent: 'claude',
      approval: 'ask',
      mcpByAccount: [
        { agent: 'claude', configDir: '/me/work', mcpDisabled: ['linear'] },
        {
          agent: 'claude',
          mcpDisabled: ['slack'],
          mcpAllowed: ['notes', 'slack'],
        },
        { agent: 'claude', configDir: '/me/x', mcpAllowed: ['notes', 'figma'] },
        {
          agent: 'codex',
          configDir: '/me/codex',
          mcpRegistryDisabled: ['project/p-1/notes'],
        },
      ],
    });
    expect(shared.mcpByAccount).toEqual([
      {
        agent: 'claude',
        mcpDisabled: ['linear', 'slack'],
        mcpAllowed: ['notes'],
      },
    ]);
    expect(JSON.stringify(shared)).not.toContain('/me');
  });
});
