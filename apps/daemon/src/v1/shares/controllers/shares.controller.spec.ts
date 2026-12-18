import { type ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ForbiddenException } from '@packages/common';
import { describe, expect, it } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import { SharesController } from './shares.controller';

type Handler = (...args: never[]) => unknown;

function routeHandlers(): string[] {
  const prototype = SharesController.prototype as unknown as Record<
    string,
    Handler
  >;
  return Object.getOwnPropertyNames(prototype).filter(
    (name) =>
      name !== 'constructor' &&
      Reflect.getMetadata(PATH_METADATA, prototype[name]!) !== undefined,
  );
}

function guardsOf(name: string): unknown[] {
  const prototype = SharesController.prototype as unknown as Record<
    string,
    Handler
  >;
  return [
    ...((Reflect.getMetadata(GUARDS_METADATA, SharesController) ??
      []) as unknown[]),
    ...((Reflect.getMetadata(GUARDS_METADATA, prototype[name]!) ??
      []) as unknown[]),
  ];
}

function passes(name: string, headers: Record<string, string>): boolean {
  const context = {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
  return guardsOf(name).every((guard) =>
    new (guard as new () => DesktopOnlyGuard)().canActivate(context),
  );
}

const PAIRED = { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE };

describe('SharesController — who may call which route', () => {
  it('lets a paired device list, share, read a link and revoke one page, and nothing else', () => {
    const open = routeHandlers().filter(
      (name) => !guardsOf(name).includes(DesktopOnlyGuard),
    );

    expect(open.sort()).toEqual(['link', 'list', 'revoke', 'share']);
  });

  it.each([
    'setConfig',
    'check',
    'startSignIn',
    'signInStatus',
    'cancelSignIn',
    'revokeAll',
  ])('refuses %s from a paired device with 403 DESKTOP_ONLY', (name) => {
    let refusal: unknown = null;
    try {
      passes(name, PAIRED);
    } catch (error) {
      refusal = error;
    }

    expect(refusal).toBeInstanceOf(ForbiddenException);
    expect(refusal).toMatchObject({
      statusCode: 403,
      errorCode: 'DESKTOP_ONLY',
    });
  });

  it.each(['list', 'share', 'link', 'revoke'])(
    'lets %s through from a paired device and from the Mac',
    (name) => {
      expect(passes(name, PAIRED)).toBe(true);
      expect(passes(name, {})).toBe(true);
    },
  );
});
