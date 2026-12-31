import { GUARDS_METADATA } from '@nestjs/common/constants';
import { expect, it } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { TriggersController } from './triggers.controller';

it('is desktop only: a paired device may not read or change what a message starts', () => {
  expect(Reflect.getMetadata(GUARDS_METADATA, TriggersController)).toContain(
    DesktopOnlyGuard,
  );
});
