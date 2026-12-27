// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import { PLUGIN_AT } from '../__fixtures__/plugin-blocks';
import { mountRoots } from '../__tests__/mount-into-document';
import {
  PLUGIN_PAGE_MAX_HEIGHT,
  type PluginPageData,
  PluginPageFrame,
} from './plugin-page-frame';
import { PluginPageUrlContext } from './plugin-page-url';
import type { FramePress } from './use-frame-links';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PAGE = { id: 'page-1', key: 'k'.repeat(64) };
const PRESS: FramePress = {
  button: 'rollback',
  item: 2,
  inputs: { reason: 'broken' },
  at: PLUGIN_AT,
};
const reading = (over: Partial<PluginPageData> = {}): PluginPageData => ({
  data: { rows: [1, 2] },
  at: PLUGIN_AT,
  error: null,
  stale: false,
  presses: [],
  ...over,
});

let container: HTMLDivElement;
let root: Root;
let activation: { isActive: boolean };
let onPress: Mock<(press: FramePress) => void>;

const openRoot = mountRoots();

beforeEach(() => {
  ({ root, container } = openRoot());
  localStorage.clear();
  onPress = vi.fn<(press: FramePress) => void>();
  activation = { isActive: true };
  Object.defineProperty(navigator, 'userActivation', {
    configurable: true,
    get: () => activation,
  });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'userActivation');
  vi.restoreAllMocks();
});

const frame = (): HTMLIFrameElement => container.querySelector('iframe')!;

function draw(
  over: Partial<React.ComponentProps<typeof PluginPageFrame>> = {},
): void {
  act(() => {
    root.render(
      <PluginPageUrlContext.Provider value={() => 'about:blank'}>
        <PluginPageFrame
          page={PAGE}
          title="Deploys"
          reading={reading()}
          onPress={onPress}
          {...over}
        />
      </PluginPageUrlContext.Provider>,
    );
  });
}

/** What the page posts to the app's window, a port handed along included. */
function fromPage(data: object, port?: object): void {
  const event = new MessageEvent('message', {
    data: { source: 'geniro-artifact', ...data },
    source: frame().contentWindow,
  });
  if (port !== undefined) {
    Object.defineProperty(event, 'ports', { value: [port] });
  }
  act(() => {
    window.dispatchEvent(event);
  });
}

interface Port {
  onmessage: ((event: { data: unknown }) => void) | null;
  close: () => void;
}

function handOver(): Port {
  const port: Port = { onmessage: null, close: () => undefined };
  fromPage({ type: 'links' }, port);
  return port;
}

function send(port: Port, press: object): void {
  act(() => port.onmessage?.({ data: { type: 'press', ...press } }));
}

function focusFrame(): void {
  frame().tabIndex = -1;
  frame().focus();
}

describe('PluginPageFrame', () => {
  it('gives the page scripts and nothing else of the app or of the browser’s cookies', () => {
    draw();

    expect(frame().getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame().hasAttribute('credentialless')).toBe(true);
    expect(frame().getAttribute('referrerpolicy')).toBe('no-referrer');
  });

  it('tells the page its data once it is ready, again when it changes, and not when the same is read anew', () => {
    draw();
    const post = vi.spyOn(frame().contentWindow!, 'postMessage');
    const told = (): unknown[] =>
      post.mock.calls
        .map(([message]) => message as { type: string })
        .filter(({ type }) => type === 'data');

    fromPage({ type: 'ready' });
    expect(told()).toEqual([
      { source: 'geniro-host', type: 'data', ...reading() },
    ]);

    draw({ reading: reading() });
    expect(told()).toHaveLength(1);

    const later = reading({ at: '2026-11-25T10:05:00.000Z' });
    draw({ reading: later });
    expect(told()).toHaveLength(2);
    expect(told()[1]).toMatchObject({ at: later.at });
  });

  it('believes a press only from the first port, with the user’s own click in the page behind it', () => {
    draw();
    const own = handOver();
    const forged = handOver();

    send(own, PRESS);
    expect(onPress).not.toHaveBeenCalled();

    focusFrame();
    send(forged, PRESS);
    fromPage({ type: 'press', ...PRESS });
    activation.isActive = false;
    send(own, PRESS);
    expect(onPress).not.toHaveBeenCalled();

    activation.isActive = true;
    send(own, PRESS);
    expect(onPress).toHaveBeenCalledExactlyOnceWith(PRESS);
  });

  it.each([
    ['a row that is no row', { ...PRESS, item: -1 }],
    ['a row that is text', { ...PRESS, item: '2' }],
    ['inputs that are not text', { ...PRESS, inputs: { reason: 1 } }],
    ['no button', { ...PRESS, button: undefined }],
  ])('takes no press with %s', (_, sent) => {
    draw();
    const own = handOver();
    focusFrame();

    send(own, sent);

    expect(onPress).not.toHaveBeenCalled();
  });

  it('takes no press while the plugin is not running', () => {
    draw({ inert: true });
    const own = handOver();
    focusFrame();

    send(own, PRESS);

    expect(onPress).not.toHaveBeenCalled();
  });

  it('cuts a page taller than the panel shows, with the way to see it whole, and shrinks with a shorter one', () => {
    draw({ clippedAction: <button type="button">Open large</button> });

    fromPage({ type: 'height', height: PLUGIN_PAGE_MAX_HEIGHT + 800 });
    expect(frame().style.height).toBe(`${PLUGIN_PAGE_MAX_HEIGHT}px`);
    expect(container.textContent).toContain('Open large');

    fromPage({ type: 'height', height: 90 });
    expect(frame().style.height).toBe('90px');
    expect(container.textContent).not.toContain('Open large');
  });

  it('opens a thread with the page at the height it had last time', () => {
    draw({ keptAs: 'deploys' });
    fromPage({ type: 'height', height: 420 });
    act(() => root.unmount());
    ({ root, container } = openRoot());

    draw({ keptAs: 'deploys' });

    expect(frame().style.height).toBe('420px');
  });
});
