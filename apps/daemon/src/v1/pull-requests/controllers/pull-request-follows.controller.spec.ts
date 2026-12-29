import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { PullRequestFollowsController } from './pull-request-follows.controller';

const guardsOf = (route: keyof PullRequestFollowsController): unknown[] =>
  (Reflect.getMetadata(
    GUARDS_METADATA,
    PullRequestFollowsController.prototype[route],
  ) as unknown[] | undefined) ?? [];

describe('PullRequestFollowsController', () => {
  it('takes what the hosts say, and the general switch, from the Mac alone; a paired phone may switch and send', () => {
    for (const route of ['due', 'report', 'merged', 'setConfig'] as const) {
      expect(guardsOf(route), route).toContain(DesktopOnlyGuard);
    }
    for (const route of ['list', 'setFix', 'send'] as const) {
      expect(guardsOf(route), route).not.toContain(DesktopOnlyGuard);
    }
  });
});
