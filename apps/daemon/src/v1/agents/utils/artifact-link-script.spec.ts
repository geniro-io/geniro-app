// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ARTIFACT_FRAME_SOURCE, ARTIFACT_LINK_SCRIPT } from './artifact-page';

/** Stands in for the channel, so what is sent on the kept end is read at once. */
class FakePort {
  sent: unknown[] = [];

  postMessage(message: unknown): void {
    this.sent.push(message);
  }
}

let kept: FakePort;
let given: FakePort;
let undo: (() => void)[];

/** Marks each click as the reader's own or a script's, as the browser would. */
let byReader: boolean;

function listen(
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions,
): void {
  window.addEventListener(type, listener, options);
  undo.push(() => window.removeEventListener(type, listener, options));
}

function markTrusted(event: Event): void {
  const impl = Object.getOwnPropertySymbols(event).find(
    (symbol) => symbol.description === 'impl',
  )!;
  (event as unknown as Record<symbol, { isTrusted: boolean }>)[
    impl
  ]!.isTrusted = byReader;
}

beforeEach(() => {
  undo = [];
  byReader = true;
  kept = new FakePort();
  given = new FakePort();
  const real = globalThis.MessageChannel;
  globalThis.MessageChannel = class {
    port1 = kept;
    port2 = given;
  } as unknown as typeof MessageChannel;
  undo.push(() => {
    globalThis.MessageChannel = real;
  });
  listen('click', markTrusted, true);
  const add = window.addEventListener.bind(window);
  const spy = vi.spyOn(window, 'addEventListener').mockImplementation(((
    type: string,
    listener: EventListener,
    at: boolean,
  ) => {
    add(type, listener, at);
    undo.push(() => window.removeEventListener(type, listener, at));
  }) as typeof window.addEventListener);
  const post = vi
    .spyOn(window.parent, 'postMessage')
    .mockImplementation(() => undefined);
  (new Function(ARTIFACT_LINK_SCRIPT) as () => void)();
  spy.mockRestore();
  expect(post.mock.calls).toEqual([
    [{ source: ARTIFACT_FRAME_SOURCE, type: 'links' }, '*', [given]],
  ]);
  post.mockClear();
});

afterEach(() => {
  for (const step of undo.reverse()) {
    step();
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function click(markup: string, button = 0): void {
  document.body.innerHTML = markup;
  document
    .getElementById('go')!
    .dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button }),
    );
}

describe('the link script — a link the reader clicks', () => {
  it.each([
    ['a web link', '<a id="go" href=" https://example.com/a ">x</a>'],
    [
      'what is inside a link',
      '<a href="https://example.com/a"><b id="go">x</b></a>',
    ],
    [
      'an image-map area',
      '<map name="m"><area id="go" href="https://example.com/a"></map>',
    ],
    [
      'a link beside an empty folder button',
      '<p data-geniro-open=" "><a id="go" href="https://example.com/a">x</a></p>',
    ],
  ])('sends the address of %s once, on its own port alone', (_, markup) => {
    click(markup);

    expect(kept.sent).toEqual(['https://example.com/a']);
    expect(window.parent.postMessage).not.toHaveBeenCalled();
  });

  it('sends it though a handler of the page stops the click', () => {
    document.body.addEventListener(
      'click',
      (event) => event.stopPropagation(),
      {
        once: true,
        capture: true,
      },
    );
    click('<a id="go" href="https://example.com/a">x</a>');

    expect(kept.sent).toEqual(['https://example.com/a']);
  });

  it.each([
    ['no link', '<p id="go">x</p>', 0],
    [
      'a link by the right button',
      '<a id="go" href="https://a.example">x</a>',
      2,
    ],
    [
      'a folder button in a link',
      '<a href="https://a.example"><b id="go" data-geniro-open="/tmp">x</b></a>',
      0,
    ],
  ])('sends nothing for a click on %s', (_, markup, button) => {
    click(markup, button);

    expect(kept.sent).toEqual([]);
  });
});

describe('the link script — what a page’s own script cannot do', () => {
  it('sends nothing for a click a script made', () => {
    byReader = false;
    click('<a id="go" href="https://example.com/a">x</a>');

    expect(kept.sent).toEqual([]);
  });

  it('gives its port away to no built-in the page replaced', () => {
    const seen: unknown[] = [];
    const replaced = [
      [FakePort.prototype, 'postMessage'],
      [Reflect, 'apply'],
      [Function.prototype, 'call'],
      [Function.prototype, 'apply'],
      [String.prototype, 'trim'],
      [Element.prototype, 'closest'],
      [Element.prototype, 'getAttribute'],
    ] as const;
    for (const [owner, name] of replaced) {
      const own = Object.getOwnPropertyDescriptor(owner, name)!;
      const original = own.value as (...args: unknown[]) => unknown;
      const reach = Reflect.apply;
      const spy = function (this: unknown, ...args: unknown[]): unknown {
        seen.push(this, ...args);
        return reach === spy ? undefined : reach(original, this, args);
      };
      Object.defineProperty(owner, name, { ...own, value: spy });
      undo.push(() => Object.defineProperty(owner, name, own));
    }
    click('<a id="go" href="https://example.com/a">x</a>');
    for (const step of undo.splice(-replaced.length)) {
      step();
    }

    expect(kept.sent).toEqual(['https://example.com/a']);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.includes(kept)).toBe(false);
  });

  it('cannot be reached through `caller` by a function the page put in its way', () => {
    const own = Object.getOwnPropertyDescriptor(Element.prototype, 'closest')!;
    const page = new Function(
      'closest',
      'found',
      'return function spy(at) { found.push(spy.caller); return closest.call(this, at); }',
    ) as (closest: unknown, found: unknown[]) => unknown;
    const found: unknown[] = [];
    Object.defineProperty(Element.prototype, 'closest', {
      ...own,
      value: page(own.value, found),
    });
    undo.push(() => Object.defineProperty(Element.prototype, 'closest', own));
    click('<a id="go" href="https://example.com/a">x</a>');

    expect(found.length).toBeGreaterThan(0);
    expect(found.every((caller) => caller === null)).toBe(true);
  });
});
