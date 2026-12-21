import { describe, expect, it, vi } from 'vitest';

import type { McpDiscoveryService } from '../services/mcp-discovery.service';
import type { McpOAuthService } from '../services/mcp-oauth.service';
import type { McpRegistryService } from '../services/mcp-registry.service';
import { McpRegistryController } from './mcp-registry.controller';

describe('McpRegistryController', () => {
  it('starts its own check for the Check route, which is the user’s press', async () => {
    const check = vi.fn().mockResolvedValue({ name: 'linear' });
    const controller = new McpRegistryController(
      { check } as unknown as McpRegistryService,
      {} as McpDiscoveryService,
      {} as McpOAuthService,
    );

    await controller.check('global', 'linear');
    await controller.check('project-1', 'notion');

    expect(check).toHaveBeenNthCalledWith(1, null, 'linear', { press: true });
    expect(check).toHaveBeenNthCalledWith(2, 'project-1', 'notion', {
      press: true,
    });
  });
});
