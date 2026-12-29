import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments';
import { SYSTEM_LOCALE_ENV } from '../../agents/utils/child-locale';
import { MachineClock } from './machine-clock.service';

const TOKYO = { timeZone: 'Asia/Tokyo', locale: 'de-DE' };
const before = {
  windowless: environment.windowless,
  userDataDir: environment.userDataDir,
};
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'machine-clock-'));
  Object.assign(environment, { windowless: true, userDataDir: dir });
  vi.stubEnv('TZ', undefined);
  vi.stubEnv(SYSTEM_LOCALE_ENV, undefined);
});
afterEach(() => {
  Object.assign(environment, before);
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const zoneNow = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

describe('MachineClock', () => {
  it('goes by the clock of its owner’s Mac, after a restart too', async () => {
    await new MachineClock().take(TOKYO);
    expect(zoneNow()).toBe('Asia/Tokyo');
    expect(process.env[SYSTEM_LOCALE_ENV]).toBe('de-DE');

    vi.stubEnv('TZ', undefined);
    new MachineClock().onModuleInit();
    expect(process.env.TZ).toBe('Asia/Tokyo');
  });

  it('keeps a zone the server was given by hand', async () => {
    vi.stubEnv('TZ', 'UTC');
    await new MachineClock().take(TOKYO);
    expect(process.env.TZ).toBe('UTC');
  });

  it('never changes the clock of a Mac', async () => {
    Object.assign(environment, { windowless: false });
    await expect(new MachineClock().take(TOKYO)).rejects.toThrow();
    expect(process.env.TZ).toBeUndefined();
  });
});
