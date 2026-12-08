// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  click,
  focused,
  mount,
  openPicker as open,
  pickerPanel as panel,
  press,
  trigger,
  unmountAll,
} from '../../__tests__/picker-dom';
import type * as narrowViewport from '../use-narrow-viewport';
import { TimeField } from './time-field';

const narrow = vi.hoisted(() => ({ phone: false }));
vi.mock('../use-narrow-viewport', async (importOriginal) => ({
  ...(await importOriginal<typeof narrowViewport>()),
  useNarrowViewport: () => narrow.phone,
}));

afterEach(() => {
  unmountAll();
  narrow.phone = false;
});

function field(over: { value: string; disabled?: boolean }): {
  el: HTMLDivElement;
  onChange: ReturnType<typeof vi.fn>;
} {
  const onChange = vi.fn();
  const el = mount(
    <TimeField
      value={over.value}
      disabled={over.disabled}
      onChange={onChange}
      aria-label="Time"
    />,
  );
  return { el, onChange };
}

type Column = 'Hours' | 'Minutes';

const column = (name: Column): HTMLElement =>
  document.querySelector<HTMLElement>(
    `[role="listbox"][aria-label="${name}"]`,
  )!;

const options = (name: Column): HTMLElement[] => [
  ...column(name).querySelectorAll<HTMLElement>('[role="option"]'),
];

const selectedTexts = (name: Column): (string | null)[] =>
  options(name)
    .filter((option) => option.getAttribute('aria-selected') === 'true')
    .map((option) => option.textContent);

const pick = (name: Column, text: string): void => {
  click(options(name).find((item) => item.textContent === text)!);
};

/** Rows of a 7-row window; the layout jsdom does not do, for the scroll maths. */
const ROW = 30;
const WINDOW = 7 * ROW;
const SPACER = 3 * ROW;

/** Gives each option its place in the window, so the centring runs as in a browser. */
function stubLayout(): () => void {
  const names = ['offsetTop', 'offsetHeight', 'clientHeight', 'scrollTop'];
  const saved = names.map(
    (name) =>
      [
        name,
        Object.getOwnPropertyDescriptor(HTMLElement.prototype, name),
      ] as const,
  );
  const scroll = new WeakMap<Element, number>();
  Object.defineProperties(HTMLElement.prototype, {
    offsetTop: {
      configurable: true,
      get(this: HTMLElement) {
        if (this.getAttribute('role') !== 'option') {
          return 0;
        }
        return (
          SPACER + Array.from(this.parentElement!.children).indexOf(this) * ROW
        );
      },
    },
    offsetHeight: {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute('role') === 'option' ? ROW : 0;
      },
    },
    clientHeight: {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute('role') === 'listbox' ? WINDOW : 0;
      },
    },
    scrollTop: {
      configurable: true,
      get(this: HTMLElement) {
        return scroll.get(this) ?? 0;
      },
      set(this: HTMLElement, next: number) {
        scroll.set(this, next);
      },
    },
  });
  return () => {
    for (const [name, descriptor] of saved) {
      if (descriptor) {
        Object.defineProperty(HTMLElement.prototype, name, descriptor);
      } else {
        delete (HTMLElement.prototype as unknown as Record<string, unknown>)[
          name
        ];
      }
    }
  };
}

describe('TimeField', () => {
  it('shows the value, or the placeholder while there is none', () => {
    expect(trigger(field({ value: '09:30' }).el).textContent).toBe('09:30');
    expect(trigger(field({ value: '' }).el).textContent).toBe('--:--');
  });

  it('lists every hour and minute, and marks the current ones', () => {
    const { el } = field({ value: '09:30' });
    open(el);

    expect(options('Hours')).toHaveLength(24);
    expect(options('Hours')[0]!.textContent).toBe('00');
    expect(options('Hours')[23]!.textContent).toBe('23');
    expect(options('Minutes')).toHaveLength(60);
    expect(options('Minutes')[59]!.textContent).toBe('59');
    expect(selectedTexts('Hours')).toEqual(['09']);
    expect(selectedTexts('Minutes')).toEqual(['30']);
  });

  it.each([
    ['18:30', '18', '30'],
    ['', '00', '00'],
    ['23:59', '23', '59'],
  ])(
    'centres the value %j in the middle row of both columns on open',
    (value, hour, minute) => {
      const restore = stubLayout();
      try {
        const { el } = field({ value });
        open(el);

        for (const [name, text] of [
          ['Hours', hour],
          ['Minutes', minute],
        ] as const) {
          const list = column(name);
          const target = options(name).find(
            (option) => option.textContent === text,
          )!;
          const centre =
            target.offsetTop + target.offsetHeight / 2 - list.scrollTop;
          expect(centre).toBe(list.clientHeight / 2);
        }
      } finally {
        restore();
      }
    },
  );

  it('marks the picked hour and minute with the primary fill, hovers more weakly in its own cell, and names each column', () => {
    const { el } = field({ value: '17:45' });
    open(el);

    for (const [name, text] of [
      ['Hours', '17'],
      ['Minutes', '45'],
    ] as const) {
      const picked = options(name).find((item) => item.textContent === text)!;
      const other = options(name).find((item) => item.textContent === '03')!;
      expect(picked.classList).toContain('bg-primary');
      expect(picked.classList).toContain('text-primary-foreground');
      expect(other.classList).not.toContain('bg-primary');
      expect(other.classList).toContain('is-hover:bg-accent/60');
    }
    const panelText = panel()!.textContent ?? '';
    expect(panelText.startsWith('Hours')).toBe(true);
    expect(panelText).toContain('Minutes');
    expect(
      panel()!.querySelector('.bg-accent:not([role="option"])'),
    ).toBeNull();
  });

  it('commits an hour with the current minute and keeps the panel open', () => {
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    pick('Hours', '14');

    expect(onChange).toHaveBeenLastCalledWith('14:30');
    expect(panel()).not.toBeNull();
  });

  it('commits a minute with the current hour and closes the panel', () => {
    const { el, onChange } = field({ value: '14:30' });
    open(el);

    pick('Minutes', '05');

    expect(onChange).toHaveBeenLastCalledWith('14:05');
    expect(panel()).toBeNull();
  });

  it('commits an hour with minute 00 when there is no value yet', () => {
    const { el, onChange } = field({ value: '' });
    open(el);

    pick('Hours', '07');

    expect(onChange).toHaveBeenLastCalledWith('07:00');
  });

  it('focuses the current hour when it opens', () => {
    const { el } = field({ value: '09:30' });
    open(el);

    expect(focused().getAttribute('role')).toBe('option');
    expect(focused().textContent).toBe('09');
  });

  it('moves to the next hour on ArrowDown and commits it on Enter', () => {
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    press(focused(), 'ArrowDown');
    press(focused(), 'Enter');

    expect(onChange).toHaveBeenLastCalledWith('10:30');
    expect(panel()).not.toBeNull();
  });

  it.each([
    ['00:30', 'ArrowUp', '00'],
    ['23:30', 'ArrowDown', '23'],
    ['09:30', 'ArrowUp', '08'],
    ['09:30', 'Home', '00'],
    ['09:30', 'End', '23'],
  ])('from %s, %s focuses hour %s', (value, key, expected) => {
    const { el } = field({ value });
    open(el);

    press(focused(), key);

    expect(focused().textContent).toBe(expected);
  });

  it('commits the focused hour on Space', () => {
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    press(focused(), 'ArrowDown');
    press(focused(), ' ');

    expect(onChange).toHaveBeenLastCalledWith('10:30');
  });

  it('switches back to the hours on ArrowLeft', () => {
    const { el } = field({ value: '09:30' });
    open(el);

    press(focused(), 'ArrowRight');
    press(focused(), 'ArrowLeft');

    expect(focused().textContent).toBe('09');
  });

  it('closes on a second press of the trigger', () => {
    const { el } = field({ value: '09:30' });
    open(el);
    expect(trigger(el).getAttribute('aria-expanded')).toBe('true');

    open(el);

    expect(panel()).toBeNull();
    expect(trigger(el).getAttribute('aria-expanded')).toBe('false');
  });

  it('switches column on ArrowRight and keeps the minute it lands on', () => {
    const { el } = field({ value: '09:30' });
    open(el);

    press(focused(), 'ArrowRight');

    expect(focused().textContent).toBe('30');
  });

  it('closes on Escape without a change', () => {
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    press(focused(), 'Escape');

    expect(panel()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('gives focus back to the trigger once a minute is picked', () => {
    const { el } = field({ value: '14:30' });
    open(el);

    pick('Minutes', '05');

    expect(document.activeElement).toBe(trigger(el));
  });

  it('does not open while disabled', () => {
    const { el } = field({ value: '09:30', disabled: true });
    open(el);

    expect(panel()).toBeNull();
  });

  it('offers the same columns in a bottom sheet on a narrow viewport', () => {
    narrow.phone = true;
    const { el, onChange } = field({ value: '09:30' });
    open(el);

    expect(document.querySelector('[data-slot="popover-panel"]')).toBeNull();
    expect(document.querySelector('[data-slot="bottom-sheet"]')).not.toBeNull();

    pick('Hours', '07');

    expect(onChange).toHaveBeenLastCalledWith('07:30');
    expect(document.querySelector('[data-slot="bottom-sheet"]')).not.toBeNull();
  });
});
