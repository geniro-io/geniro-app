import 'reflect-metadata';

import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import type { AccountConnectionSwitchService } from '../services/account-connection-switch.service';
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
      {} as AccountConnectionSwitchService,
    );

    await controller.check('global', 'linear');
    await controller.check('project-1', 'notion');

    expect(check).toHaveBeenNthCalledWith(1, null, 'linear', { press: true });
    expect(check).toHaveBeenNthCalledWith(2, 'project-1', 'notion', {
      press: true,
    });
  });

  it('lets a paired device read every place, and still refuses it an Add', () => {
    const guardsOf = (handler: object): unknown =>
      Reflect.getMetadata(GUARDS_METADATA, handler);

    expect(guardsOf(McpRegistryController.prototype.overview)).toBeUndefined();
    for (const handler of [
      McpRegistryController.prototype.add,
      McpRegistryController.prototype.connectTracker,
    ]) {
      expect(guardsOf(handler)).toEqual([DesktopOnlyGuard]);
    }
  });
});
