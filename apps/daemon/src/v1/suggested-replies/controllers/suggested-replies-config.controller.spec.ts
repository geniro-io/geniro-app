import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { SuggestedRepliesController } from './suggested-replies.controller';
import { SuggestedRepliesConfigController } from './suggested-replies-config.controller';
import { ThreadSuggestedReplyController } from './thread-suggested-reply.controller';

const guardsOf = (controller: object) =>
  (Reflect.getMetadata(GUARDS_METADATA, controller) as unknown[] | undefined) ??
  [];

describe('suggested replies routes', () => {
  it('lets a paired device read and use replies, but not change who writes them', () => {
    expect(guardsOf(SuggestedRepliesConfigController)).toContain(
      DesktopOnlyGuard,
    );
    expect(guardsOf(SuggestedRepliesController)).toEqual([]);
    expect(guardsOf(ThreadSuggestedReplyController)).toEqual([]);
  });
});
