// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { type RunDaemonRead, useRunDaemonRead } from './use-run-daemon-read';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Api = (runId: string) => Promise<string[]>;

const EMPTY: string[] = [];
const read = (api: Api, runId: string): Promise<string[]> => api(runId);

const openRoot = mountRoots();
let root: Root;
let seen: RunDaemonRead<string[]>;
let reconnected: () => void;
const client = {
  onReconnect: (listener: () => void) => {
    reconnected = listener;
    return () => undefined;
  },
};

function Probe({
  api,
  runId,
  trigger,
}: {
  api: Api;
  runId: string;
  trigger: number;
}): null {
  seen = useRunDaemonRead(api, runId, trigger, read, EMPTY, client);
  return null;
}

const show = (api: Api, runId: string, trigger = 0): Promise<void> =>
  act(async () => root.render(<Probe {...{ api, runId, trigger }} />));

describe('useRunDaemonRead', () => {
  beforeEach(() => {
    root = openRoot().root;
  });

  it('keeps the last list when it cannot be read again, says why, and reads it on Retry', async () => {
    const api = vi
      .fn<Api>()
      .mockResolvedValueOnce(['a', 'b'])
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValueOnce(['a', 'b', 'c']);
    await show(api, 'run-1');
    expect(seen.value).toEqual(['a', 'b']);

    await show(api, 'run-1', 1);
    expect(seen).toMatchObject({
      value: ['a', 'b'],
      loaded: true,
      error: 'fetch failed',
    });

    await act(async () => seen.retry());
    expect(seen).toMatchObject({ value: ['a', 'b', 'c'], error: null });
  });

  it('never keeps one thread’s list under another whose read failed', async () => {
    const api = vi
      .fn<Api>()
      .mockResolvedValueOnce(['a'])
      .mockRejectedValueOnce(new Error('fetch failed'));
    await show(api, 'run-1');
    await show(api, 'run-2');

    expect(seen).toMatchObject({
      runId: 'run-2',
      value: [],
      error: 'fetch failed',
    });
  });

  it('reads again after a reconnect', async () => {
    const api = vi
      .fn<Api>()
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValueOnce(['a']);
    await show(api, 'run-1');
    await act(async () => reconnected());

    expect(seen).toMatchObject({ value: ['a'], error: null });
  });
});
