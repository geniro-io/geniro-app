import { type ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import { LibraryExchangeController } from './library-exchange.controller';

type Guard = new () => {
  canActivate: (context: ExecutionContext) => boolean;
};

function passes(
  route: 'options' | 'export' | 'preview' | 'import',
  headers: Record<string, string>,
): boolean {
  const guardsOn = (target: object): Guard[] =>
    (Reflect.getMetadata(GUARDS_METADATA, target) ?? []) as Guard[];
  const context = {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
  return [
    ...guardsOn(LibraryExchangeController),
    ...guardsOn(LibraryExchangeController.prototype[route]),
  ].every((guard) => new guard().canActivate(context));
}

describe('LibraryExchangeController', () => {
  it.each(['options', 'export', 'preview', 'import'] as const)(
    'refuses %s from a paired device and lets the Mac through',
    (route) => {
      expect(() =>
        passes(route, { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE }),
      ).toThrow(
        expect.objectContaining({ statusCode: 403, errorCode: 'DESKTOP_ONLY' }),
      );
      expect(passes(route, {})).toBe(true);
    },
  );
});
