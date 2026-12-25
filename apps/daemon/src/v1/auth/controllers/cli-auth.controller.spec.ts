import { type ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ForbiddenException } from '@packages/common';
import { describe, expect, it } from 'vitest';

import type { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import { CliAuthController } from './cli-auth.controller';

function passes(
  route: keyof CliAuthController,
  headers: Record<string, string>,
): boolean {
  const context = {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
  const guards = [
    ...((Reflect.getMetadata(GUARDS_METADATA, CliAuthController) ??
      []) as unknown[]),
    ...((Reflect.getMetadata(
      GUARDS_METADATA,
      CliAuthController.prototype[route],
    ) ?? []) as unknown[]),
  ];
  return guards.every((guard) =>
    new (guard as new () => DesktopOnlyGuard)().canActivate(context),
  );
}

const PAIRED = { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE };

describe('CliAuthController — what a paired device may do with the accounts of the Mac', () => {
  it('refuses its sign-out with 403 DESKTOP_ONLY, and runs the one from the Mac', () => {
    let refusal: unknown = null;
    try {
      passes('logout', PAIRED);
    } catch (error) {
      refusal = error;
    }

    expect(refusal).toBeInstanceOf(ForbiddenException);
    expect(refusal).toMatchObject({
      statusCode: 403,
      errorCode: 'DESKTOP_ONLY',
    });
    expect(passes('logout', {})).toBe(true);
  });

  it.each([
    'startLogin',
    'startMcpLogin',
    'getLogin',
    'submitCode',
    'cancel',
    'checkSavedLogin',
  ] as const)('lets it sign in: %s', (route) => {
    expect(passes(route, PAIRED)).toBe(true);
  });
});
