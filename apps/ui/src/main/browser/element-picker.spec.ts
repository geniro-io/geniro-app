import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import type { BrowserTab } from './browser-service';
import { ElementPicker, type PickerEvents } from './element-picker';

type Answer = (params: Record<string, unknown>, session?: string) => unknown;

/** The debugger of a tab whose page, and a frame of another site in it, answer as Chromium does. */
function rig() {
  const answers: Record<string, Answer> = {
    'DOM.resolveNode': () => ({ object: { objectId: 'o1' } }),
    'Runtime.callFunctionOn': () => ({
      result: {
        value: {
          tag: 'button',
          selector: '#pay',
          text: 'Pay',
          label: '',
          url: 'https://frame.test/form?token=1',
        },
      },
    }),
    'Accessibility.getPartialAXTree': () => ({
      nodes: [{ role: { value: 'button' }, name: { value: 'Pay now' } }],
    }),
    'DOM.getFrameOwner': () => ({ backendNodeId: 90 }),
    'DOM.getBoxModel': ({ backendNodeId }) =>
      backendNodeId === 90
        ? { model: { content: [100, 200, 400, 200, 400, 500, 100, 500] } }
        : { model: { border: [10, 20, 60, 20, 60, 40, 10, 40] } },
    'Page.getLayoutMetrics': () => ({
      cssVisualViewport: {
        pageX: 0,
        pageY: 1000,
        clientWidth: 800,
        clientHeight: 600,
      },
    }),
    'Page.captureScreenshot': () => ({ data: 'cG5n' }),
  };
  const sendCommand = vi.fn(
    async (
      method: string,
      params: Record<string, unknown> = {},
      session?: string,
    ) => answers[method]?.(params, session) ?? {},
  );
  const page = Object.assign(new EventEmitter(), {
    isAttached: () => true,
    attach: vi.fn(),
    sendCommand,
  });
  const tab = {
    op: null,
    view: {
      webContents: {
        debugger: page,
        isDestroyed: () => false,
        getURL: () => 'https://shop.test/cart?session=1',
      },
    },
  } as unknown as BrowserTab;
  const events = {
    onPicked: vi.fn<PickerEvents['onPicked']>(),
    onProblem: vi.fn<PickerEvents['onProblem']>(),
  };
  const clicked = (session = ''): void => {
    page.emit(
      'message',
      {},
      'Overlay.inspectNodeRequested',
      { backendNodeId: 7 },
      session,
    );
  };
  const modes = (session?: string) =>
    sendCommand.mock.calls
      .filter(
        ([method, , at]) =>
          method === 'Overlay.setInspectMode' && at === session,
      )
      .map(([, params]) => (params as { mode: string }).mode);
  return { tab, page, events, answers, sendCommand, clicked, modes };
}

describe('ElementPicker', () => {
  it('sends what the user clicked and goes on picking', async () => {
    const { tab, events, clicked, sendCommand, modes } = rig();
    await new ElementPicker(tab, events, false).start();

    clicked();

    await vi.waitFor(() => expect(events.onPicked).toHaveBeenCalledOnce());
    expect(events.onPicked.mock.calls[0]?.[0]).toMatchObject({
      element: {
        name: 'Pay now',
        tag: 'button',
        role: 'button',
        url: 'https://shop.test/cart',
        selector: '#pay',
        width: 50,
        height: 20,
      },
      data: 'cG5n',
    });
    // The picture is of the part of a scrolled page that is on screen.
    expect(sendCommand).toHaveBeenCalledWith(
      'Page.captureScreenshot',
      expect.objectContaining({
        clip: { x: 4, y: 1014, width: 62, height: 32, scale: 1 },
      }),
      undefined,
    );
    expect(modes()).not.toContain('none');
  });

  it('finds an element of a frame of another site where the frame stands on the page', async () => {
    const { tab, page, events, clicked, sendCommand } = rig();
    await new ElementPicker(tab, events, false).start();
    page.emit('message', {}, 'Target.attachedToTarget', {
      sessionId: 's1',
      targetInfo: { targetId: 'f1', type: 'iframe' },
    });

    clicked('s1');

    await vi.waitFor(() => expect(events.onPicked).toHaveBeenCalledOnce());
    expect(events.onPicked.mock.calls[0]?.[0].element).toMatchObject({
      url: 'https://shop.test/cart',
      frame: 'https://frame.test/form',
    });
    expect(sendCommand).toHaveBeenCalledWith(
      'Page.captureScreenshot',
      expect.objectContaining({
        clip: { x: 104, y: 1214, width: 62, height: 32, scale: 1 },
      }),
      undefined,
    );
  });

  it('never lets a second click through to the page while the first is read', async () => {
    const { tab, events, answers, clicked, modes } = rig();
    let shoot = (): void => undefined;
    answers['Page.captureScreenshot'] = () =>
      new Promise((resolve) => {
        shoot = () => resolve({ data: 'cG5n' });
      });
    await new ElementPicker(tab, events, false).start();

    clicked();
    await vi.waitFor(() => expect(shoot).not.toBeUndefined());
    clicked();
    expect(modes()).not.toContain('none');

    await vi.waitFor(() => {
      shoot();
      expect(events.onPicked).toHaveBeenCalledOnce();
    });
  });

  it('says so when an element has gone, and goes on picking', async () => {
    const { tab, events, answers, clicked, modes } = rig();
    answers['DOM.resolveNode'] = () => {
      throw new Error('No node with given id found');
    };
    await new ElementPicker(tab, events, false).start();

    clicked();

    await vi.waitFor(() => expect(events.onProblem).toHaveBeenCalledOnce());
    expect(events.onPicked).not.toHaveBeenCalled();
    expect(modes().at(-1)).toBe('searchForNode');
  });

  it('gives the page its clicks, and a phone its taps, back once it stops', async () => {
    const { tab, events, clicked, sendCommand, modes } = rig();
    const picker = new ElementPicker(tab, events, true);
    await picker.start();
    const taps = () =>
      sendCommand.mock.calls
        .filter(([method]) => method === 'Emulation.setEmitTouchEventsForMouse')
        .map(([, params]) => (params as { enabled: boolean }).enabled);
    expect(taps()).toEqual([false]);

    await picker.stop();
    clicked();

    expect(modes().at(-1)).toBe('none');
    expect(taps()).toEqual([false, true]);
    expect(events.onPicked).not.toHaveBeenCalled();
  });
});
