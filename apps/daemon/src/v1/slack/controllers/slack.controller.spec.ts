import { GUARDS_METADATA } from '@nestjs/common/constants';
import { expect, it } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { SlackController } from './slack.controller';
import { SlackCompanyController } from './slack-company.controller';

it.each([SlackController, SlackCompanyController])(
  '%o is desktop only: a paired device may not read or change the Slack connection',
  (controller) => {
    expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toContain(
      DesktopOnlyGuard,
    );
  },
);
