// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  keepTypedFieldInView,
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

  it('marks the root while the keyboard is up on a phone, for the actions row that docks above it', () => {
    stubDevice({ touch: true, phone: true });
    mountWith(new FakeViewport());
    const field = formIn({ clientHeight: 300 });

    act(() => {
      field.focus();
    });
    expect(marked()).toBe(true);

    act(() => {
      field.blur();
    });
    expect(marked()).toBe(false);
  });

  it('follows the visible part as the browser moves or resizes it', () => {
    stubDevice({ touch: true, phone: true });
    const viewport = new FakeViewport();
    const field = mountWith(viewport);
    act(() => {
      field.focus();
    });

    viewport.offsetTop = 146;
    viewport.dispatchEvent(new Event('scroll'));
    viewport.height = 481;
    viewport.dispatchEvent(new Event('resize'));

    expect(published()).toEqual({ top: '146px', height: '481px' });
  });

  it('takes the values back and stops listening once the keyboard goes down', () => {
    stubDevice({ touch: true, phone: true });
    const viewport = new FakeViewport();
    const field = mountWith(viewport);
    act(() => {
      field.focus();
    });
    expect(viewport.listeners).toBe(2);

    act(() => {
      field.blur();
    });

    expect(viewport.listeners).toBe(0);
    expect(published()).toEqual({ top: '', height: '' });
  });

  it('stops listening and takes every value back when the app unmounts with the keyboard up', () => {
    stubDevice({ touch: true, phone: true });
    const viewport = new FakeViewport();
    mountWith(viewport);
    const field = formIn({ clientHeight: 300 });
    field.parentElement!.style.backgroundColor = 'rgb(33, 33, 33)';
    act(() => {
      field.focus();
    });
    expect(marked()).toBe(true);
    expect(rootValue('--keyboard-actions-ground')).toBe('rgb(33, 33, 33)');

    act(() => {
      root!.unmount();
    });

    expect(viewport.listeners).toBe(0);
    expect(published()).toEqual({ top: '', height: '' });
    expect(marked()).toBe(false);
    expect(rootValue('--keyboard-actions-room')).toBe('');
    expect(rootValue('--keyboard-actions-lift')).toBe('');
    expect(rootValue('--keyboard-actions-ground')).toBe('');
  });

  it.each([
    ['a desktop window, where no on-screen keyboard rises', false, true],
    ['a touch screen at sm and wider (a tablet)', true, false],
  ])('publishes nothing on %s', (_name, touch, phone) => {
    stubDevice({ touch, phone });
    const viewport = new FakeViewport();
    mountWith(viewport);
    const field = formIn({ clientHeight: 300 });

    act(() => {
      field.focus();
    });

    expect(viewport.listeners).toBe(0);
    expect(published()).toEqual({ top: '', height: '' });
    expect(marked()).toBe(false);
  });

  /** A marked surface whose body scrolls, a form in it with a field and its actions row. */
  function formIn(body: {
    clientHeight: number;
    scrolls?: boolean;
  }): HTMLTextAreaElement {
    const surface = document.createElement('div');
    surface.setAttribute('data-visible-viewport', '');
    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    scroller.style.paddingBottom = '14px';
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

  it.each([
    ['a line', 62 + 20, true],
    ['less than a line', 62 + 19, false],
  ])(
    'docks the row only while the body keeps %s in sight beside it',
    (_sight, clientHeight, docks) => {
      stubDevice({ touch: true, phone: true });
      mountWith(new FakeViewport());
      const field = formIn({ clientHeight });

      act(() => {
        field.focus();
      });

      expect(marked()).toBe(docks);
      expect(room()).toBe(docks ? `${40 + 8 + 14}px` : '0px');
    },
  );

  it('measures the room again when the focus moves to a field of another form with the keyboard up', () => {
    stubDevice({ touch: true, phone: true });
    mountWith(new FakeViewport());
    const small = formIn({ clientHeight: 80 });
    const tall = formIn({ clientHeight: 300 });
    act(() => {
      tall.focus();
    });
    expect(marked()).toBe(true);

    act(() => {
      small.focus();
    });
    expect([marked(), room()]).toEqual([false, '0px']);

    act(() => {
      tall.focus();
    });
    expect([marked(), room()]).toEqual([true, `${40 + 8 + 14}px`]);
  });

  it.each([
    ['the card it lies on', 'rgb(33, 33, 33)', 'rgb(33, 33, 33)'],
    [
      'the surface, through an unpainted card',
      'rgba(0, 0, 0, 0)',
      'rgb(24, 24, 24)',
    ],
    [
      'the surface, through a translucent card',
      'rgba(33, 33, 33, 0.5)',
      'rgb(24, 24, 24)',
    ],
    ['a card with no blue in it', 'rgb(255, 200, 0)', 'rgb(255, 200, 0)'],
  ])('paints the docked row in the ground of %s', (_ground, card, painted) => {
    stubDevice({ touch: true, phone: true });
    mountWith(new FakeViewport());
    const field = formIn({ clientHeight: 300 });
    field.parentElement!.style.backgroundColor = card;
    field.parentElement!.parentElement!.style.backgroundColor =
      'rgb(24, 24, 24)';

    act(() => {
      field.focus();
    });

    expect(rootValue('--keyboard-actions-ground')).toBe(painted);
  });

  it('paints the row again in the new ground when the theme changes with the keyboard up', async () => {
    stubDevice({ touch: true, phone: true });
    mountWith(new FakeViewport());
    const field = formIn({ clientHeight: 300 });
    const card = field.parentElement!;
    card.style.backgroundColor = 'rgb(33, 33, 33)';
    act(() => {
      field.focus();
    });

    card.style.backgroundColor = 'rgb(255, 255, 255)';
    await act(async () => {
      document.documentElement.setAttribute('data-theme', 'light');
      await Promise.resolve();
    });

    expect(rootValue('--keyboard-actions-ground')).toBe('rgb(255, 255, 255)');
  });

  it('leaves the ground to the page when nothing under the row paints one', () => {
    stubDevice({ touch: true, phone: true });
    mountWith(new FakeViewport());
    const field = formIn({ clientHeight: 300 });

    act(() => {
      field.focus();
    });

    expect([marked(), rootValue('--keyboard-actions-ground')]).toEqual([
      true,
      '',
    ]);
  });

  it('measures the box the row sticks in, a clipping wrapper inside the body included', () => {
    stubDevice({ touch: true, phone: true });
    mountWith(new FakeViewport());
    const field = formIn({ clientHeight: 300 });
    const form = field.parentElement!;
    const wrapper = document.createElement('div');
    wrapper.style.overflowY = 'hidden';
    Object.defineProperty(wrapper, 'clientHeight', { value: 40 + 8 + 19 });
    form.parentElement!.replaceChild(wrapper, form);
    wrapper.appendChild(form);

    act(() => {
      field.focus();
    });

    expect([marked(), room()]).toEqual([false, '0px']);
  });

  it('gives the room in a body that still fits, which typing can make scroll', () => {
    stubDevice({ touch: true, phone: true });
    mountWith(new FakeViewport());
    const field = formIn({ clientHeight: 300, scrolls: false });

    act(() => {
      field.focus();
    });

    expect(room()).toBe(`${40 + 8 + 14}px`);
  });

  it('publishes nothing on a phone while no field takes typing', () => {
    stubDevice({ touch: true, phone: true });
    const viewport = new FakeViewport();
    mountWith(viewport);

    expect(viewport.listeners).toBe(0);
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

  it('leaves a tall field typed at its end where it is when only its first lines are out of sight', () => {
    const field = typedField();
    const body = surfaceWith(field);
    body.scrollTop = 543;
    placeAt(field, -250, 670);
    focusWithCaret(field, 'end');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(543);
  });

  it('leaves a field under the bottom edge to the browser while its first line is in sight', () => {
    const field = typedField();
    const body = surfaceWith(field);
    placeAt(field, 450 - 33, 162);
    focusWithCaret(field, 'start');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(0);
  });

  it("counts the room a docked actions row takes at the body's bottom, its scroll padding, as out of sight", () => {
    const field = typedField();
    const body = surfaceWith(field);
    body.style.scrollPaddingBottom = '62px';
    placeAt(field, 450 - 33, 162);
    focusWithCaret(field, 'start');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(450 - 33 + 162 - (450 - 62));
  });

  it('shows the start of a field that fits the body but not the part of it the actions row leaves', () => {
    const field = typedField();
    const body = surfaceWith(field);
    body.style.scrollPaddingBottom = '62px';
    placeAt(field, 600, 360);
    focusWithCaret(field, 'start');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(600 - 50);
  });

  it('shows an empty field from its start, where the caret is, when it does not fit', () => {
    const field = Object.assign(typedField(), { value: '' });
    const body = surfaceWith(field);
    body.style.scrollPaddingBottom = '62px';
    placeAt(field, 600, 360);
    focusWithCaret(field, 'end');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(600 - 50);
  });

  it.each([
    ['30 px', 450 - 30, 162],
    ['19 px', 450 - 19, 138],
  ])(
    'brings a field showing only %s of its frame under the bottom edge into sight',
    (_shown, top, height) => {
      const field = typedField();
      const body = surfaceWith(field);
      placeAt(field, top, height);
      focusWithCaret(field, 'start');

      keepTypedFieldInView();

      expect(body.scrollTop).toBe(top + height - 450);
    },
  );

  it('brings back a field showing only its frame above the top edge', () => {
    const field = typedField();
    const body = surfaceWith(field);
    body.scrollTop = 500;
    placeAt(field, 50 + 20 - 162, 162);
    focusWithCaret(field, 'end');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(500 + (50 + 20 - 450));
  });

  it('leaves a field already in sight where it is', () => {
    const field = typedField();
    const body = surfaceWith(field);
    placeAt(field, 120, 100);
    focusWithCaret(field, 'start');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(0);
  });

  it('moves nothing outside a surface placed over the visible part', () => {
    const field = typedField();
    const body = surfaceWith(field, false);
    placeAt(field, 547, 162);
    focusWithCaret(field, 'start');

    keepTypedFieldInView();

    expect(body.scrollTop).toBe(0);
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
