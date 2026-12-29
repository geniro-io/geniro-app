import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IpcMainInvokeEvent } from 'electron';
import { describe, expect, it } from 'vitest';

import { IpcRegistry } from '../main/ipc-registry';
import { IPC, type UpdateState } from '../shared/contracts';
import { registerServerChannels } from './channels';

describe('registerServerChannels', () => {
  it('finds the folder a server’s page names', async () => {
    const registry = new IpcRegistry();
    registerServerChannels(
      registry,
      () => ({}) as UpdateState,
      () => undefined,
    );
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'server-folder-')));

    await expect(
      registry.get(IPC.resolveFolder)?.handler({} as IpcMainInvokeEvent, dir),
    ).resolves.toBe(dir);
  });
});
