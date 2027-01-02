import { EventEmitter } from 'node:events';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BrowserTab } from './browser-service';
import { ElementPicker, type PickerEvents } from './element-picker';

const cut = vi.hoisted(() => vi.fn());

// A picture of the 500×400 view on a screen with two pixels to a point.
vi.mock('electron', () => ({
  nativeImage: {
    createFromBuffer: () => ({
      getSize: () => ({ width: 1000, height: 800 }),
      crop: (part: unknown) => {
        cut(part);
        return { toPNG: () => Buffer.from('png') };
      },
    }),
  },
}));

beforeEach(() => cut.mockClear());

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
          hint: '',
          url: 'https://frame.test/form?token=1',
        },
      },
    }),
    'Accessibility.getPartialAXTree': () => ({
      nodes: [{ role: { value: 'button' } }],
    }),
    'DOM.getNodeForLocation': ({ x }, session) => ({
      backendNodeId: session === undefined && Number(x) >= 100 ? 90 : 7,
    }),
    'DOM.describeNode': ({ backendNodeId }) => ({
      node: backendNodeId === 90 ? { frameId: 'f1' } : {},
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
        scale: 1,
        zoom: 1,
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
  const contents = Object.assign(new EventEmitter(), {
    debugger: page,
    isDestroyed: () => false,
    getURL: () => 'https://shop.test/cart?session=1',
  });
  const tab = {
    op: null,
    attachedTo: { getContentBounds: () => ({ x: 400, y: 300 }) },
    viewport: null as { scale: number } | null,
    pageWidth: null,
    view: {
      webContents: contents,
      getBounds: () => ({ x: 50, y: 30, width: 500, height: 400 }),
    },
  };
  const events = {
    onPicked: vi.fn<PickerEvents['onPicked']>(),
    onProblem: vi.fn<PickerEvents['onProblem']>(),
  };
  /** A mouse event at a point of the view, and whether the page was kept from it. */
  const mouse = (
    type: string,
    { x = 20, y = 25, button = 'left' } = {},
  ): boolean => {
    const preventDefault = vi.fn();
    contents.emit(
      'before-mouse-event',
      { preventDefault },
      // A frame of another site is told its own place, the screen's is the same for all.
      { type, button, x: 1, y: 1, globalX: 450 + x, globalY: 330 + y },
    );
    return preventDefault.mock.calls.length > 0;
  };
  const clicked = (at: { x?: number; y?: number } = {}): boolean =>
    [mouse('mouseDown', at), mouse('mouseUp', at)].every(Boolean);
  const modes = (session?: string) =>
    sendCommand.mock.calls
      .filter(
        ([method, , at]) =>
          method === 'Overlay.setInspectMode' && at === session,
      )
      .map(([, params]) => (params as { mode: string }).mode);
  return {
    tab: tab as unknown as BrowserTab,
    page,
    events,
    answers,
    sendCommand,
    clicked,
    mouse,
    modes,
  };
}

describe('ElementPicker', () => {
  it('sends what the user clicked and goes on picking', async () => {
    const { tab, events, clicked, sendCommand, modes } = rig();
    await new ElementPicker(tab, events).start();

    clicked();

    await vi.waitFor(() => expect(events.onPicked).toHaveBeenCalledOnce());
    expect(events.onPicked.mock.calls[0]?.[0]).toMatchObject({
      element: {
        name: 'Pay',
        tag: 'button',
        role: 'button',
        url: 'https://shop.test/cart',
        selector: '#pay',
        width: 50,
        height: 20,
      },
      data: 'cG5n',
    });
    expect(cut).toHaveBeenCalledWith({ x: 8, y: 28, width: 124, height: 64 });
    expect(sendCommand).toHaveBeenCalledWith(
      'Page.captureScreenshot',
      { format: 'png' },
      undefined,
    );
    expect(modes()).not.toContain('none');
  });

  it('sends nothing typed in a field inside the element, which Chromium says in its name', async () => {
    const { tab, events, answers, clicked } = rig();
    answers['Accessibility.getPartialAXTree'] = () => ({
      nodes: [
        { role: { value: 'button' }, name: { value: 'Pay my-passphrase' } },
      ],
    });
    await new ElementPicker(tab, events).start();

    clicked();

    await vi.waitFor(() => expect(events.onPicked).toHaveBeenCalledOnce());
    const sent = events.onPicked.mock.calls[0]?.[0].element;
    expect(sent).toMatchObject({ name: 'Pay', role: 'button' });
    expect(JSON.stringify(sent)).not.toContain('my-passphrase');
  });

  it('finds an element of a frame of another site where the frame stands on the page', async () => {
    const { tab, page, events, clicked, sendCommand } = rig();
    await new ElementPicker(tab, events).start();
    page.emit('message', {}, 'Target.attachedToTarget', {
      sessionId: 's1',
      targetInfo: { targetId: 'f1', type: 'iframe' },
    });

    clicked({ x: 120, y: 210 });

    await vi.waitFor(() => expect(events.onPicked).toHaveBeenCalledOnce());
    expect(events.onPicked.mock.calls[0]?.[0].element).toMatchObject({
      url: 'https://shop.test/cart',
      frame: 'https://frame.test/form',
    });
    expect(sendCommand).toHaveBeenCalledWith(
      'DOM.getNodeForLocation',
      { x: 20, y: 1010 },
      's1',
    );
    expect(cut).toHaveBeenCalledWith({
      x: 208,
      y: 428,
      width: 124,
      height: 64,
    });
  });

  it('keeps every press from the page, one no move came before included, and every button', async () => {
    const { tab, events, clicked, mouse } = rig();
    const starting = new ElementPicker(tab, events).start();

    expect(clicked()).toBe(true);
    await starting;
    expect(mouse('mouseDown', { button: 'right' })).toBe(true);
    expect(mouse('contextMenu', { button: 'right' })).toBe(true);
    expect(mouse('mouseMove')).toBe(false);

    await vi.waitFor(() => expect(events.onPicked).toHaveBeenCalledOnce());
  });

  it('finds the element under the pointer on a page drawn smaller than it is', async () => {
    const { tab, events, clicked, sendCommand } = rig();
    Object.assign(tab, { viewport: { scale: 0.5 } });
    await new ElementPicker(tab, events).start();

    clicked({ x: 20, y: 25 });

    await vi.waitFor(() => expect(events.onPicked).toHaveBeenCalledOnce());
    expect(sendCommand).toHaveBeenCalledWith(
      'DOM.getNodeForLocation',
      { x: 40, y: 1050 },
      undefined,
    );
  });

  it('never lets a second click through to the page while the first is read', async () => {
    const { tab, events, answers, clicked } = rig();
    let shoot = (): void => undefined;
    answers['Page.captureScreenshot'] = () =>
      new Promise((resolve) => {
        shoot = () => resolve({ data: 'cG5n' });
      });
    await new ElementPicker(tab, events).start();

    clicked();
    await vi.waitFor(() => expect(shoot).not.toBeUndefined());
    expect(clicked()).toBe(true);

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
    await new ElementPicker(tab, events).start();

    clicked();

    await vi.waitFor(() => expect(events.onProblem).toHaveBeenCalledOnce());
    expect(events.onPicked).not.toHaveBeenCalled();
    expect(modes().at(-1)).toBe('searchForNode');
  });

  it('leaves the page its clicks when it is stopped before a busy page let it start', async () => {
    const { tab, events, answers, modes } = rig();
    let free = (): void => undefined;
    const busy = new Promise<void>((resolve) => {
      free = resolve;
    });
    for (const method of [
      'DOM.enable',
      'Overlay.enable',
      'Overlay.setInspectMode',
      'Overlay.disable',
      'Target.setAutoAttach',
    ]) {
      answers[method] = () => busy;
    }
    const picker = new ElementPicker(tab, events);

    const started = picker.start();
    const stopped = picker.stop();
    free();
    await Promise.all([started, stopped]);

    expect(modes().at(-1)).toBe('none');
  });

  it('goes on picking after an agent was stopped in the middle of its press', async () => {
    const { tab, events, clicked, modes } = rig();
    const picker = new ElementPicker(tab, events);
    await picker.start();
    const agent = new AbortController();
    const given = vi.fn();
    void picker.letAgent(agent.signal, () => {
      given();
      return new Promise(() => {});
    });
    await vi.waitFor(() => expect(given).toHaveBeenCalledOnce());
    expect(modes().at(-1)).toBe('none');

    agent.abort();
    expect(clicked()).toBe(true);

    await vi.waitFor(() => expect(events.onPicked).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(modes().at(-1)).toBe('searchForNode'));
  });

  it('stops on a page with a frame of another site, whose session then answers nothing more', async () => {
    const { tab, page, events, sendCommand, clicked } = rig();
    const answer = sendCommand.getMockImplementation()!;
    sendCommand.mockImplementation((method, params, session) =>
      session === undefined ? answer(method, params) : new Promise(() => {}),
    );
    const picker = new ElementPicker(tab, events);
    await picker.start();
    page.emit('message', {}, 'Target.attachedToTarget', {
      sessionId: 's1',
      targetInfo: { targetId: 'f1', type: 'iframe' },
    });
    clicked({ x: 120, y: 210 });

    await picker.stop();

    expect(clicked()).toBe(false);
  });

  it('goes on picking after a frame left the page while an element of it was read', async () => {
    const { tab, page, events, answers, clicked } = rig();
    await new ElementPicker(tab, events).start();
    page.emit('message', {}, 'Target.attachedToTarget', {
      sessionId: 's1',
      targetInfo: { targetId: 'f1', type: 'iframe' },
    });
    answers['Runtime.callFunctionOn'] = () => {
      page.emit('message', {}, 'Target.detachedFromTarget', {
        sessionId: 's1',
      });
      return new Promise(() => {});
    };
    clicked({ x: 120, y: 210 });
    await vi.waitFor(() => expect(events.onProblem).toHaveBeenCalledOnce());
    answers['Runtime.callFunctionOn'] = () => ({
      result: {
        value: {
          tag: 'p',
          selector: 'p',
          text: '',
          label: 'Later',
          hint: '',
          url: '',
        },
      },
    });

    await vi.waitFor(() => {
      clicked();
      expect(events.onPicked).toHaveBeenCalled();
    });
  });

  it('gives the page its clicks, and a phone its taps, back once it stops', async () => {
    const { tab, events, clicked, sendCommand, modes } = rig();
    tab.pageWidth = 390;
    const picker = new ElementPicker(tab, events);
    await picker.start();
    const taps = () =>
      sendCommand.mock.calls
        .filter(([method]) => method === 'Emulation.setEmitTouchEventsForMouse')
        .map(([, params]) => (params as { enabled: boolean }).enabled);
    expect(taps()).toEqual([false]);

    await picker.stop();
    expect(clicked()).toBe(false);

    expect(modes().at(-1)).toBe('none');
    expect(taps()).toEqual([false, true]);
    expect(events.onPicked).not.toHaveBeenCalled();
  });
});
