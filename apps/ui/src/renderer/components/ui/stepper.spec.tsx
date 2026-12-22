// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { Stepper } from './stepper';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function stepper(
  over: { value?: number; min?: number; max?: number; disabled?: boolean } = {},
): { el: HTMLDivElement; onChange: ReturnType<typeof vi.fn> } {
  const onChange = vi.fn();
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <Stepper
        value={over.value ?? 3}
        min={over.min ?? 1}
        max={over.max ?? 5}
        disabled={over.disabled ?? false}
        aria-label="Runs at once"
        onChange={onChange}
      />,
    );
  });
  return { el: container, onChange };
}

const spin = (el: HTMLElement): HTMLElement =>
  el.querySelector('[role="spinbutton"]') as HTMLElement;
const minus = (el: HTMLElement): HTMLButtonElement =>
  el.querySelector('[aria-label="Decrease Runs at once"]') as HTMLButtonElement;
const plus = (el: HTMLElement): HTMLButtonElement =>
  el.querySelector('[aria-label="Increase Runs at once"]') as HTMLButtonElement;

const press = (el: HTMLElement, key: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  });
  act(() => {
    el.dispatchEvent(event);
  });
  return event;
};

describe('Stepper', () => {
  it('steps in both directions', () => {
    const { el, onChange } = stepper({ value: 3 });

    act(() => {
      plus(el).click();
    });
    expect(onChange).toHaveBeenLastCalledWith(4);

    act(() => {
      minus(el).click();
    });
    expect(onChange).toHaveBeenLastCalledWith(2);
  });

  // An out-of-range value is unreachable BY CONSTRUCTION, which is the whole
  // reason this replaced a number field — that one had to refuse what was
  // typed, and the caller carried the validation.
  it('disables the end it has reached, and emits nothing there', () => {
    const { el, onChange } = stepper({ value: 1, min: 1 });

    expect(minus(el).disabled).toBe(true);
    expect(plus(el).disabled).toBe(false);
    act(() => {
      minus(el).click();
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  describe('the keys the spinbutton role promises', () => {
    it('moves on the arrows', () => {
      const { el, onChange } = stepper({ value: 3 });

      press(spin(el), 'ArrowUp');
      expect(onChange).toHaveBeenLastCalledWith(4);
      press(spin(el), 'ArrowDown');
      expect(onChange).toHaveBeenLastCalledWith(2);
    });

  });

  it('is inert and out of the tab order when disabled', () => {
    const { el, onChange } = stepper({ disabled: true });

    expect(minus(el).disabled).toBe(true);
    expect(plus(el).disabled).toBe(true);
    expect(spin(el).getAttribute('tabindex')).toBe('-1');
    press(spin(el), 'ArrowUp');
    expect(onChange).not.toHaveBeenCalled();
  });
});

