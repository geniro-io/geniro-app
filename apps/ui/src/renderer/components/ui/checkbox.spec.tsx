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

describe('CheckIndicator', () => {
  it('draws a tick inside a square box when checked', () => {
    const indicator = indicatorOf(
      render(<CheckIndicator checked shape="square" />),
    );

    expect(indicator.className).toContain('rounded-sm');
    expect(indicator.className).toContain('bg-primary');
    expect(indicator.querySelector('svg')).not.toBeNull();
  });

  it('closes its ring to a 4.5px primary one when checked', () => {
    const indicator = indicatorOf(
      render(<CheckIndicator checked shape="round" />),
    );

    expect(indicator.className).toContain('rounded-full');
    expect(indicator.className).toContain(
      'shadow-[inset_0_0_0_4.5px_var(--primary)]',
    );
    expect(indicator.querySelector('svg')).toBeNull();
  });

  it('draws neither a tick nor a dot, and no fill, when unchecked', () => {
    for (const shape of ['square', 'round'] as const) {
      const indicator = indicatorOf(
        render(<CheckIndicator checked={false} shape={shape} />),
      );

      expect(indicator.className).not.toContain('bg-primary');
      expect(indicator.querySelector('svg')).toBeNull();
      expect(indicator.children).toHaveLength(0);
    }
  });

  it('is hidden from assistive technology', () => {
    const indicator = indicatorOf(
      render(<CheckIndicator checked shape="square" />),
    );

    expect(indicator.getAttribute('aria-hidden')).toBe('true');
  });
});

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

  it('draws its label beside the indicator', () => {
    const button = checkboxOf(
      render(
        <Checkbox
          checked={false}
          onCheckedChange={() => {}}
          label="Send digest"
        />,
      ),
    );

    expect(button.textContent).toBe('Send digest');
    expect(button.contains(indicatorOf(button))).toBe(true);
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

  it('forwards its id to the button so an external label can point at it', () => {
    const el = render(
      <Checkbox
        id="digest-toggle"
        checked={false}
        onCheckedChange={() => {}}
        label="Digest"
      />,
    );

    expect(checkboxOf(el).id).toBe('digest-toggle');
  });

  it('is a native button, so Space and Enter need no handler of their own', () => {
    const button = checkboxOf(
      render(
        <Checkbox checked={false} onCheckedChange={() => {}} label="Digest" />,
      ),
    );

    expect(button.tagName).toBe('BUTTON');
    expect(button.type).toBe('button');
  });
});

describe('Radio', () => {
  it('reports its state through aria-checked', () => {
    const el = render(
      <Radio checked onSelect={() => {}} label="Build with AI" />,
    );

    const radio = el.querySelector<HTMLButtonElement>('[role="radio"]');
    expect(radio?.getAttribute('aria-checked')).toBe('true');
    expect(radio?.textContent).toContain('Build with AI');
  });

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

  it('stays a 40px row when it stands in a list of its own', () => {
    const row = checkboxOf(
      render(<Checkbox checked onCheckedChange={() => {}} label="Digest" />),
    );

    expect(row.className.split(' ')).not.toContain('max-sm:after:h-touch');
  });
});

describe('a phone row', () => {
  it('stands 40px tall below sm and keeps its size from sm up, a checkbox and a radio alike', () => {
    const checkbox = checkboxOf(
      render(<Checkbox checked onCheckedChange={() => {}} label="Digest" />),
    );
    const radio = render(
      <Radio checked onSelect={() => {}} label="Daily" />,
    ).querySelector('[role="radio"]')!;

    for (const row of [checkbox, radio]) {
      const classes = row.className.split(' ');
      expect(classes).toContain('max-sm:min-h-touch');
      expect(classes.filter((name) => name.includes('min-h-touch'))).toEqual([
        'max-sm:min-h-touch',
      ]);
    }
  });
});
