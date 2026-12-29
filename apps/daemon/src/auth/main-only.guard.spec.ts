import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { MainOnlyGuard } from './main-only.guard';

const guard = new MainOnlyGuard('the-token-of-main');
const asked = (headers: Record<string, string>) => (): boolean =>
  guard.canActivate({
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext);

describe('MainOnlyGuard', () => {
  it('lets in main alone: neither a window with the launch token nor a paired device', () => {
    expect(asked({ 'x-geniro-main': 'the-token-of-main' })()).toBe(true);
    expect(asked({ authorization: 'Bearer the-launch-token' })).toThrow();
    expect(asked({ 'x-geniro-main': 'the-launch-token' })).toThrow();
    expect(
      asked({
        'x-geniro-main': 'the-token-of-main',
        'x-geniro-via': 'remote',
      }),
    ).toThrow();
  });
});
