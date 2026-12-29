import { GUARDS_METADATA } from '@nestjs/common/constants';
import { expect, it } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { SlackController } from './slack.controller';

it('is desktop only: a paired device may not read or change the Slack connection', () => {
  expect(Reflect.getMetadata(GUARDS_METADATA, SlackController)).toContain(
    DesktopOnlyGuard,
  );
});
