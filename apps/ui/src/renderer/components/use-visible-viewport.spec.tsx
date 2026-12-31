// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  keepTypedFieldInView,
  useVisiblePage,
  useVisibleViewport,
} from './use-visible-viewport';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** jsdom ships no `matchMedia`: answer the touch and the phone-width queries. */
function stubDevice({
  touch,
  phone,
}: {
  touch: boolean;
  phone: boolean;
}): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches:
        (query === '(pointer: coarse)' && touch) ||
        (query === '(max-width: 639px)' && phone),
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
}

/** jsdom has no `visualViewport`: a stand-in that counts its listeners. */
class FakeViewport extends EventTarget {
  offsetTop = 0;
  height = 844;
  scale = 1;
  listeners = 0;
  override addEventListener(
    ...args: Parameters<EventTarget['addEventListener']>
  ): void {
    this.listeners += 1;
    super.addEventListener(...args);
  }
  override removeEventListener(
    ...args: Parameters<EventTarget['removeEventListener']>
  ): void {
    this.listeners -= 1;
    super.removeEventListener(...args);
  }
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;
const openRoot = mountRoots();

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty('--visible-viewport-top');
  document.documentElement.style.removeProperty('--visible-viewport-height');
  document.documentElement.style.removeProperty('--keyboard-actions-room');
  document.documentElement.style.removeProperty('--keyboard-actions-pad');
  document.documentElement.style.removeProperty('--keyboard-actions-lift');
  document.documentElement.style.removeProperty('--keyboard-actions-ground');
  document.documentElement.removeAttribute('data-keyboard-actions-docked');
  document.documentElement.removeAttribute('data-theme');
});

function Probe(): null {
  useVisibleViewport();
  return null;
}

function mountWith(viewport: FakeViewport): HTMLTextAreaElement {
  vi.stubGlobal('visualViewport', viewport);
  ({ root, container } = openRoot());
  act(() => {
    root!.render(<Probe />);
  });

  const field = document.createElement('textarea');
  container.appendChild(field);
  return field;
}

const marked = (): boolean =>
  document.documentElement.hasAttribute('data-keyboard-actions-docked');

const rootValue = (name: string): string =>
  document.documentElement.style.getPropertyValue(name);

const published = (): { top: string; height: string } => ({
  top: document.documentElement.style.getPropertyValue(
    '--visible-viewport-top',
  ),
  height: document.documentElement.style.getPropertyValue(
    '--visible-viewport-height',
  ),
});

describe('useVisibleViewport', () => {
  it('publishes the visible part of the window while the keyboard is up on a phone', () => {
    stubDevice({ touch: true, phone: true });
    const viewport = new FakeViewport();
    const field = mountWith(viewport);
    viewport.offsetTop = 131;
    viewport.height = 449;

    act(() => {
      field.focus();
    });

    expect(published()).toEqual({ top: '131px', height: '449px' });
  });

  it('takes the values back and stops listening once the keyboard goes down', () => {
    stubDevice({ touch: true, phone: true });
    const viewport = new FakeViewport();
    const field = mountWith(viewport);
    const idle = viewport.listeners;
    act(() => {
      field.focus();
    });
    expect(viewport.listeners).toBe(idle + 2);

    act(() => {
      field.blur();
    });

    expect(viewport.listeners).toBe(idle);
    expect(published()).toEqual({ top: '', height: '' });
  });

  it.each([
    ['a desktop window, where no on-screen keyboard rises', false, true],
    ['a touch screen at sm and wider (a tablet)', true, false],
  ])('publishes nothing on %s', (_name, touch, phone) => {
    stubDevice({ touch, phone });
    const viewport = new FakeViewport();
    mountWith(viewport);
    const idle = viewport.listeners;
    const field = formIn({ clientHeight: 300 });

    act(() => {
      field.focus();
    });

    expect(viewport.listeners).toBe(idle);
    expect(published()).toEqual({ top: '', height: '' });
    expect(marked()).toBe(false);
  });

  /** A marked surface whose body scrolls, a form in it with a field and its actions row. */
  function formIn(body: {
    clientHeight: number;
    scrolls?: boolean;
    paddingBottom?: number;
  }): HTMLTextAreaElement {
    const surface = document.createElement('div');
    surface.setAttribute('data-visible-viewport', '');
    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    scroller.style.paddingBottom = `${body.paddingBottom ?? 14}px`;
    Object.defineProperty(scroller, 'scrollHeight', {
      value: body.scrolls === false ? body.clientHeight : 900,
    });
    Object.defineProperty(scroller, 'clientHeight', {
      value: body.clientHeight,
    });
    const form = document.createElement('div');
    const field = document.createElement('textarea');
    field.style.lineHeight = '20px';
    const row = document.createElement('div');
    row.setAttribute('data-keyboard-actions', '');
    row.getBoundingClientRect = () => new DOMRect(0, 0, 390, 40);
    form.append(field, row);
    scroller.appendChild(form);
    surface.appendChild(scroller);
    container!.appendChild(surface);
    return field;
  }

  const room = (): string =>
    document.documentElement.style.getPropertyValue('--keyboard-actions-room');

  it("gives the typed field's body the room its actions row takes: the row, the 8px above it and the body's bottom padding", () => {
    stubDevice({ touch: true, phone: true });
    mountWith(new FakeViewport());
    const field = formIn({ clientHeight: 300 });

    act(() => {
      field.focus();
    });

    expect(room()).toBe(`${40 + 8 + 14}px`);
    expect(rootValue('--keyboard-actions-lift')).toBe('8px');
  });

  it("docks the row 14px over the body's edge however much padding the body ends with", () => {
    stubDevice({ touch: true, phone: true });
    mountWith(new FakeViewport());
    const field = formIn({ clientHeight: 300, paddingBottom: 80 });

    act(() => {
      field.focus();
    });

    expect(room()).toBe(`${40 + 8 + 14}px`);
    expect(rootValue('--keyboard-actions-pad')).toBe('80px');

    act(() => {
      field.blur();
    });
    expect(rootValue('--keyboard-actions-pad')).toBe('');
  });

  it("keeps the row docked while a tap on its button moves the focus to the dialog's card, so the click lands on the button", () => {
    stubDevice({ touch: true, phone: true });
    mountWith(new FakeViewport());
    const field = formIn({ clientHeight: 300 });
    const card = field.closest<HTMLElement>('[data-visible-viewport]')!;
    card.tabIndex = -1;
    act(() => {
      field.focus();
    });

    act(() => {
      card.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      card.focus();
    });
    expect(marked()).toBe(true);

    vi.useFakeTimers();
    act(() => {
      card.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      vi.runAllTimers();
    });
    vi.useRealTimers();
    expect(marked()).toBe(false);
  });

  it('publishes nothing on a phone while no field takes typing', () => {
    stubDevice({ touch: true, phone: true });
    const viewport = new FakeViewport();
    mountWith(viewport);

    expect(published()).toEqual({ top: '', height: '' });
  });
});

/** A rectangle at `top`, `height` tall, as jsdom computes no layout. */
function placeAt(element: HTMLElement, top: number, height: number): void {
  element.getBoundingClientRect = () => ({
    top,
    bottom: top + height,
    height,
    left: 0,
    right: 390,
    width: 390,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });
}

/** A marked surface whose body scrolls, holding one field. */
function surfaceWith(field: HTMLElement, marked = true): HTMLDivElement {
  const surface = document.createElement('div');
  if (marked) {
    surface.setAttribute('data-visible-viewport', '');
  }
  const body = document.createElement('div');
  body.style.overflowY = 'auto';
  Object.defineProperty(body, 'scrollHeight', { value: 900 });
  Object.defineProperty(body, 'clientHeight', { value: 400 });
  placeAt(body, 50, 400);
  body.appendChild(field);
  surface.appendChild(body);
  document.body.appendChild(surface);
  return body;
}

describe('keepTypedFieldInView', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  /** A textarea whose first line needs 24 + 8 + 1 = 33 px from either edge. */
  const typedField = (): HTMLTextAreaElement => {
    const field = Object.assign(document.createElement('textarea'), {
      value: 'one\ntwo\nthree',
    });
    Object.assign(field.style, {
      lineHeight: '24px',
      paddingTop: '8px',
      paddingBottom: '8px',
      borderTopWidth: '1px',
      borderBottomWidth: '1px',
    });
    return field;
  };

  /** Focuses the field with its caret at its end or its start. */
  function focusWithCaret(
    field: HTMLTextAreaElement,
    caret: 'end' | 'start',
  ): void {
    field.focus();
    const at = caret === 'end' ? field.value.length : 0;
    field.setSelectionRange(at, at);
  }

  it('brings a field wholly under the body into sight, its end on the bottom edge', () => {
    const field = typedField();
    const body = surfaceWith(field);
    placeAt(field, 547, 162);
    focusWithCaret(field, 'start');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(547 + 162 - 450);
  });

  it('shows the start of a field taller than the body when the caret is there', () => {
    const field = typedField();
    const body = surfaceWith(field);
    placeAt(field, 500, 600);
    focusWithCaret(field, 'start');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(500 - 50);
  });

  it('shows the end of a field taller than the body when the caret is there', () => {
    const field = typedField();
    const body = surfaceWith(field);
    placeAt(field, 500, 600);
    focusWithCaret(field, 'end');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(500 + 600 - 450);
  });

  it('brings a field wholly above the body back with its caret end on the bottom edge', () => {
    const field = typedField();
    const body = surfaceWith(field);
    body.scrollTop = 500;
    placeAt(field, -300, 320);
    focusWithCaret(field, 'end');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(500 + (20 - 450));
  });

  it('leaves a field under the bottom edge to the browser while its first line is in sight', () => {
    const field = typedField();
    const body = surfaceWith(field);
    placeAt(field, 450 - 33, 162);
    focusWithCaret(field, 'start');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(0);
  });

  it('brings a chat field cut by the keyboard into sight whole, with its buttons and clear of the header', () => {
    const field = typedField();
    field.style.scrollMarginBottom = '48px';
    const pane = surfaceWith(field, false);
    pane.setAttribute('data-chat-page', '');
    pane.style.scrollPaddingTop = '56px';
    placeAt(field, 380, 96);
    focusWithCaret(field, 'end');

    keepTypedFieldInView();
    expect(pane.scrollTop).toBe(380 + 96 + 48 - 450);

    placeAt(field, 60, 96);
    keepTypedFieldInView();
    expect(pane.scrollTop).toBe(380 + 96 + 48 - 450 + (60 - (50 + 56)));
  });

  it('keeps the buttons of a chat field over the keyboard as its text takes another line', () => {
    stubDevice({ touch: true, phone: true });
    let grow = (): void => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          grow = callback;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    vi.stubGlobal('visualViewport', new FakeViewport());
    const field = typedField();
    const pane = surfaceWith(field, false);
    pane.setAttribute('data-chat-page', '');
    placeAt(field, 400, 24);
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Probe />);
    });
    act(() => {
      field.focus();
    });
    expect(pane.scrollTop).toBe(0);

    placeAt(field, 400, 72);
    grow();

    expect(pane.scrollTop).toBe(400 + 72 - 450);
    act(() => {
      root!.unmount();
    });
  });

  it('runs after every change it publishes, once the surface has been laid out again', () => {
    stubDevice({ touch: true, phone: true });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const viewport = new FakeViewport();
    vi.stubGlobal('visualViewport', viewport);
    const field = document.createElement('textarea');
    const body = surfaceWith(field);
    placeAt(field, 547, 162);
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Probe />);
    });

    act(() => {
      field.focus();
    });
    viewport.height = 449;
    viewport.dispatchEvent(new Event('resize'));
    expect(body.scrollTop).toBe(0);
    frames.at(-1)!(0);

    expect(body.scrollTop).toBe(547 + 162 - 450);
    act(() => {
      root!.unmount();
    });
  });
});

describe('the app’s page while a chat’s field is typed in', () => {
  function Page(): React.JSX.Element {
    useVisibleViewport();
    const { className, style } = useVisiblePage(0);
    return (
      <main className={className} style={style}>
        <section data-chat-page="">
          <textarea data-slot="composer-field" />
          <textarea aria-label="Edit queued message 1" />
          <div data-slot="pinned-request-cards">
            <textarea aria-label="Answer" />
          </div>
        </section>
        <input aria-label="Search" />
        <div data-visible-viewport="">
          <textarea data-slot="composer-field" aria-label="In a dialog" />
        </div>
      </main>
    );
  }

  function openPage({
    ios = true,
    phone = true,
  }: { ios?: boolean; phone?: boolean } = {}): FakeViewport {
    stubDevice({ touch: true, phone });
    vi.stubGlobal('CSS', { supports: () => ios });
    const viewport = new FakeViewport();
    vi.stubGlobal('visualViewport', viewport);
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Page />);
    });
    return viewport;
  }

  const page = (): HTMLElement => container!.querySelector('main')!;
  const placed = (): boolean => page().className !== '';
  const at = (selector: string): HTMLElement =>
    container!.querySelector<HTMLElement>(selector)!;

  function typeIn(viewport: FakeViewport, selector: string): void {
    act(() => at(selector).focus());
    act(() => {
      viewport.height = 369;
      viewport.dispatchEvent(new Event('resize'));
    });
  }

  it.each([
    '[data-slot="composer-field"]',
    '[aria-label="Answer"]',
    '[aria-label="Edit queued message 1"]',
  ])(
    'stands over the visible part once the keyboard has its room: %s',
    (selector) => {
      const viewport = openPage();
      act(() => at(selector).focus());
      expect(placed()).toBe(false);

      typeIn(viewport, selector);
      expect(page().className).toContain('var(--visible-viewport-height');

      act(() => at(selector).blur());
      expect(placed()).toBe(false);
    },
  );

  it('takes a swipe itself under the keyboard, so iOS scrolls the messages and never its document', () => {
    typeIn(openPage(), '[data-slot="composer-field"]');

    const classes = page().className.split(' ');
    expect(classes).toEqual(
      expect.arrayContaining([
        'max-sm:overflow-y-auto',
        'max-sm:overscroll-none',
        'max-sm:after:h-[calc(100%+1px)]',
      ]),
    );
  });

  it.each(['[aria-label="Search"]', '[aria-label="In a dialog"]'])(
    'stays as it is for a field of another page or of a dialog: %s',
    (selector) => {
      typeIn(openPage(), selector);

      expect(placed()).toBe(false);
    },
  );

  it('stays as it is on a tablet', () => {
    typeIn(openPage({ phone: false }), '[aria-label="Answer"]');

    expect(placed()).toBe(false);
  });

  const press = (selector: string): void => {
    at(selector).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  };

  it('hides a tapped chat field from iOS for a painted frame, so it scrolls no page to it', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback),
    );
    openPage();

    press('[aria-label="Answer"]');
    expect(at('[aria-label="Answer"]').style.opacity).toBe('0');

    frames.shift()!(0);
    expect(at('[aria-label="Answer"]').style.opacity).toBe('0');
    frames.shift()!(0);
    expect(at('[aria-label="Answer"]').style.opacity).toBe('');
  });

  it('leaves every field in sight on other systems, and one outside a chat on iOS', () => {
    openPage();
    press('[aria-label="Search"]');
    expect(at('[aria-label="Search"]').style.opacity).toBe('');
    act(() => root!.unmount());

    openPage({ ios: false });
    press('[aria-label="Answer"]');
    expect(at('[aria-label="Answer"]').style.opacity).toBe('');
  });
});
