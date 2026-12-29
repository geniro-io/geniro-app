import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IpcMainInvokeEvent } from 'electron';
import { describe, expect, it, vi } from 'vitest';

import { ALLOW_REMOTELY, IpcRegistry } from '../main/ipc-registry';
import { IPC, type UpdateState } from '../shared/contracts';
import { NO_CARDS_YET, NO_MERGE_YET, registerServerChannels } from './channels';

function serverRegistry() {
  const registry = new IpcRegistry();
  const run = vi.fn();
  for (const channel of [
    IPC.startTaskRun,
    IPC.startEpicRun,
    IPC.getTaskStartPlace,
    IPC.readPullRequestMerge,
    IPC.mergePullRequest,
  ]) {
    registry.register(channel, ALLOW_REMOTELY, run);
  }
  registerServerChannels(registry, () => ({}) as UpdateState);
  const press = (channel: string, ...args: unknown[]) =>
    registry.get(channel)?.handler({} as IpcMainInvokeEvent, ...args);
  return { press, run };
}

describe('registerServerChannels', () => {
  it('starts no card and merges nothing on a server, and says so', () => {
    const { press, run } = serverRegistry();

    for (const channel of [
      IPC.startTaskRun,
      IPC.startEpicRun,
      IPC.getTaskStartPlace,
    ]) {
      expect(press(channel, {})).toEqual({ ok: false, error: NO_CARDS_YET });
    }
    expect(press(IPC.readPullRequestMerge, {})).toEqual({
      unavailable: NO_MERGE_YET,
    });
    expect(press(IPC.mergePullRequest, {})).toMatchObject({
      status: 'refused',
      text: NO_MERGE_YET,
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('finds the folder a server’s page names', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'server-folder-')));

    await expect(serverRegistry().press(IPC.resolveFolder, dir)).resolves.toBe(
      dir,
    );
  });
});
