// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApprovalCard, pickedLabelsOf } from './approval-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

// jsdom computes no layout, so a field's text height is stood in for: one 24px
// line (the field's own fallback line height) per line of its value.
const LINE = 24;

beforeEach(() => {
  Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLTextAreaElement) {
      return this.value.split('\n').length * LINE;
    },
  });
});

afterEach(() => {
  delete (HTMLTextAreaElement.prototype as { scrollHeight?: number })
    .scrollHeight;
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function renderCard(
  questions: unknown[],
  onRespond: (allow: boolean, answer?: string) => void = vi.fn(),
): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <ApprovalCard
        toolName="AskUserQuestion"
        input={{ questions }}
        questions={questions}
        verdict={null}
        onRespond={onRespond}
      />,
    );
  });
  return container;
}

const fieldOf = (el: HTMLElement): HTMLTextAreaElement =>
  el.querySelector('textarea')!;

function type(el: HTMLElement, value: string): void {
  const field = fieldOf(el);
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function press(el: HTMLElement, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    fieldOf(el).dispatchEvent(event);
  });
  return event;
}

const buttonNamed = (el: HTMLElement, text: string): HTMLButtonElement =>
  [...el.querySelectorAll('button')].find((b) => b.textContent === text)!;

const tabsOf = (el: HTMLElement): HTMLElement[] => [
  ...el.querySelectorAll<HTMLElement>('[role="tab"]'),
];

const LONE = [{ question: 'What should the note say?' }];
const WITH_OPTIONS = [
  { question: 'Which colour?', options: [{ label: 'Red' }, { label: 'Blue' }] },
];
const TWO = [
  { question: 'Which folder?', header: 'Folder' },
  { question: 'Which branch?', header: 'Branch' },
];

describe('the question card’s own-answer field', () => {
  it('sends a typed or pasted answer with its line breaks', () => {
    const onRespond = vi.fn();
    const el = renderCard(LONE, onRespond);
    const pasted = Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n');

    type(el, pasted);
    expect(fieldOf(el).value).toBe(pasted);
    act(() => buttonNamed(el, 'Send answer').click());

    expect(onRespond).toHaveBeenCalledExactlyOnceWith(true, pasted, expect.anything());
  });

  it('rides beside a pick with its line breaks', () => {
    const onRespond = vi.fn();
    const el = renderCard(WITH_OPTIONS, onRespond);

    type(el, 'a lighter shade,\nlike the logo');
    act(() => buttonNamed(el, 'Red').click());

    expect(onRespond).toHaveBeenCalledExactlyOnceWith(
      true,
      'Red, a lighter shade,\nlike the logo',
      expect.anything(),
    );
  });

  it('leaves Shift+Enter to the field and sends on a bare Enter', () => {
    const onRespond = vi.fn();
    const el = renderCard(LONE, onRespond);
    type(el, 'first');

    const newline = press(el, { key: 'Enter', shiftKey: true });
    expect(newline.defaultPrevented).toBe(false);
    expect(onRespond).not.toHaveBeenCalled();

    const send = press(el, { key: 'Enter' });
    expect(send.defaultPrevented).toBe(true);
    expect(onRespond).toHaveBeenCalledExactlyOnceWith(true, 'first', expect.anything());
  });

  it.each([
    ['an IME composition', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }],
  ])('does not send the Enter that closes %s', (_name, init) => {
    const onRespond = vi.fn();
    const el = renderCard(LONE, onRespond);
    type(el, 'half');

    const event = press(el, { key: 'Enter', ...init });

    expect(onRespond).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('adds no empty line when Enter has nothing to send', () => {
    const onRespond = vi.fn();
    const el = renderCard(LONE, onRespond);

    expect(press(el, { key: 'Enter' }).defaultPrevented).toBe(true);
    expect(onRespond).not.toHaveBeenCalled();
  });

  it('keeps each tab its own multi-line text', () => {
    const onRespond = vi.fn();
    const el = renderCard(TWO, onRespond);

    type(el, '/tmp/a\n/tmp/b');
    press(el, { key: 'Enter' });
    expect(tabsOf(el)[1]!.getAttribute('aria-selected')).toBe('true');
    expect(fieldOf(el).value).toBe('');
    type(el, 'main');
    act(() => tabsOf(el)[0]!.click());
    expect(fieldOf(el).value).toBe('/tmp/a\n/tmp/b');
    act(() => tabsOf(el)[1]!.click());
    expect(fieldOf(el).value).toBe('main');
    press(el, { key: 'Enter' });

    expect(onRespond).toHaveBeenCalledExactlyOnceWith(
      true,
      'Which folder?: /tmp/a\n/tmp/b\nWhich branch?: main',
      expect.anything(),
    );
  });

  it('grows with its text up to five lines and shrinks back when emptied', () => {
    const el = renderCard(LONE);
    expect(fieldOf(el).style.height).toBe(`${LINE}px`);

    type(el, 'one\ntwo\nthree');
    expect(fieldOf(el).style.height).toBe(`${3 * LINE}px`);
    type(el, Array.from({ length: 200 }, () => 'more').join('\n'));
    expect(fieldOf(el).style.height).toBe(`${5 * LINE}px`);
    type(el, '');
    expect(fieldOf(el).style.height).toBe(`${LINE}px`);

    // The shared textarea's 64px floor would hold an empty field three lines
    // tall where the field's height is measured.
    expect(fieldOf(el).classList.contains('min-h-[64px]')).toBe(false);
  });

  it('gives each tab the height of its own text', () => {
    const el = renderCard(TWO);

    type(el, 'a\nb\nc');
    act(() => tabsOf(el)[1]!.click());
    expect(fieldOf(el).style.height).toBe(`${LINE}px`);
    act(() => tabsOf(el)[0]!.click());
    expect(fieldOf(el).style.height).toBe(`${3 * LINE}px`);
  });

  it('marks no option a later line of a typed answer merely spells', () => {
    const questions = [
      {
        question: 'Which colour?',
        header: null,
        options: ['Blue'],
        details: [],
        multiSelect: false,
        secret: false,
        previews: [],
      },
      {
        question: 'Why?',
        header: null,
        options: [],
        details: [],
        multiSelect: false,
        secret: false,
        previews: [],
      },
    ];

    expect(
      pickedLabelsOf(questions, 'Which colour?: Blue\nbut not now\nWhy?: x', 0),
    ).toEqual([]);
    expect(
      pickedLabelsOf(questions, 'Which colour?: Blue\nWhy?: x', 0),
    ).toEqual(['Blue']);
  });

  it('keeps a secret answer in a masked one-line field', () => {
    const el = renderCard([{ question: 'Your token?', secret: true }]);

    expect(el.querySelector('textarea')).toBeNull();
    expect(el.querySelector('input')!.type).toBe('password');
  });
});
