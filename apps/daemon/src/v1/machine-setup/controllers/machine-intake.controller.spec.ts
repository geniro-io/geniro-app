import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import { MainOnlyGuard } from '../../../auth/main-only.guard';
import { MachineIntakeController } from './machine-intake.controller';

function guardsOf(
  method: keyof Pick<MachineIntakeController, 'give' | 'forget'>,
): unknown[] {
  return (Reflect.getMetadata(
    GUARDS_METADATA,
    MachineIntakeController.prototype[method],
  ) ?? []) as unknown[];
}

describe('MachineIntakeController', () => {
  it('erasing the sign-ins is asked by the main process of this machine alone, never by a remote owner', () => {
    expect(guardsOf('forget')).toContain(MainOnlyGuard);
  });

  it('a Mac still gives its sign-ins', () => {
    expect(guardsOf('give')).not.toContain(MainOnlyGuard);
  });
});
