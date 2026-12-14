import { describe, expect, it } from 'vitest';

import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import type { AgentMcpService } from '../../agents/services/agent-mcp.service';
import { NeededSignInsService } from './needed-sign-ins.service';

function server(
  name: string,
  status: string,
  signInUnavailableReason: string | null = null,
) {
  return { name, status, signInUnavailableReason };
}

describe('NeededSignInsService', () => {
  it('answers the asked accounts known signed out and the CLI servers their last listing says need a sign-in, one account however its folder is spelled', () => {
    const signIns = new AccountSignIns();
    signIns.lapsedOn('cursor-agent', '/cfg/groot');
    signIns.noteSavedLogin('cursor-agent', '/cfg/groot', 'refused', {
      at: Date.now(),
    });
    signIns.lapsedOn('codex', null);
    signIns.workedOn('claude', null);
    const listed = new Map<string, unknown[]>([
      [
        'claude:',
        [
          server('linear', 'needs_auth'),
          server('sentry', 'connected'),
          server('local', 'needs_auth', 'This server signs in by itself'),
        ],
      ],
    ]);
    const mcp = {
      knownStatus: (agent: string, configDir: string | null) => ({
        servers: listed.get(`${agent}:${configDir ?? ''}`) ?? null,
        checkedAt: null,
      }),
    } as unknown as AgentMcpService;

    const needed = new NeededSignInsService(signIns, mcp).read({
      accounts: [
        { agent: 'claude', configDir: null },
        { agent: 'cursor-agent', configDir: '/cfg/groot' },
        { agent: 'cursor-agent', configDir: '/cfg/groot/' },
        { agent: 'codex', configDir: null },
        { agent: 'grok', configDir: null },
      ],
    });

    expect(needed).toEqual({
      accounts: [
        {
          agent: 'cursor-agent',
          configDir: '/cfg/groot',
          loginUnreadable: true,
        },
        { agent: 'codex', configDir: null, loginUnreadable: false },
      ],
      working: [{ agent: 'claude', configDir: null }],
      mcpServers: [{ agent: 'claude', configDir: null, server: 'linear' }],
    });
  });
});
