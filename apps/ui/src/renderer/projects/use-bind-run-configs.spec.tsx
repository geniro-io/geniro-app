// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { RunConfig } from '../../shared/contracts';
import { mountRoots } from '../__tests__/mount-into-document';
import type { DaemonApis } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { useBindRunConfigsByFolder } from './use-bind-run-configs';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

describe('useBindRunConfigsByFolder', () => {
  it('asks again after a reconnect for a folder the daemon could not answer for', async () => {
    const resolveProjectForFolder = vi
      .fn()
      .mockRejectedValueOnce(new Error('daemon is down'))
      .mockResolvedValue({ project: { id: 'p1' } });
    const apis = {
      projects: { resolveProjectForFolder },
    } as unknown as DaemonApis;
    const reconnect = new Set<() => void>();
    const client = {
      onReconnect: (listener: () => void) => {
        reconnect.add(listener);
        return () => reconnect.delete(listener);
      },
    } as unknown as Pick<DaemonClient, 'onReconnect'>;
    const runConfigs = [{ id: 'c1', cwd: '/repo' } as RunConfig];
    const writeRunConfigs = vi.fn(async () => undefined);
    const sources = { runConfigs, writeRunConfigs };
    const onError = vi.fn();

    function Probe(): null {
      useBindRunConfigsByFolder(apis, true, sources, onError, client);
      return null;
    }
    const { root } = openRoot();
    await act(async () => {
      root.render(<Probe />);
    });
    expect(writeRunConfigs).not.toHaveBeenCalled();

    await act(async () => {
      for (const listener of reconnect) {
        listener();
      }
    });

    expect(resolveProjectForFolder).toHaveBeenCalledTimes(2);
    expect(writeRunConfigs).toHaveBeenCalledTimes(1);
  });
});
