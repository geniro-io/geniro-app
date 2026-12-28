// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ARTIFACT_ESCAPE_SETTLE_MS,
  ARTIFACT_FRAME_FOLLOW_WAIT_MS,
  ARTIFACT_FRAME_SOURCE,
  ARTIFACT_HISTORY_MARK,
  ARTIFACT_HOST_SOURCE,
  ARTIFACT_INLINE_HEIGHT,
  ARTIFACT_OWN_TRAVERSAL_MS,
  ARTIFACT_PICTURE_SOURCE,
  ARTIFACT_THEMED_ATTRIBUTE,
  ARTIFACT_WHEEL_UP_GAP_MS,
  ARTIFACT_WRAPPER_SCRIPT,
  artifactWrapperScript,
  BODY_CONTENT_HEIGHT,
} from './artifact-page';
import {
  ARTIFACT_ANSWER_EVENT,
  ARTIFACT_ANSWERS_EVENT,
} from './artifact-runtime';

const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';

const HISTORY_STEPS = [
  'back',
  'forward',
  'go',
  'pushState',
  'replaceState',
] as const;

let posted: Record<string, unknown>[];
let cleanups: (() => void)[];

function listenWithCleanup(): void {
  const add = window.addEventListener.bind(window);
  const docAdd = document.addEventListener.bind(document);
  vi.spyOn(window, 'addEventListener').mockImplementation(
    (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      add(type, listener, options);
      cleanups.push(() => window.removeEventListener(type, listener, options));
    },
  );
  vi.spyOn(document, 'addEventListener').mockImplementation(
    (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      docAdd(type, listener, options);
      cleanups.push(() =>
        document.removeEventListener(type, listener, options),
      );
    },
  );
}

function catchPosts(): void {
  vi.spyOn(window.parent, 'postMessage').mockImplementation(
    (message: unknown) => {
      posted.push(message as Record<string, unknown>);
    },
  );
}

function runWrapper(body: string, script = ARTIFACT_WRAPPER_SCRIPT): void {
  document.body.innerHTML = body;
  listenWithCleanup();
  catchPosts();
  (new Function(script) as () => void)();
  vi.restoreAllMocks();
  catchPosts();
}

const ofType = (type: string): Record<string, unknown>[] =>
  posted.filter((message) => message.type === type);

function click(target: Element): MouseEvent {
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  target.dispatchEvent(event);
  return event;
}

function pressEscape(): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  document.body.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  posted = [];
  cleanups = [];
});

afterEach(() => {
  for (const cleanup of cleanups) {
    cleanup();
  }
  for (const step of HISTORY_STEPS) {
    Reflect.deleteProperty(history, step);
  }
  History.prototype.replaceState.call(history, null, '');
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the frame wrapper — a link to one of the page’s own pictures', () => {
  it('asks the host to show the picture, with its alt text, instead of opening a link', () => {
    runWrapper(
      `<a href="${PICTURE}"><img id="shot" src="${PICTURE}" alt="Before"></a>`,
    );
    const event = click(document.getElementById('shot')!);

    expect(event.defaultPrevented).toBe(true);
    expect(ofType('picture')).toEqual([
      {
        source: ARTIFACT_FRAME_SOURCE,
        type: 'picture',
        src: PICTURE,
        alt: 'Before',
      },
    ]);
  });

  it('sends an empty alt for a picture that has none', () => {
    runWrapper(`<a id="go" href="${PICTURE}">see the picture</a>`);
    click(document.getElementById('go')!);
    expect(ofType('picture')).toEqual([
      { source: ARTIFACT_FRAME_SOURCE, type: 'picture', src: PICTURE, alt: '' },
    ]);
  });

  it.each([
    ['a web link', 'https://example.com/a'],
    ['a data address that is no picture', 'data:text/html;base64,PHA+'],
    [
      'an svg, which the store never inlines',
      'data:image/svg+xml;base64,PHN2Zz4=',
    ],
    ['a local path the runtime did not repoint', '/tmp/shots/a.png'],
  ])('sends %s as no picture, and stops it navigating the frame', (_, href) => {
    runWrapper(`<a id="go" href="${href}"><img src="${PICTURE}"></a>`);
    expect(click(document.getElementById('go')!).defaultPrevented).toBe(true);
    expect(posted.map((message) => message.type)).not.toContain('picture');
  });

  it('matches exactly what the host accepts', () => {
    const picture = new RegExp(ARTIFACT_PICTURE_SOURCE);
    expect(picture.test(PICTURE)).toBe(true);
    expect(picture.test(`${PICTURE}"onerror=x`)).toBe(false);
  });
});

describe('the frame wrapper — an Escape pressed inside the frame', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('hands the host an Escape the page did not act on', async () => {
    runWrapper('<p>nothing listens</p>');
    pressEscape();
    await vi.advanceTimersByTimeAsync(ARTIFACT_ESCAPE_SETTLE_MS);
    expect(ofType('escape')).toEqual([
      { source: ARTIFACT_FRAME_SOURCE, type: 'escape' },
    ]);
  });

  it('keeps an Escape the page used to close its own lightbox', async () => {
    runWrapper('<div id="zoom" class="zoom on"></div>');
    const close = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        document.getElementById('zoom')!.classList.remove('on');
      }
    };
    document.addEventListener('keydown', close);
    cleanups.push(() => document.removeEventListener('keydown', close));

    pressEscape();
    await vi.advanceTimersByTimeAsync(ARTIFACT_ESCAPE_SETTLE_MS);
    expect(ofType('escape')).toEqual([]);
  });

  it('hands over an Escape whose page handler changed nothing, its lightbox already closed', async () => {
    runWrapper('<div id="zoom" class="zoom"></div>');
    const close = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        document.getElementById('zoom')!.classList.remove('on');
      }
    };
    document.addEventListener('keydown', close);
    cleanups.push(() => document.removeEventListener('keydown', close));

    pressEscape();
    await vi.advanceTimersByTimeAsync(ARTIFACT_ESCAPE_SETTLE_MS);
    expect(ofType('escape')).toEqual([
      { source: ARTIFACT_FRAME_SOURCE, type: 'escape' },
    ]);
  });

  it('keeps an Escape the page answered by removing an element', async () => {
    runWrapper('<div id="zoom"></div>');
    const close = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        document.getElementById('zoom')?.remove();
      }
    };
    document.addEventListener('keydown', close);
    cleanups.push(() => document.removeEventListener('keydown', close));

    pressEscape();
    await vi.advanceTimersByTimeAsync(ARTIFACT_ESCAPE_SETTLE_MS);
    expect(ofType('escape')).toEqual([]);
  });

  it('keeps an Escape the page cancelled', async () => {
    runWrapper('<p>a field that owns Escape</p>');
    const own = (event: KeyboardEvent): void => event.preventDefault();
    document.addEventListener('keydown', own);
    cleanups.push(() => document.removeEventListener('keydown', own));

    pressEscape();
    await vi.advanceTimersByTimeAsync(ARTIFACT_ESCAPE_SETTLE_MS);
    expect(ofType('escape')).toEqual([]);
  });

  it('waits for the page before handing it over', () => {
    runWrapper('<p>nothing listens</p>');
    pressEscape();
    expect(ofType('escape')).toEqual([]);
  });

  it('keeps an Escape the page answered in a microtask, as a framework redraws', async () => {
    runWrapper('<div id="zoom" class="zoom on"></div>');
    const close = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        queueMicrotask(() =>
          document.getElementById('zoom')!.classList.remove('on'),
        );
      }
    };
    document.addEventListener('keydown', close);
    cleanups.push(() => document.removeEventListener('keydown', close));

    pressEscape();
    await vi.advanceTimersByTimeAsync(ARTIFACT_ESCAPE_SETTLE_MS);
    expect(ofType('escape')).toEqual([]);
  });

  it('hands over an Escape pressed while a slide still settles from the arrow before it', async () => {
    runWrapper('<section id="slide" class="slide entering"></section>');
    setTimeout(
      () => document.getElementById('slide')!.classList.remove('entering'),
      20,
    );

    pressEscape();
    await vi.advanceTimersByTimeAsync(50);
    expect(ofType('escape')).toEqual([
      { source: ARTIFACT_FRAME_SOURCE, type: 'escape' },
    ]);
  });

  it('hands over no other key', async () => {
    runWrapper('<p>nothing listens</p>');
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await vi.advanceTimersByTimeAsync(ARTIFACT_ESCAPE_SETTLE_MS);
    expect(ofType('escape')).toEqual([]);
  });
});

describe('the frame wrapper — a button that opens a folder', () => {
  it('relays a click on an element naming a path, from inside it, as open-path', () => {
    runWrapper(
      '<button data-geniro-open=" /Users/me/reports "><span id="label">Open reports</span></button>',
    );
    const event = click(document.getElementById('label')!);

    expect(event.defaultPrevented).toBe(true);
    expect(ofType('open-path')).toEqual([
      {
        source: ARTIFACT_FRAME_SOURCE,
        type: 'open-path',
        path: '/Users/me/reports',
      },
    ]);
  });

  it('takes the folder button over a link around it', () => {
    runWrapper(
      '<a href="https://example.com"><span id="go" data-geniro-open="/tmp/out">out</span></a>',
    );
    click(document.getElementById('go')!);

    expect(ofType('open-path')).toHaveLength(1);
  });

  it('relays nothing for an empty path', () => {
    runWrapper(
      '<div data-geniro-open="  "><a id="go" href="https://example.com/a">site</a></div>',
    );
    click(document.getElementById('go')!);

    expect(ofType('open-path')).toEqual([]);
  });
});

describe('the frame wrapper — the page answers', () => {
  it('hands each answer the runtime saves to the host on its own, a forgotten one as null', () => {
    runWrapper('<p>a page</p>');
    window.dispatchEvent(
      new CustomEvent(ARTIFACT_ANSWER_EVENT, {
        detail: { name: 'call-1', value: 'agree', seq: 7 },
      }),
    );
    window.dispatchEvent(
      new CustomEvent(ARTIFACT_ANSWER_EVENT, {
        detail: { name: 'note', seq: 8 },
      }),
    );
    window.dispatchEvent(
      new CustomEvent(ARTIFACT_ANSWER_EVENT, { detail: { value: 'nameless' } }),
    );

    expect(ofType('answer')).toEqual([
      {
        source: ARTIFACT_FRAME_SOURCE,
        type: 'answer',
        name: 'call-1',
        value: 'agree',
        seq: 7,
      },
      {
        source: ARTIFACT_FRAME_SOURCE,
        type: 'answer',
        name: 'note',
        value: null,
        seq: 8,
      },
    ]);
  });

  it('hands the answers its parent kept to the runtime, and ignores them from anything else', () => {
    runWrapper('<p>a page</p>');
    const heard: unknown[] = [];
    const listener = (event: Event): void => {
      heard.push((event as CustomEvent).detail);
    };
    window.addEventListener(ARTIFACT_ANSWERS_EVENT, listener);
    cleanups.push(() =>
      window.removeEventListener(ARTIFACT_ANSWERS_EVENT, listener),
    );
    const message = {
      source: ARTIFACT_HOST_SOURCE,
      type: 'answers',
      values: { why: 'fine' },
      confirmed: { why: 2 },
    };

    window.dispatchEvent(new MessageEvent('message', { data: message }));
    window.dispatchEvent(
      new MessageEvent('message', { data: message, source: window.parent }),
    );

    expect(heard).toEqual([{ values: { why: 'fine' }, confirmed: { why: 2 } }]);
  });
});

describe('the frame wrapper — the reader scrolling over the page', () => {
  const gestures = (): unknown[] =>
    ofType('gesture').map((message) => message.gesture);

  it('relays a touch starting and ending, a cancelled one as an end', () => {
    runWrapper('<p>page</p>');
    document.body.dispatchEvent(new Event('touchstart', { bubbles: true }));
    document.body.dispatchEvent(new Event('touchend', { bubbles: true }));
    document.body.dispatchEvent(new Event('touchstart', { bubbles: true }));
    document.body.dispatchEvent(new Event('touchcancel', { bubbles: true }));
    expect(gestures()).toEqual([
      'touch-start',
      'touch-end',
      'touch-start',
      'touch-end',
    ]);
    expect(
      ofType('gesture').every(
        (message) => message.source === ARTIFACT_FRAME_SOURCE,
      ),
    ).toBe(true);
  });

  it('relays a wheel turned up, at most once per gap, and never one turned down', () => {
    vi.useFakeTimers();
    try {
      runWrapper('<p>page</p>');
      const wheel = (deltaY: number): void => {
        document.body.dispatchEvent(
          new WheelEvent('wheel', { deltaY, bubbles: true }),
        );
      };
      wheel(40);
      expect(gestures()).toEqual([]);
      wheel(-40);
      wheel(-40);
      expect(gestures()).toEqual(['wheel-up']);
      vi.advanceTimersByTime(ARTIFACT_WHEEL_UP_GAP_MS);
      wheel(-40);
      expect(gestures()).toEqual(['wheel-up', 'wheel-up']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the frame wrapper — the ground a page is drawn on', () => {
  const LIGHT = {
    '--geniro-bg': '#fcfcfc',
    '--geniro-fg': '#171717',
    '--geniro-primary': '#171717',
  };
  const DARK = {
    '--geniro-bg': '#181818',
    '--geniro-fg': '#ededed',
    '--geniro-primary': '#f2f2f2',
  };

  function theme(scheme: 'light' | 'dark'): void {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          source: ARTIFACT_HOST_SOURCE,
          type: 'theme',
          scheme,
          vars: scheme === 'dark' ? DARK : LIGHT,
          palettes: { light: LIGHT, dark: DARK },
        },
        source: window.parent,
      }),
    );
  }

  function page(css: string): void {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.replaceChildren(style);
    runWrapper('<p>Result</p>');
  }

  const root = (): CSSStyleDeclaration => document.documentElement.style;

  afterEach(() => {
    document.head.replaceChildren();
    document.documentElement.removeAttribute('style');
    document.documentElement.removeAttribute(ARTIFACT_THEMED_ATTRIBUTE);
  });

  it('marks the root only once it has applied the host’s theme', () => {
    document.documentElement.style.setProperty('--geniro-bg', '#ffffff');
    page('body { color: #ededed; }');
    const marked = (): boolean =>
      document.documentElement.hasAttribute(ARTIFACT_THEMED_ATTRIBUTE);
    expect(marked()).toBe(false);

    theme('dark');

    expect(marked()).toBe(true);
  });

  it('keeps a page whose text is the theme’s own on the app’s ground and theme', () => {
    page('body { color: #ededed; }');
    theme('dark');

    expect(root().backgroundColor).toBe('');
    expect(root().colorScheme).toBe('dark');
    expect(root().getPropertyValue('--geniro-fg')).toBe('#ededed');
  });

  it('gives a page with dark text and no ground a light ground and the light palette in the dark theme', () => {
    page('body { color: #222222; }');
    theme('dark');

    expect(root().backgroundColor).toBe('rgb(252, 252, 252)');
    expect(root().colorScheme).toBe('light');
    expect(root().getPropertyValue('--geniro-primary')).toBe('#171717');
  });

  it('gives a page with light text and no ground a dark ground and the dark palette in the light theme', () => {
    page('body { color: #f0f0f0; }');
    theme('light');

    expect(root().backgroundColor).toBe('rgb(24, 24, 24)');
    expect(root().colorScheme).toBe('dark');
    expect(root().getPropertyValue('--geniro-fg')).toBe('#ededed');
  });

  it('gives a page with its own white ground the light palette in the dark theme, and paints no ground over it', () => {
    page('body { background: #ffffff; }');
    theme('dark');

    expect(root().backgroundColor).toBe('');
    expect(root().colorScheme).toBe('light');
    expect(root().getPropertyValue('--geniro-fg')).toBe('#171717');
  });

  it('follows the app back when it switches to the theme the page asks for', () => {
    page('body { color: #222222; }');
    theme('dark');
    theme('light');

    expect(root().backgroundColor).toBe('');
    expect(root().colorScheme).toBe('light');
  });
});

describe('the frame wrapper — a step through the page’s own history', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  const popState = (): void => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  const markNow = (): Record<string, unknown> | undefined =>
    (history.state as Record<string, Record<string, unknown>> | null)?.[
      ARTIFACT_HISTORY_MARK
    ];
  const keyNow = (): unknown => markNow()?.key;
  const land = (state: unknown, hash?: string): void => {
    History.prototype.replaceState.call(history, state, '', hash);
    popState();
  };
  const hashStep = (hash: string): void => {
    History.prototype.pushState.call(history, null, '', hash);
    popState();
  };
  const traversed = (): number => ofType('traversed').length;
  const unload = (): void => {
    for (const cleanup of cleanups) {
      cleanup();
    }
    cleanups = [];
    for (const step of HISTORY_STEPS) {
      Reflect.deleteProperty(history, step);
    }
  };

  it('gives the entry it starts on a key of this load', () => {
    runWrapper('<p>slides</p>');
    const first = keyNow();
    unload();
    History.prototype.replaceState.call(history, null, '');
    runWrapper('<p>slides</p>');

    expect(typeof first).toBe('string');
    expect(keyNow()).not.toBe(first);
  });

  it('tells a step back onto an entry the page left, the platform’s Back', () => {
    runWrapper('<p>slides</p>');
    const start = history.state as unknown;
    hashStep('#slide-2');
    expect(traversed()).toBe(0);

    land(start, '#');
    expect(ofType('traversed')).toEqual([
      { source: ARTIFACT_FRAME_SOURCE, type: 'traversed' },
    ]);
  });

  it('keeps a hash step to the hash already shown, which keeps the entry and its key', () => {
    runWrapper('<p>slides</p>');
    hashStep('#toc');
    popState();
    popState();
    expect(traversed()).toBe(0);

    const start = history.state as unknown;
    hashStep('#slide-3');
    land(start, '#toc');
    expect(traversed()).toBe(1);
  });

  it('keeps slides the page turns by replacing its hash on a timer, with no press', async () => {
    runWrapper('<p>slides</p>');
    for (const hash of ['#slide-2', '#slide-3']) {
      await vi.advanceTimersByTimeAsync(700);
      History.prototype.replaceState.call(history, null, '', hash);
      popState();
    }
    await vi.advanceTimersByTimeAsync(700);
    popState();
    expect(traversed()).toBe(0);
  });

  it('tells a step back from an entry the page pushed itself, with or without a state', () => {
    runWrapper('<p>slides</p>');
    const start = history.state as unknown;
    history.pushState({ slide: 2 }, '', '#slide-2');
    land(start, '#');
    expect(traversed()).toBe(1);

    history.pushState(null, '', '#slide-3');
    land(start, '#');
    expect(traversed()).toBe(2);
  });

  it('keeps a hash step to the hash already shown on an entry the page gave a state', () => {
    runWrapper('<p>slides</p>');
    history.pushState({ slide: 2 }, '', '#slide-2');
    land(history.state, '#slide-2');
    expect(traversed()).toBe(0);
  });

  it('keeps the page’s own history.back to the page', () => {
    runWrapper('<p>slides</p>');
    const start = history.state as unknown;
    hashStep('#slide-2');
    history.back();
    land(start, '#');
    expect(traversed()).toBe(0);

    hashStep('#slide-3');
    land(start, '#');
    expect(traversed()).toBe(1);
  });

  it('forgets a page step that never landed, so a later Back is still told', async () => {
    runWrapper('<p>slides</p>');
    const start = history.state as unknown;
    hashStep('#slide-2');
    history.forward();
    await vi.advanceTimersByTimeAsync(ARTIFACT_OWN_TRAVERSAL_MS);
    land(start, '#');
    expect(traversed()).toBe(1);
  });

  it('keeps two history.back calls of the page in a row to the page', () => {
    runWrapper('<p>slides</p>');
    const start = history.state as unknown;
    hashStep('#slide-2');
    const second = history.state as unknown;
    hashStep('#slide-3');
    history.back();
    history.back();
    land(second, '#slide-2');
    land(start, '#');
    expect(traversed()).toBe(0);

    hashStep('#slide-4');
    land(start, '#');
    expect(traversed()).toBe(1);
  });

  it('keeps the page’s own fields beside the mark', () => {
    runWrapper('<p>slides</p>');
    history.pushState({ slide: 2 }, '', '#slide-2');
    expect((history.state as { slide: number }).slide).toBe(2);
    expect(typeof keyNow()).toBe('string');
  });

  it('tells a step back after the page wiped the state of the entry it stands on', () => {
    runWrapper('<p>slides</p>');
    history.replaceState(null, '');
    const start = history.state as unknown;
    expect(typeof keyNow()).toBe('string');
    hashStep('#slide-2');
    land(start, '#');
    expect(traversed()).toBe(1);
  });

  it('tells a step back from an entry the page pushed with a copy of the state it stood on', () => {
    runWrapper('<p>slides</p>');
    const start = history.state as unknown;
    history.pushState(history.state, '', '#copy');
    land(start, '#');
    expect(traversed()).toBe(1);
  });

  it('tells a step back between two entries the page pushed with the same state', () => {
    runWrapper('<p>slides</p>');
    history.pushState({ view: 'list' }, '', '#a');
    const first = history.state as unknown;
    history.pushState({ view: 'list' }, '', '#b');
    land(first, '#a');
    expect(traversed()).toBe(1);
  });
});

describe('the frame wrapper — the height it reports', () => {
  function layout(size: {
    content: number | null;
    viewport: number;
    quirks?: boolean;
    bodyMargin?: number;
  }): void {
    const content = (): number => size.content ?? size.viewport;
    const box = (): number =>
      size.quirks === true ? Math.max(content(), size.viewport) : content();
    const outer = (): number => content() + (size.bodyMargin ?? 0);
    const read = (
      element: Element,
      property: string,
      get: () => number,
    ): void => {
      Object.defineProperty(element, property, { configurable: true, get });
      cleanups.push(() => Reflect.deleteProperty(element, property));
    };
    const innerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      get: () => size.viewport,
    });
    cleanups.push(() =>
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        writable: true,
        value: innerHeight,
      }),
    );
    read(document.body, 'scrollHeight', box);
    read(document.body, 'offsetHeight', box);
    read(document.documentElement, 'clientHeight', () => size.viewport);
    read(document.documentElement, 'scrollHeight', () =>
      Math.max(outer(), size.viewport),
    );
    if (size.bodyMargin !== undefined) {
      Object.defineProperty(document.documentElement, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ height: outer() }),
      });
      cleanups.push(() =>
        Reflect.deleteProperty(
          document.documentElement,
          'getBoundingClientRect',
        ),
      );
    }
    if (size.quirks === true) {
      Object.defineProperty(document, 'compatMode', {
        configurable: true,
        get: () => 'BackCompat',
      });
      Object.defineProperty(document, 'createRange', {
        configurable: true,
        value: () => ({
          selectNode: () => undefined,
          getBoundingClientRect: () => ({
            height: content(),
            bottom: content(),
          }),
        }),
      });
      cleanups.push(() => {
        Reflect.deleteProperty(document, 'compatMode');
        Reflect.deleteProperty(document, 'createRange');
      });
    }
  }

  const resize = (): boolean => window.dispatchEvent(new Event('resize'));
  const heights = (): unknown[] =>
    ofType('height').map((message) => message.height);

  it('follows a page that shrinks to its content, not one frame border at a time', () => {
    const size = { content: 900 as number | null, viewport: 238 };
    layout(size);
    runWrapper('<p>page</p>');
    resize();
    size.viewport = 898;
    size.content = 100;
    resize();
    size.viewport = 98;
    resize();

    expect(heights()).toEqual([900, 100]);
  });

  it('follows a quirks page whose body is stretched to the frame', () => {
    const size = { content: 900, viewport: 238, quirks: true };
    layout(size);
    runWrapper('<p>page</p>');
    resize();
    size.viewport = 898;
    size.content = 100;
    resize();

    expect(heights()).toEqual([900, 100]);

    size.viewport = 98;
    resize();

    expect(heights()).toEqual([900, 100]);
  });

  it('never reports the frame’s own height back as a smaller page', () => {
    const size = { content: 900 as number | null, viewport: 238 };
    layout(size);
    runWrapper('<p>page</p>');
    resize();
    size.content = null;
    size.viewport = 900;
    resize();

    expect(heights()).toEqual([900]);
  });

  it('reports a page that shrinks to exactly the height the frame shows', () => {
    const size = { content: 900, viewport: 238 };
    layout(size);
    runWrapper('<p>page</p>');
    resize();
    size.viewport = 518;
    size.content = 518;
    resize();

    expect(heights()).toEqual([900, 518]);
  });

  it('counts the body’s own margin, so the page holds one height', () => {
    const size = { content: 100, viewport: 238, bodyMargin: 80 };
    layout(size);
    runWrapper('<p>page</p>');
    resize();
    for (let step = 0; step < 3; step += 1) {
      size.viewport = heights().at(-1) as number;
      resize();
    }

    expect(heights()).toEqual([180]);
  });

  it('gives a page with nothing in flow the frame’s height', () => {
    layout({ content: 0, viewport: 238 });
    runWrapper('<p>page</p>');
    resize();

    expect(heights()).toEqual([238]);
  });

  async function followTheFrame(
    size: { viewport: number },
    turns = 12,
  ): Promise<void> {
    resize();
    for (let turn = 0; turn < turns; turn += 1) {
      size.viewport = heights().at(-1) as number;
      resize();
      await vi.advanceTimersByTimeAsync(ARTIFACT_FRAME_FOLLOW_WAIT_MS);
    }
  }

  function growingWithItsFrame(extra: (viewport: number) => number): {
    viewport: number;
    quirks: boolean;
    readonly content: number;
  } {
    return {
      viewport: 238,
      quirks: true,
      get content(): number {
        return extra(this.viewport);
      },
    };
  }

  it('holds a quirks page that grows with its frame at the inline height', async () => {
    vi.useFakeTimers();
    const size = growingWithItsFrame((viewport) => viewport + 41);
    layout(size);
    runWrapper('<p>page</p>');

    await followTheFrame(size);

    expect(heights()).toEqual([279, 320, 361, 402, ARTIFACT_INLINE_HEIGHT]);
  });

  it('holds a long page whose margin follows the frame at its own length', async () => {
    vi.useFakeTimers();
    const size = growingWithItsFrame(
      (viewport) => Math.max(2000, viewport) + 48,
    );
    layout(size);
    runWrapper('<p>page</p>');

    await followTheFrame(size);

    expect(heights()).toEqual([2048, 2096, 2144, 2192, 2240, 2096]);
  });

  it('keeps following a page that goes on growing while the frame waits', async () => {
    vi.useFakeTimers();
    const size = { content: 279, viewport: 238 };
    layout(size);
    runWrapper('<p>page</p>');
    resize();
    for (const content of [320, 361, 402]) {
      size.viewport = heights().at(-1) as number;
      size.content = content;
      resize();
    }

    size.content = 430;
    await vi.advanceTimersByTimeAsync(ARTIFACT_FRAME_FOLLOW_WAIT_MS);
    await followTheFrame(size);

    expect(heights()).toEqual([279, 320, 361, 430]);
  });

  it('holds nothing when the frame step after the wait grows the page no more', async () => {
    vi.useFakeTimers();
    const size = { content: 279, viewport: 238 };
    layout(size);
    runWrapper('<p>page</p>');
    resize();
    for (const content of [320, 361, 402]) {
      size.viewport = heights().at(-1) as number;
      size.content = content;
      resize();
    }
    await vi.advanceTimersByTimeAsync(ARTIFACT_FRAME_FOLLOW_WAIT_MS);

    await followTheFrame(size);

    expect(heights()).toEqual([279, 320, 361, 402]);
  });

  it('follows content that arrives after the page was held, a bounded number of times', async () => {
    vi.useFakeTimers();
    let late = 0;
    const size = growingWithItsFrame((viewport) => viewport + 41 + late);
    layout(size);
    runWrapper('<p>page</p>');
    await followTheFrame(size);

    late = 300;
    resize();
    expect(heights().at(-1)).toBe(ARTIFACT_INLINE_HEIGHT + 41 + 300);
    await followTheFrame(size);
    late = 600;
    resize();
    await followTheFrame(size);
    const settled = heights().length;
    late = 900;
    resize();
    await followTheFrame(size);

    expect(heights()).toHaveLength(settled);
  });

  it('keeps following a page whose growth is smaller than its frame’s', async () => {
    vi.useFakeTimers();
    const size = growingWithItsFrame(
      (viewport) => Math.floor(viewport / 2) + 400,
    );
    layout(size);
    runWrapper('<p>page</p>');

    await followTheFrame(size);

    expect(heights().at(-1)).toBe(799);
    expect(heights()).not.toContain(ARTIFACT_INLINE_HEIGHT);
  });

  it('holds no plugin page, whose frame has its own cap', async () => {
    vi.useFakeTimers();
    const size = growingWithItsFrame((viewport) => viewport + 41);
    layout(size);
    runWrapper(
      '<p>page</p>',
      artifactWrapperScript({ measure: BODY_CONTENT_HEIGHT, pictures: false }),
    );

    await followTheFrame(size, 8);

    expect(heights().at(-1)).toBe(279 + 41 * 8);
  });
});
