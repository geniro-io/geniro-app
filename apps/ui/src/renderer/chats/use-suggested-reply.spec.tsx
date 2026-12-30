// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import type { DaemonApis } from '../daemon-api';
import {
  ASK_AFTER_MS,
  type SuggestedReplyController,
  useSuggestedReply,
} from './use-suggested-reply';

const openRoot = mountRoots();

const READY = {
  status: 'ready' as const,
  id: 'sr_1',
  text: 'Run the tests',
  reason: null,
  afterSeq: 7,
};
const NONE = {
  status: 'none' as const,
  id: null,
  text: null,
  reason: 'nothing' as const,
  afterSeq: 7,
};

const suggestReply = vi.fn();
const reportSuggestedReply =
  vi.fn<DaemonApis['suggestedReplies']['reportSuggestedReply']>();
const api = { suggestReply, reportSuggestedReply };
const heard = {
  lost: () => undefined as void,
  back: () => undefined as void,
  changed: () => undefined as void,
  closed: (_event: { id: string }) => undefined as void,
};
const client = {
  onDisconnect: (listener: () => void) => {
    heard.lost = listener;
    return () => undefined;
  },
  onReconnect: (listener: () => void) => {
    heard.back = listener;
    return () => undefined;
  },
  onSuggestedRepliesChanged: (listener: () => void) => {
    heard.changed = listener;
    return () => undefined;
  },
  onSuggestedReplyClosed: (listener: (event: { id: string }) => void) => {
    heard.closed = listener;
    return () => undefined;
  },
};
const insert = vi.fn();

interface Situation {
  runId: string | null;
  answered: boolean;
  watched: boolean;
  empty: boolean;
}
const LOOKING: Situation = {
  runId: 'r1',
  answered: true,
  watched: true,
  empty: true,
};

function surface(): {
  now: () => SuggestedReplyController;
  set: (situation: Partial<Situation>) => void;
} {
  const { root } = openRoot();
  let latest: SuggestedReplyController | null = null;
  let current = LOOKING;
  const Surface = (situation: Situation): null => {
    latest = useSuggestedReply({ api, client, insert, ...situation });
    return null;
  };
  const set = (situation: Partial<Situation>): void => {
    current = { ...current, ...situation };
    act(() => root.render(<Surface {...current} />));
  };
  return { now: () => latest!, set };
}

const wait = (ms = ASK_AFTER_MS): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const outcomes = (): string[] =>
  reportSuggestedReply.mock.calls.map(
    ([{ reportSuggestedReplyDto }]) => reportSuggestedReplyDto.outcome,
  );

beforeEach(() => {
  vi.useFakeTimers();
  suggestReply.mockReset().mockResolvedValue(READY);
  reportSuggestedReply.mockReset().mockResolvedValue({ counted: true });
  insert.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('useSuggestedReply', () => {
  it('asks once for an answered thread somebody looks at', async () => {
    const { now, set } = surface();
    set({});
    await wait();
    await wait(60_000);

    expect(suggestReply).toHaveBeenCalledTimes(1);
    expect(now().suggestion?.text).toBe('Run the tests');
  });

  it.each([
    ['the surface suggests nothing', { runId: null }],
    ['the agent has not answered', { answered: false }],
    ['nobody looks at the thread', { watched: false }],
    ['the field holds something', { empty: false }],
  ])('asks nothing while %s', async (_case, situation) => {
    const { now, set } = surface();
    set(situation);
    await wait(60_000);

    expect(suggestReply).not.toHaveBeenCalled();
    expect(now().suggestion).toBeNull();
  });

  it('asks nothing of a thread passed by on the way to another', async () => {
    const { set } = surface();
    set({});
    await wait(ASK_AFTER_MS - 1);
    set({ runId: 'r2' });
    await wait();

    expect(suggestReply.mock.calls).toEqual([
      [{ runId: 'r2' }, { signal: expect.any(AbortSignal) }],
    ]);
  });

  it('drops an answer that comes after the agent went back to work, or in another thread', async () => {
    let settle: (reply: typeof READY) => void = () => undefined;
    const late = (): void => {
      suggestReply.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            settle = resolve;
          }),
      );
    };
    const { now, set } = surface();
    for (const moved of [
      () => {
        set({ answered: false });
        set({ answered: true });
      },
      () => set({ runId: 'r2' }),
    ]) {
      late();
      set(LOOKING);
      await wait();
      suggestReply.mockResolvedValue(NONE);
      moved();
      await act(async () => settle(READY));
      expect(now().suggestion).toBeNull();
      set({ answered: false });
    }
  });

  it('hides while the field holds text and comes back once it is emptied, without another request', async () => {
    const { now, set } = surface();
    set({});
    await wait();
    set({ empty: false });
    expect(now().suggestion).toBeNull();
    set({ empty: true });
    expect(now().suggestion?.text).toBe('Run the tests');
    await wait();
    expect(suggestReply).toHaveBeenCalledTimes(1);
  });

  it('keeps the reply over a lost connection, asks nothing meanwhile and asks again after it', async () => {
    const { now, set } = surface();
    set({});
    await wait();
    act(() => heard.lost());
    set({ watched: false });
    set({ watched: true });
    await wait();
    expect(now().suggestion).not.toBeNull();
    expect(suggestReply).toHaveBeenCalledTimes(1);

    suggestReply.mockResolvedValue(NONE);
    act(() => heard.back());
    await wait();
    expect(suggestReply).toHaveBeenCalledTimes(2);
    expect(now().suggestion).toBeNull();
  });

  it('takes a reply away once suggestions are switched off elsewhere', async () => {
    const { now, set } = surface();
    set({});
    await wait();
    suggestReply.mockResolvedValue({ ...NONE, reason: 'off' });
    act(() => heard.changed());
    await wait();

    expect(now().suggestion).toBeNull();
  });

  it('stops offering a reply the moment the settings change, and drops the answer to an older request', async () => {
    let settle: (reply: typeof READY) => void = () => undefined;
    const { now, set } = surface();
    set({});
    await wait();
    suggestReply.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    set({ watched: false });
    set({ watched: true });
    await wait();
    suggestReply.mockResolvedValue({ ...NONE, reason: 'off' });
    act(() => heard.changed());
    expect(now().suggestion).toBeNull();

    await wait();
    expect(suggestReply).toHaveBeenCalledTimes(3);
    await act(async () => settle(READY));
    expect(now().suggestion).toBeNull();
  });

  it('takes a reply nobody looks at away once a lost connection is back, without a request', async () => {
    const { now, set } = surface();
    set({});
    await wait();
    set({ watched: false });
    act(() => heard.lost());
    expect(now().suggestion).not.toBeNull();

    act(() => heard.back());
    await wait();
    expect(now().suggestion).toBeNull();
    expect(suggestReply).toHaveBeenCalledTimes(1);
  });

  it('leaves the reply standing while a page that lost no connection reads it again', async () => {
    const { now, set } = surface();
    set({});
    await wait();
    act(() => heard.back());
    expect(now().suggestion?.text).toBe('Run the tests');
    await wait();

    expect(suggestReply).toHaveBeenCalledTimes(2);
    expect(now().suggestion?.text).toBe('Run the tests');
  });

  it('takes down a reply another device closed, though nobody looks at this one, and leaves any other', async () => {
    const { now, set } = surface();
    set({});
    await wait();
    set({ watched: false });
    act(() => heard.closed({ id: 'sr_of_another_thread' }));
    expect(now().suggestion?.text).toBe('Run the tests');

    act(() => heard.closed({ id: READY.id }));
    expect(now().suggestion).toBeNull();
    expect(suggestReply).toHaveBeenCalledTimes(1);
    expect(outcomes()).toEqual([]);
  });

  it('never draws a reply closed elsewhere while its own request was on the way', async () => {
    let settle: (reply: typeof READY) => void = () => undefined;
    suggestReply.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const { now, set } = surface();
    set({});
    await wait();
    act(() => heard.closed({ id: READY.id }));
    await act(async () => settle(READY));
    expect(now().suggestion).toBeNull();
  });

  it('never offers a dismissed reply again, though its report was lost', async () => {
    reportSuggestedReply.mockRejectedValue(new Error('offline'));
    const { now, set } = surface();
    set({});
    await wait();
    await act(async () => now().suggestion!.dismiss());
    act(() => heard.back());
    await wait();

    expect(suggestReply).toHaveBeenCalledTimes(2);
    expect(now().suggestion).toBeNull();
    expect(outcomes()).toEqual(['dismissed']);
  });

  it('counts a reply as shown once, and only while somebody looks', async () => {
    const { now, set } = surface();
    set({});
    await wait();
    set({ watched: false });
    expect(now().suggestion?.onShown).toBeNull();
    set({ watched: true });
    now().suggestion?.onShown?.();
    set({ watched: false });
    set({ watched: true });
    now().suggestion?.onShown?.();

    expect(outcomes()).toEqual(['shown']);
  });

  it.each([
    ['Run the tests', 'sent_as_is'],
    ['Run the tests twice', 'sent_edited'],
  ])('counts %j as %s once the message was taken', async (text, outcome) => {
    const { now, set } = surface();
    set({});
    await wait();
    now().suggestion?.onShown?.();
    act(() => now().suggestion!.take());
    set({ empty: false });
    const taken = now().sending(text);
    expect(insert).toHaveBeenCalledWith('Run the tests');
    expect(outcomes()).toEqual(['shown', 'used']);

    taken();
    expect(outcomes()).toEqual(['shown', 'used', outcome]);
  });

  it('counts a reply taken before anybody was told of it as shown, ahead of the use', async () => {
    let answer!: () => void;
    reportSuggestedReply.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => resolve({ counted: true });
      }),
    );
    const { now, set } = surface();
    set({});
    await wait();
    set({ watched: false });
    act(() => now().suggestion!.take());

    expect(outcomes()).toEqual(['shown']);
    await act(async () => answer());
    expect(outcomes()).toEqual(['shown', 'used']);
  });

  it('does not flash the old reply between a send and the agent starting on it', async () => {
    const { now, set } = surface();
    set({});
    await wait();
    set({ empty: false });
    act(() => {
      now().sending('my own words');
    });
    set({ empty: true });
    await wait();

    expect(now().suggestion).toBeNull();
    expect(suggestReply).toHaveBeenCalledTimes(1);
    expect(outcomes()).toEqual([]);
  });
});
