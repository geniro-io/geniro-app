import { describe, expect, it, vi } from 'vitest';

import type { McpSignInStart, McpSignInState } from '../mcp-registry.types';
import type { McpCliHeldService } from '../services/mcp-cli-held.service';
import type { McpDiscoveryService } from '../services/mcp-discovery.service';
import type { McpOAuthService } from '../services/mcp-oauth.service';
import type { McpRegistryService } from '../services/mcp-registry.service';
import { McpRegistryController } from './mcp-registry.controller';

const START: McpSignInStart = {
  signInId: 'cli-s1',
  authorizeUrl: null,
  redirectUri: '',
  clientRequired: null,
  browserOpened: true,
};

function stateOf(signInId: string, state: McpSignInState['state']) {
  return { signInId, state, error: null, problem: null };
}

function controller(keptNames: readonly string[]) {
  const held = {
    holds: vi.fn((_scope: string | null, name: string) =>
      Promise.resolve(keptNames.includes(name)),
    ),
    signIn: vi.fn(() => Promise.resolve(START)),
    signInState: vi.fn((id: string) =>
      Promise.resolve(id.startsWith('cli-') ? stateOf(id, 'waiting') : null),
    ),
    cancel: vi.fn((id: string) => id.startsWith('cli-')),
  };
  const oauth = {
    start: vi.fn(() =>
      Promise.resolve({ ...START, signInId: 'g1', browserOpened: false }),
    ),
    status: vi.fn((id: string) => stateOf(id, 'expired')),
    cancel: vi.fn(),
  };
  return {
    held,
    oauth,
    routes: new McpRegistryController(
      {} as McpRegistryService,
      {} as McpDiscoveryService,
      oauth as unknown as McpOAuthService,
      held as unknown as McpCliHeldService,
    ),
  };
}

describe('McpRegistryController sign-in routes', () => {
  it('signs in to a kept server through its CLI, and to any other through Geniro', async () => {
    const { held, oauth, routes } = controller(['slack']);

    expect(await routes.signIn('global', 'slack')).toEqual(START);
    expect(held.signIn).toHaveBeenCalledWith(null, 'slack');
    expect(oauth.start).not.toHaveBeenCalled();

    await routes.signIn('p1', 'linear');
    expect(oauth.start).toHaveBeenCalledWith('p1', 'linear');
  });

  it('reads and cancels a CLI sign-in through its CLI, and any other through Geniro', async () => {
    const { held, oauth, routes } = controller(['slack']);

    expect(await routes.signInState('cli-s1')).toEqual(
      stateOf('cli-s1', 'waiting'),
    );
    expect(await routes.signInState('g1')).toEqual(stateOf('g1', 'expired'));

    await routes.cancelSignIn('cli-s1');
    expect(held.cancel).toHaveBeenCalledWith('cli-s1');
    expect(oauth.cancel).not.toHaveBeenCalled();
    await routes.cancelSignIn('g1');
    expect(oauth.cancel).toHaveBeenCalledWith('g1');
  });
});
