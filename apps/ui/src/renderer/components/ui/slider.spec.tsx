// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../../__tests__/mount-into-document';
import { Slider } from './slider';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

function sliderOf(el: ParentNode): HTMLInputElement {
  const input = el.querySelector('input[type="range"]');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error('the slider did not render a range input');
  }
  return input;
}

/** Moves the thumb as a user does: the native value setter, then the input event React reads. */
function moveThumb(input: HTMLInputElement, next: string): void {
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!;
  act(() => {
    setValue.call(input, next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('Slider', () => {
  it('reports the number the thumb moved to', () => {
    const onValueChange = vi.fn();
    const el = render(
      <Slider value={40} min={0} max={100} onValueChange={onValueChange} />,
    );

    moveThumb(sliderOf(el), '75');

    expect(onValueChange).toHaveBeenLastCalledWith(75);
  });

  it('is disabled as a native range input when asked', () => {
    const input = sliderOf(
      render(
        <Slider value={5} min={0} max={10} disabled onValueChange={() => {}} />,
      ),
    );

    expect(input.disabled).toBe(true);
  });
});
