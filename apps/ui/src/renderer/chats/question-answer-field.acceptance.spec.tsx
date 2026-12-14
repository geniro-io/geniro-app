// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApprovalCard, pickedLabelsOf } from './approval-card';
import { type DockCard, PinnedRequests } from './pinned-requests';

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
const THREE = [
  { question: 'Which folder?', header: 'Folder' },
  {
    question: 'Which colour?',
    header: 'Colour',
    options: [{ label: 'Red' }, { label: 'Blue' }],
  },
  {
    question: 'Which branch?',
    header: 'Branch',
    options: [{ label: 'main' }, { label: 'dev' }],
  },
];

// A question as the card holds it, once read off its payload.
const parsed = (question: string, options: string[] = []) => ({
  question,
  header: null,
  options,
  details: [],
  multiSelect: false,
  secret: false,
  previews: [],
});

describe('the question card’s own-answer field', () => {
  it('sends a typed or pasted answer with its line breaks', () => {
    const onRespond = vi.fn();
    const el = renderCard(LONE, onRespond);
    const pasted = Array.from({ length: 200 }, (_, i) => `line ${i}`).join(
      '\n',
    );

    type(el, pasted);
    expect(fieldOf(el).value).toBe(pasted);
    act(() => buttonNamed(el, 'Send answer').click());

    expect(onRespond).toHaveBeenCalledExactlyOnceWith(true, pasted);
  });

  it('rides beside a pick with its line breaks', () => {
    const onRespond = vi.fn();
    const el = renderCard(WITH_OPTIONS, onRespond);

    type(el, 'a lighter shade,\nlike the logo');
    act(() => buttonNamed(el, 'Red').click());

    expect(onRespond).toHaveBeenCalledExactlyOnceWith(
      true,
      'Red, a lighter shade,\nlike the logo',
    );
  });

  it('locks the field once the answer is sent', () => {
    const el = renderCard(LONE);
    expect(fieldOf(el).disabled).toBe(false);
    type(el, 'done');

    act(() => buttonNamed(el, 'Send answer').click());

    expect(fieldOf(el).disabled).toBe(true);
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
    expect(onRespond).toHaveBeenCalledExactlyOnceWith(true, 'first');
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

  it('keeps a typed line that opens like another question with its own', () => {
    const onRespond = vi.fn();
    const el = renderCard(THREE, onRespond);

    type(el, 'notes\nWhich branch?: dev');
    press(el, { key: 'Enter' });
    type(el, 'Red');
    press(el, { key: 'Enter' });
    type(el, 'main');
    press(el, { key: 'Enter' });

    const answer =
      'Which folder?: notes\n Which branch?: dev\nWhich colour?: Red\nWhich branch?: main';
    expect(onRespond).toHaveBeenCalledExactlyOnceWith(true, answer);
    const read = [
      parsed('Which folder?'),
      parsed('Which colour?', ['Red', 'Blue']),
      parsed('Which branch?', ['main', 'dev']),
    ];
    expect(pickedLabelsOf(read, answer, 1)).toEqual(['Red']);
    expect(pickedLabelsOf(read, answer, 2)).toEqual(['main']);
  });

  it('reads two questions asked in the same words by their order', () => {
    const twins = [
      parsed('Why?', ['Red', 'Blue']),
      parsed('Why?', ['Red', 'Blue']),
    ];
    const answer = 'Why?: Red\nWhy?: Blue';

    expect(pickedLabelsOf(twins, answer, 0)).toEqual(['Red']);
    expect(pickedLabelsOf(twins, answer, 1)).toEqual(['Blue']);
  });

  it('keeps a secret answer in a masked one-line field', () => {
    const el = renderCard([{ question: 'Your token?', secret: true }]);

    expect(el.querySelector('textarea')).toBeNull();
    expect(el.querySelector('input')!.type).toBe('password');
  });
});

describe('a tall answer in a short pinned card', () => {
  let room = 400;
  const card: DockCard = {
    id: 'short-card',
    kind: 'request',
    payload: { questions: LONE },
  };
  let observers: ResizeObserverCallback[] = [];

  beforeEach(() => {
    room = 400;
    observers = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          observers.push(callback);
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    vi.stubGlobal('requestAnimationFrame', (frame: () => void) => {
      frame();
      return 0;
    });
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
      function (this: Element) {
        return this.getAttribute('data-slot') === 'pinned-request-cards'
          ? room
          : 0;
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // `above` is what the card holds between the question's top and its own
  // bottom, the field left out.
  function type5Lines(above: number): HTMLTextAreaElement {
    const rect = (top: number, height: number): DOMRect =>
      ({ top, height, bottom: top + height }) as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element): DOMRect {
        const slot = this.getAttribute('data-slot');
        const field = container!.querySelector('textarea')!;
        const room = Number.parseFloat(
          field.style.getPropertyValue('--field-room'),
        );
        const fieldHeight = Math.min(
          field.value.split('\n').length * 20,
          100,
          Number.isNaN(room) ? Infinity : room,
        );
        if (slot === 'question-card-question') {
          return rect(0, 20);
        }
        if (slot === 'question-card') {
          return rect(0, above + fieldHeight);
        }
        return rect(0, this === field ? fieldHeight : 0);
      },
    );
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <PinnedRequests
          requests={[card]}
          renderCard={() => (
            <ApprovalCard
              toolName="AskUserQuestion"
              input={{ questions: LONE }}
              questions={LONE}
              verdict={null}
              onRespond={vi.fn()}
            />
          )}
          askerOf={() => null}
        />,
      );
    });
    const field = fieldOf(container);
    type(container, 'one\ntwo\nthree\nfour\nfive');
    act(() => field.focus());
    act(() => observers.forEach((each) => each([], {} as ResizeObserver)));
    return field;
  }

  it('gives up lines while that keeps the question above the buttons', () => {
    // 340 of question, options and buttons leave three of the five lines.
    const field = type5Lines(340);

    expect(field.style.getPropertyValue('--field-room')).toBe('60px');
  });

  it('keeps its lines when even two would not keep the question in view', () => {
    const field = type5Lines(390);

    expect(field.style.getPropertyValue('--field-room')).toBe('');
  });

  const resize = (): void =>
    act(() => observers.forEach((each) => each([], {} as ResizeObserver)));

  it('stays short after focus leaves a card that is still short', () => {
    const field = type5Lines(340);
    act(() => field.blur());

    resize();

    expect(field.style.getPropertyValue('--field-room')).toBe('60px');
  });

  it('gets its lines back once there is room, after focus has left it', () => {
    const field = type5Lines(340);
    act(() => field.blur());

    room = 900;
    resize();

    expect(field.style.getPropertyValue('--field-room')).toBe('');
  });

  it('gets its lines back only once a press is released', async () => {
    const field = type5Lines(340);
    act(() => field.blur());
    room = 900;
    act(() => {
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });

    resize();
    expect(field.style.getPropertyValue('--field-room')).toBe('60px');

    await act(async () => {
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(field.style.getPropertyValue('--field-room')).toBe('');
  });
});
