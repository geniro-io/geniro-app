import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { CodeAccountsController } from './code-accounts.controller';

const guardsOf = (route: keyof CodeAccountsController): unknown[] =>
  (Reflect.getMetadata(
    GUARDS_METADATA,
    CodeAccountsController.prototype[route],
  ) as unknown[] | undefined) ?? [];

describe('CodeAccountsController from a paired device', () => {
  it.each(['signOut', 'signInWithToken'] as const)('refuses %s', (route) => {
    expect(guardsOf(route)).toContain(DesktopOnlyGuard);
  });

  it.each(['list', 'start', 'status', 'cancel', 'install'] as const)(
    'allows %s',
    (route) => {
      expect(guardsOf(route)).toEqual([]);
    },
  );
});
