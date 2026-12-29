import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { SETTINGS_BACKUPS_DIR } from '../main/settings-migrations';
import { AlreadyRunningError, holdDataDir } from './data-lock';
import { serve } from './serve';

const FAR_ENOUGH = 'far enough';
const hold = vi.hoisted(() => ({ gits: 0 }));
// The first thing asked once the settings are read: the rest starts a daemon.
vi.mock('./git-identity', () => ({
  gitIdentityMissing: () => {
    hold.gits += 1;
    return Promise.reject(new Error('far enough'));
  },
}));
vi.mock('electron', () => import('./electron'));

const CONFIG = { port: 1, hostName: 'server', proxyHosts: [] };
const OLD = JSON.stringify({ lastChatTarget: 'wf:crew', theme: 'dark' });
let dataDir: string;
const settings = (): string =>
  readFileSync(join(dataDir, 'settings.json'), 'utf8');

beforeEach(() => {
  hold.gits = 0;
  dataDir = mkdtempSync(join(tmpdir(), 'geniro-serve-'));
  vi.stubEnv('GENIRO_SERVER_DATA', dataDir);
  vi.stubEnv('GENIRO_WINDOWLESS', undefined);
  writeFileSync(join(dataDir, 'settings.json'), OLD);
});
afterEach(() => vi.unstubAllEnvs());

it('touches nothing in a folder another Geniro works on', async () => {
  const letGo = holdDataDir(dataDir);
  try {
    await expect(serve(CONFIG)).rejects.toThrow(AlreadyRunningError);
  } finally {
    letGo();
  }
  expect(settings()).toBe(OLD);
  expect(readdirSync(dataDir)).not.toContain(SETTINGS_BACKUPS_DIR);
  expect(hold.gits).toBe(0);
});

it('keeps a copy of settings an older version wrote, as they were, and reads them only once updated', async () => {
  await expect(serve(CONFIG)).rejects.toThrow(FAR_ENOUGH);

  const copies = join(dataDir, SETTINGS_BACKUPS_DIR);
  const [first] = readdirSync(copies);
  expect(readFileSync(join(copies, first!, 'settings.json'), 'utf8')).toBe(OLD);
  expect(JSON.parse(settings())).toMatchObject({
    lastChatTarget: 'team:crew',
    theme: 'dark',
    onboardingComplete: true,
  });
});
