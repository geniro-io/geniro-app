import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import { environment } from '../../../environments';
import { atomicWrite } from '../../../utils/atomic-file';
import { SYSTEM_LOCALE_ENV } from '../../agents/utils/child-locale';
import { type OwnerClock, OwnerClockSchema } from '../machine-setup.types';

const FILE = 'owner-clock.json';

/**
 * A machine keeps the time zone and the language of its owner's Mac, for its
 * schedules and for every process it starts. A zone the server was given by
 * hand (`TZ`) stays.
 */
@Injectable()
export class MachineClock implements OnModuleInit {
  private readonly zoneByHand = process.env.TZ !== undefined;
  private readonly path = join(environment.userDataDir, FILE);

  onModuleInit(): void {
    if (!environment.windowless) {
      return;
    }
    const kept = this.kept();
    if (kept !== null) {
      this.apply(kept);
    }
  }

  async take(clock: OwnerClock): Promise<void> {
    if (!environment.windowless) {
      throw new ConflictException(
        'NOT_A_MACHINE',
        'Only a Geniro without a window takes the clock of another computer.',
      );
    }
    this.apply(clock);
    await atomicWrite(this.path, JSON.stringify(clock));
  }

  private apply({ timeZone, locale }: OwnerClock): void {
    if (!this.zoneByHand) {
      process.env.TZ = timeZone;
    }
    if (locale !== null) {
      process.env[SYSTEM_LOCALE_ENV] = locale;
    }
  }

  private kept(): OwnerClock | null {
    try {
      return OwnerClockSchema.parse(
        JSON.parse(readFileSync(this.path, 'utf8')),
      );
    } catch {
      return null;
    }
  }
}
