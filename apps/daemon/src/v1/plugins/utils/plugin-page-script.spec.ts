// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ARTIFACT_FRAME_SOURCE,
  ARTIFACT_HOST_SOURCE,
} from '../../agents/utils/artifact-page';
import { pluginPageScript } from './plugin-page-script';

interface PageWindow {
  geniro: {
    onData(listener: (reading: Record<string, unknown>) => void): void;
    theme(): Record<string, unknown>;
  };
}

/** The end of the channel the script keeps, whose sends are read at once. */
class FakePort {
  sent: unknown[] = [];

  postMessage(message: unknown): void {
    this.sent.push(message);
  }
}

const given = {};
let kept: FakePort;
let posted: unknown[][];
let undo: (() => void)[];
/** Marks each event as the user's or the browser's own, or as a script's. */
let trusted: boolean;

function listen(type: string, listener: EventListener): void {
  window.addEventListener(type, listener, true);
  undo.push(() => window.removeEventListener(type, listener, true));
}

function markTrusted(event: Event): void {
  const impl = Object.getOwnPropertySymbols(event).find(
    (symbol) => symbol.description === 'impl',
  )!;
  (event as unknown as Record<symbol, { isTrusted: boolean }>)[
    impl
  ]!.isTrusted = trusted;
}

beforeEach(() => {
  undo = [];
  trusted = true;
  kept = new FakePort();
  posted = [];
  const real = globalThis.MessageChannel;
  globalThis.MessageChannel = class {
    port1 = kept;
    port2 = given;
  } as unknown as typeof MessageChannel;
  undo.push(() => {
    globalThis.MessageChannel = real;
  });
  listen('click', markTrusted);
  listen('click', (event) => event.preventDefault());
  listen('message', markTrusted);
  vi.spyOn(window, 'postMessage').mockImplementation(((...args: unknown[]) => {
    posted.push(args);
  }) as typeof window.postMessage);
});

afterEach(() => {
  for (const step of undo.reverse()) {
    step();
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** Runs the script on a window of its own, since it defines `geniro` once for good. */
function load(acts = true): PageWindow {
  const page = { addEventListener: listen };
  (new Function('window', pluginPageScript(acts)) as (page: object) => void)(
    page,
  );
  return page as unknown as PageWindow;
}

function hand(
  message: Record<string, unknown>,
  source: Window | null = window.parent,
): void {
  window.dispatchEvent(
    new MessageEvent('message', {
      data: { source: ARTIFACT_HOST_SOURCE, type: 'data', ...message },
      source,
    }),
  );
}

function click(markup: string, button = 0): void {
  document.body.innerHTML = markup;
  document
    .getElementById('go')!
    .dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button }),
    );
}

const PRESS =
  '<input id="reason" value="$(touch x)"><input id="other" value="unnamed"><button data-press="rollback" data-item="3" data-input="reason"><b id="go">Roll back</b></button>';

describe('a press of the page', () => {
  it('goes over the private port with its row, the field it names alone and the data the page stands on', () => {
    load();
    hand({ data: { n: 1 }, at: 'at-1' });

    click(PRESS);

    expect(kept.sent).toEqual([
      {
        type: 'press',
        button: 'rollback',
        item: 3,
        inputs: { reason: '$(touch x)' },
        at: 'at-1',
      },
    ]);
    expect(posted).toEqual([
      [{ source: ARTIFACT_FRAME_SOURCE, type: 'links' }, '*', [given]],
    ]);
  });

  it('names no row that is not a whole number, and none when the button has none', () => {
    load();
    for (const item of [
      '',
      'data-item="-1"',
      'data-item="1.5"',
      'data-item="*"',
    ]) {
      click(`<button id="go" data-press="retry" ${item}>x</button>`);
    }

    expect(kept.sent).toHaveLength(4);
    for (const press of kept.sent) {
      expect(press).toMatchObject({ button: 'retry', item: null, inputs: {} });
    }
  });

  it('is sent for no click a script made, and for no other mouse button', () => {
    load();

    click(PRESS, 2);
    trusted = false;
    click(PRESS);

    expect(kept.sent).toEqual([]);
  });

  it('still goes out when the page replaced the built-ins it is read with', () => {
    load();
    vi.spyOn(Element.prototype, 'closest').mockReturnValue(null);
    vi.spyOn(FakePort.prototype, 'postMessage').mockImplementation(
      () => undefined,
    );

    click(PRESS);

    expect(kept.sent).toMatchObject([{ type: 'press', button: 'rollback' }]);
  });
});

it('sends the address of a link the user clicked, and none a script clicked', () => {
  load();
  const link = '<a href=" https://example.com/a "><b id="go">x</b></a>';

  click(link);
  trusted = false;
  click(link);

  expect(kept.sent).toEqual(['https://example.com/a']);
});

it('gives a preview no way to press or to open a link: no channel is opened at all', () => {
  const page = load(false);
  const seen: unknown[] = [];
  page.geniro.onData((reading) => seen.push(reading.data));
  hand({ data: 'sample', at: 'at-1' });

  click(PRESS);
  click('<a id="go" href="https://example.com/a">x</a>');

  expect(seen).toEqual(['sample']);
  expect(kept.sent).toEqual([]);
  expect(posted).toEqual([]);
});

describe('geniro.onData', () => {
  it('hands each reading to every listener, and the latest one to a listener that comes later', () => {
    const page = load();
    const first: unknown[] = [];
    const late: unknown[] = [];
    page.geniro.onData((reading) => first.push(reading));
    const reading = {
      data: { n: 1 },
      at: 'at-1',
      error: null,
      stale: false,
      presses: [],
    };

    hand(reading);
    page.geniro.onData((given) => late.push(given));

    expect(first).toEqual([reading]);
    expect(late).toEqual([reading]);
  });

  it('goes on to the next listener when one throws', () => {
    vi.spyOn(globalThis, 'setTimeout').mockReturnValue(
      0 as unknown as ReturnType<typeof setTimeout>,
    );
    const page = load();
    const seen: unknown[] = [];
    page.geniro.onData(() => {
      throw new Error('broken page');
    });
    page.geniro.onData((reading) => seen.push(reading.data));

    hand({ data: 1, at: 'at-1' });

    expect(seen).toEqual([1]);
  });

  it('takes data from the app alone, so a page cannot move what a press is counted against', () => {
    const page = load();
    const seen: unknown[] = [];
    page.geniro.onData((reading) => seen.push(reading.data));
    hand({ data: 'real', at: 'at-1' });

    hand({ data: 'other window', at: 'at-2' }, null);
    hand({ data: 'other source', at: 'at-2', source: 'someone' });
    trusted = false;
    hand({ data: 'made by a script', at: 'at-2' });
    trusted = true;
    click(PRESS);

    expect(seen).toEqual(['real']);
    expect(kept.sent).toMatchObject([{ at: 'at-1' }]);
  });
});
