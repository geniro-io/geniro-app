// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../../__tests__/mount-into-document';
import { Checkbox, CheckIndicator, Radio } from './checkbox';
import { PHONE_TOUCH_REACH_TALL_CLASS } from './touch-reach';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

function indicatorOf(el: ParentNode): HTMLElement {
  const indicator = el.querySelector('[data-slot="check-indicator"]');
  if (!(indicator instanceof HTMLElement)) {
    throw new Error('no check indicator rendered');
  }
  return indicator;
}

function checkboxOf(el: ParentNode): HTMLButtonElement {
  const button = el.querySelector('[role="checkbox"]');
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error('the checkbox did not render as a button');
  }
  return button;
}

describe('Checkbox', () => {
  it('exposes its checked state to assistive technology', () => {
    const unchecked = checkboxOf(
      render(
        <Checkbox checked={false} onCheckedChange={() => {}} label="Digest" />,
      ),
    );
    expect(unchecked.getAttribute('aria-checked')).toBe('false');
    expect(unchecked.dataset.state).toBe('unchecked');

    const checked = checkboxOf(
      render(<Checkbox checked onCheckedChange={() => {}} label="Digest" />),
    );
    expect(checked.getAttribute('aria-checked')).toBe('true');
    expect(checked.dataset.state).toBe('checked');
  });

  it('reports the opposite of its current state when clicked', () => {
    const onCheckedChange = vi.fn();
    const el = render(
      <Checkbox
        checked={false}
        onCheckedChange={onCheckedChange}
        label="Digest"
      />,
    );

    act(() => {
      checkboxOf(el).click();
    });
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);

    const onUncheck = vi.fn();
    const checkedEl = render(
      <Checkbox checked onCheckedChange={onUncheck} label="Digest" />,
    );
    act(() => {
      checkboxOf(checkedEl).click();
    });
    expect(onUncheck).toHaveBeenLastCalledWith(false);
  });

  it('ignores clicks while disabled', () => {
    const onCheckedChange = vi.fn();
    const el = render(
      <Checkbox
        checked={false}
        disabled
        onCheckedChange={onCheckedChange}
        label="Digest"
      />,
    );

    expect(checkboxOf(el).disabled).toBe(true);
    act(() => {
      checkboxOf(el).click();
    });
    expect(onCheckedChange).not.toHaveBeenCalled();
  });

});

describe('Radio', () => {
  it('calls onSelect when pressed', () => {
    const onSelect = vi.fn();
    const el = render(
      <Radio checked={false} onSelect={onSelect} label="Start empty" />,
    );

    act(() => {
      el.querySelector<HTMLButtonElement>('[role="radio"]')!.click();
    });

    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe('Checkbox description', () => {
  it('toggles from a press on the description line, which sits inside the checkbox', () => {
    const onCheckedChange = vi.fn();
    const el = render(
      <Checkbox
        checked={false}
        onCheckedChange={onCheckedChange}
        label="Extract lessons first"
        description="Usually ~$0.13"
      />,
    );
    const description = el.querySelector<HTMLElement>(
      '[data-slot="checkbox-description"]',
    )!;

    expect(checkboxOf(el).contains(description)).toBe(true);
    act(() => description.click());

    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });
});

describe('a compact checkbox on a phone', () => {
  it('keeps its own height and stretches only its press target to 40px', () => {
    const compact = checkboxOf(
      render(
        <Checkbox compact checked onCheckedChange={() => {}} label="Viewed" />,
      ),
    );

    const names = compact.className.split(' ');
    expect(names).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_TALL_CLASS.split(' ')),
    );
    expect(names.filter((name) => name.includes('min-h-touch'))).toEqual([]);
  });
});

