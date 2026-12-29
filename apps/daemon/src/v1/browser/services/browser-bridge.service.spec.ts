import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ARTIFACT_PREVIEW_REQUEST_TIMEOUT_MS,
  BROWSER_REQUEST_TIMEOUT_MS,
  BROWSER_WAIT_REPLY_MARGIN_MS,
  type BrowserRequest,
} from '../browser.types';
import {
  BROWSER_CANCELLED_REASON,
  BROWSER_NO_WINDOW_REASON,
  BROWSER_STOPPED_REASON,
  BROWSER_TIMEOUT_REASON,
  BROWSER_WINDOW_DISCONNECTED_REASON,
  BrowserBridgeService,
} from './browser-bridge.service';

const draft: Omit<BrowserRequest, 'id'> = {
  runId: 'run-1',
  memberName: 'Dev',
  op: { kind: 'tabs' },
  allowedHosts: null,
};

function setup(): {
  bridge: BrowserBridgeService;
  emit: ReturnType<typeof vi.fn>;
  lastId: () => string;
} {
  const bridge = new BrowserBridgeService();
  const emit = vi.fn();
  bridge.attachEmitter(emit);
  return {
    bridge,
    emit,
    lastId: () => (emit.mock.calls.at(-1)?.[2] as BrowserRequest).id,
  };
}

describe('BrowserBridgeService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fails at once when no window is registered', async () => {
    const { bridge, emit } = setup();

    await expect(bridge.request(draft)).resolves.toEqual({
      status: 'failed',
      reason: BROWSER_NO_WINDOW_REASON,
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it('fails at once without sending once the only window has disconnected', async () => {
    const { bridge, emit } = setup();
    bridge.register('mac');
    bridge.unregister('mac');

    await expect(bridge.request(draft)).resolves.toEqual({
      status: 'failed',
      reason: BROWSER_NO_WINDOW_REASON,
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it('sends the request to the registered socket only', async () => {
    const { bridge, emit, lastId } = setup();
    bridge.register('old');
    bridge.register('mac');

    const outcome = bridge.request(draft);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'mac',
      'browser_request',
      expect.objectContaining({ ...draft, id: expect.any(String) }),
    );
    bridge.reply('mac', {
      id: lastId(),
      ok: true,
      text: 'done',
      png: 'AAAA',
      tab: 't1',
    });
    await expect(outcome).resolves.toEqual({
      status: 'done',
      text: 'done',
      png: 'AAAA',
      tab: 't1',
    });
  });

  it("hands a plugin picture back with the page's height, and takes no reply whose height is no size", async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    const outcome = bridge.request({
      ...draft,
      op: {
        kind: 'pluginPicture',
        src: '/v1/plugin-pages/some-id?key=k',
        width: 366,
        theme: 'dark',
        sample: null,
      },
    });
    const reply = { id: lastId(), ok: true, text: '', png: 'AAAA' };

    bridge.reply('mac', { ...reply, pictureHeight: -1 });
    bridge.reply('mac', { ...reply, pictureHeight: 480 });

    await expect(outcome).resolves.toEqual({
      status: 'done',
      text: '',
      png: 'AAAA',
      pictureHeight: 480,
    });
  });

  it('turns a failed reply into a failed outcome', async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    const outcome = bridge.request(draft);

    bridge.reply('mac', { id: lastId(), ok: false, error: 'no such tab' });

    await expect(outcome).resolves.toEqual({
      status: 'failed',
      reason: 'no such tab',
    });
  });

  it('carries the window’s timeout mark onto the failed outcome', async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    const outcome = bridge.request(draft);

    bridge.reply('mac', {
      id: lastId(),
      ok: false,
      error: 'The browser operation took longer than 18 s',
      failure: 'timeout',
    });

    await expect(outcome).resolves.toEqual({
      status: 'failed',
      reason: 'The browser operation took longer than 18 s',
      failure: 'timeout',
    });
  });

  it('times out a request at 20 s', async () => {
    const { bridge } = setup();
    bridge.register('mac');
    const outcome = bridge.request(draft);

    await vi.advanceTimersByTimeAsync(BROWSER_REQUEST_TIMEOUT_MS - 1);
    const settled = vi.fn();
    void outcome.then(settled);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await expect(outcome).resolves.toEqual({
      status: 'failed',
      reason: BROWSER_TIMEOUT_REASON,
      failure: 'timeout',
    });
  });

  it('waits past 20 s for an artifact preview, which may draw its page twice, and hands on what it waited for', async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    const outcome = bridge.request({
      ...draft,
      op: {
        kind: 'artifactPreview',
        pages: { light: ['a', 'b'], dark: ['c', 'd'] },
      },
    });
    const settled = vi.fn();
    void outcome.then(settled);

    await vi.advanceTimersByTimeAsync(2 * BROWSER_REQUEST_TIMEOUT_MS);
    expect(settled).not.toHaveBeenCalled();

    const shot = {
      theme: 'light' as const,
      png: 'bGlnaHQ=',
      height: 640,
      clipped: false,
      findings: [],
      more: 0,
      unscored: { count: 0, examples: [] },
      unsettled: {
        waitedFor: ["The page's height was still changing."],
        scanned: true,
      },
    };
    bridge.reply('mac', {
      id: lastId(),
      ok: true,
      text: '',
      shots: [shot],
    });

    await expect(outcome).resolves.toEqual({
      status: 'done',
      text: '',
      shots: [shot],
    });
  });

  describe('a preview the daemon stops waiting for', () => {
    const preview: Omit<BrowserRequest, 'id'> = {
      ...draft,
      op: {
        kind: 'artifactPreview',
        pages: { light: ['a', 'b'], dark: ['c', 'd'] },
      },
    };
    const cancelled = (emit: ReturnType<typeof vi.fn>): unknown[] =>
      emit.mock.calls.filter(([, event]) => event === 'browser_cancel');

    it('is given up by the window when its call is cancelled', async () => {
      const { bridge, emit, lastId } = setup();
      bridge.register('mac');
      const stop = new AbortController();
      const outcome = bridge.request(preview, stop.signal);
      const id = lastId();

      stop.abort();

      await expect(outcome).resolves.toEqual({
        status: 'failed',
        reason: BROWSER_CANCELLED_REASON,
      });
      expect(cancelled(emit)).toEqual([['mac', 'browser_cancel', { id }]]);
    });

    it('is given up by the window when it runs past its wait', async () => {
      const { bridge, emit, lastId } = setup();
      bridge.register('mac');
      const outcome = bridge.request(preview);
      const id = lastId();

      await vi.advanceTimersByTimeAsync(ARTIFACT_PREVIEW_REQUEST_TIMEOUT_MS);

      await expect(outcome).resolves.toMatchObject({ failure: 'timeout' });
      expect(cancelled(emit)).toEqual([['mac', 'browser_cancel', { id }]]);
    });

    it('ends on the user’s Stop of its run, and nothing else does', async () => {
      const { bridge, emit, lastId } = setup();
      bridge.register('mac');
      const elsewhere = bridge.request({ ...preview, runId: 'run-2' });
      const click = bridge.request({
        ...draft,
        op: { kind: 'click', tab: 't2', ref: 'e1' },
      });
      const clickId = lastId();
      const outcome = bridge.request(preview);
      const previewId = lastId();

      bridge.stopWaits('run-1');

      await expect(outcome).resolves.toEqual({
        status: 'failed',
        reason: BROWSER_STOPPED_REASON,
        stopped: true,
      });
      expect(cancelled(emit)).toEqual([
        ['mac', 'browser_cancel', { id: previewId }],
      ]);
      bridge.reply('mac', { id: clickId, ok: true, text: 'clicked' });
      await expect(click).resolves.toMatchObject({ status: 'done' });
      const settled = vi.fn();
      void elsewhere.then(settled);
      await Promise.resolve();
      expect(settled).not.toHaveBeenCalled();
    });

    it('is left alone once the window has answered it', async () => {
      const { bridge, emit, lastId } = setup();
      bridge.register('mac');
      const outcome = bridge.request(preview);

      bridge.reply('mac', { id: lastId(), ok: true, text: '', shots: [] });

      await expect(outcome).resolves.toMatchObject({ status: 'done' });
      expect(cancelled(emit)).toEqual([]);
    });
  });

  it('ignores a reply from another socket', async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    const outcome = bridge.request(draft);
    const id = lastId();
    const settled = vi.fn();
    void outcome.then(settled);

    bridge.reply('other', { id, ok: true, text: 'spoofed' });
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();

    bridge.reply('mac', { id, ok: true, text: 'real' });
    await expect(outcome).resolves.toEqual({ status: 'done', text: 'real' });
  });

  it('ignores a malformed reply and an unknown id', async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    const outcome = bridge.request(draft);
    const id = lastId();
    const settled = vi.fn();
    void outcome.then(settled);

    bridge.reply('mac', { id, ok: true });
    bridge.reply('mac', { id: 'nope', ok: true, text: 'x' });
    bridge.reply('mac', 'garbage');
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();

    bridge.reply('mac', { id, ok: true, text: 'ok' });
    await expect(outcome).resolves.toMatchObject({ status: 'done' });
  });

  it('fails the pending requests of a socket that disconnects', async () => {
    const { bridge } = setup();
    bridge.register('mac');
    const outcome = bridge.request(draft);

    bridge.unregister('mac');

    await expect(outcome).resolves.toEqual({
      status: 'failed',
      reason: BROWSER_WINDOW_DISCONNECTED_REASON,
    });
    expect(bridge.hasHost()).toBe(false);
  });

  it('fails only the requests sent to the host that disconnects', async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    const toMac = bridge.request(draft);
    const macId = lastId();
    bridge.register('harness');
    const toHarness = bridge.request(draft);

    bridge.unregister('harness');

    await expect(toHarness).resolves.toEqual({
      status: 'failed',
      reason: BROWSER_WINDOW_DISCONNECTED_REASON,
    });
    bridge.reply('mac', { id: macId, ok: true, text: 'still here' });
    await expect(toMac).resolves.toEqual({
      status: 'done',
      text: 'still here',
    });
  });

  it('settles a request from the window it went to after a newer window took over', async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    const outcome = bridge.request(draft);
    const id = lastId();
    bridge.register('harness');

    bridge.reply('mac', { id, ok: true, text: 'answered' });

    await expect(outcome).resolves.toEqual({
      status: 'done',
      text: 'answered',
    });
  });

  it('ignores a reply from another registered window', async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    bridge.register('harness');
    const outcome = bridge.request(draft);
    const id = lastId();
    const settled = vi.fn();
    void outcome.then(settled);

    bridge.reply('mac', { id, ok: true, text: 'spoofed' });
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();

    bridge.reply('harness', { id, ok: true, text: 'real' });
    await expect(outcome).resolves.toEqual({ status: 'done', text: 'real' });
  });

  it('gives the browser back to a window that registers again', () => {
    const { bridge, emit } = setup();
    bridge.register('mac');
    bridge.register('harness');
    bridge.register('mac');

    void bridge.request(draft);

    expect(emit.mock.calls.at(-1)?.[0]).toBe('mac');
    bridge.unregister('mac');
    void bridge.request(draft);
    expect(emit.mock.calls.at(-1)?.[0]).toBe('harness');
  });

  it('keeps the host and its requests when a replaced socket disconnects', async () => {
    const { bridge, lastId } = setup();
    bridge.register('old');
    bridge.register('mac');
    const outcome = bridge.request(draft);

    bridge.unregister('old');

    expect(bridge.hasHost()).toBe(true);
    bridge.reply('mac', { id: lastId(), ok: true, text: 'ok' });
    await expect(outcome).resolves.toMatchObject({ status: 'done' });
  });

  it('hands the browser back to a window still connected when the newer host disconnects', async () => {
    const { bridge, emit, lastId } = setup();
    bridge.register('mac');
    bridge.register('harness');

    bridge.unregister('harness');

    const outcome = bridge.request(draft);
    if (emit.mock.calls.length > 0) {
      bridge.reply('mac', { id: lastId(), ok: true, text: 'tabs' });
    }
    await expect(outcome).resolves.toEqual({ status: 'done', text: 'tabs' });
    expect(emit).toHaveBeenCalledWith(
      'mac',
      'browser_request',
      expect.objectContaining({ ...draft, id: expect.any(String) }),
    );
    expect(bridge.hasHost()).toBe(true);
  });

  it('rejects only the named run', async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    const first = bridge.request(draft);
    const second = bridge.request({ ...draft, runId: 'run-2' });
    const secondId = lastId();

    bridge.rejectRun('run-1', 'The chat was archived or deleted.');

    await expect(first).resolves.toEqual({
      status: 'failed',
      reason: 'The chat was archived or deleted.',
    });
    bridge.reply('mac', { id: secondId, ok: true, text: 'fine' });
    await expect(second).resolves.toEqual({ status: 'done', text: 'fine' });
  });

  it('cancels on abort', async () => {
    const { bridge, lastId } = setup();
    bridge.register('mac');
    const controller = new AbortController();
    const outcome = bridge.request(draft, controller.signal);
    const id = lastId();

    controller.abort();

    await expect(outcome).resolves.toEqual({
      status: 'failed',
      reason: BROWSER_CANCELLED_REASON,
    });
    bridge.reply('mac', { id, ok: true, text: 'late' });
  });

  it('fails without sending when the signal is already aborted', async () => {
    const { bridge, emit } = setup();
    bridge.register('mac');

    await expect(
      bridge.request(draft, AbortSignal.abort()),
    ).resolves.toMatchObject({ status: 'failed' });
    expect(emit).not.toHaveBeenCalled();
  });

  describe('a wait', () => {
    const waiting: Omit<BrowserRequest, 'id'> = {
      ...draft,
      op: { kind: 'waitFor', tab: 't1', text: 'x', timeoutMs: 60_000 },
    };
    const cancelled = (emit: ReturnType<typeof vi.fn>): unknown[] =>
      emit.mock.calls.filter(([, event]) => event === 'browser_cancel');

    it('is given its own limit, past the 20 s of any other operation', async () => {
      const { bridge, emit, lastId } = setup();
      bridge.register('mac');
      const outcome = bridge.request(waiting);
      const id = lastId();

      await vi.advanceTimersByTimeAsync(
        60_000 + BROWSER_WAIT_REPLY_MARGIN_MS - 1,
      );
      const settled = vi.fn();
      void outcome.then(settled);
      await Promise.resolve();
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      await expect(outcome).resolves.toEqual({
        status: 'failed',
        reason: 'The browser did not answer within 65 s.',
        failure: 'timeout',
      });
      expect(cancelled(emit)).toEqual([['mac', 'browser_cancel', { id }]]);
    });

    it('tells the window to end it when its call is cancelled', async () => {
      const { bridge, emit, lastId } = setup();
      bridge.register('mac');
      const stop = new AbortController();
      const outcome = bridge.request(waiting, stop.signal);
      const id = lastId();

      stop.abort();

      await expect(outcome).resolves.toEqual({
        status: 'failed',
        reason: BROWSER_CANCELLED_REASON,
      });
      expect(cancelled(emit)).toEqual([['mac', 'browser_cancel', { id }]]);
    });

    it('is ended by the user’s Stop of its run, and nothing else is', async () => {
      const { bridge, emit, lastId } = setup();
      bridge.register('mac');
      const elsewhere = bridge.request({ ...waiting, runId: 'run-2' });
      const click = bridge.request({
        ...draft,
        op: { kind: 'click', tab: 't2', ref: 'e1' },
      });
      const clickId = lastId();
      const outcome = bridge.request(waiting);
      const waitId = lastId();

      bridge.stopWaits('run-1');

      await expect(outcome).resolves.toEqual({
        status: 'failed',
        reason: BROWSER_STOPPED_REASON,
        stopped: true,
      });
      expect(cancelled(emit)).toEqual([
        ['mac', 'browser_cancel', { id: waitId }],
      ]);
      bridge.reply('mac', { id: clickId, ok: true, text: 'clicked' });
      await expect(click).resolves.toMatchObject({ status: 'done' });
      const settled = vi.fn();
      void elsewhere.then(settled);
      await Promise.resolve();
      expect(settled).not.toHaveBeenCalled();
    });

    it('is left alone once the window has answered it', async () => {
      const { bridge, emit, lastId } = setup();
      bridge.register('mac');
      const outcome = bridge.request(waiting);

      bridge.reply('mac', { id: lastId(), ok: true, text: 'Met after 1.0 s.' });

      await expect(outcome).resolves.toMatchObject({ status: 'done' });
      expect(cancelled(emit)).toEqual([]);
    });
  });
});
