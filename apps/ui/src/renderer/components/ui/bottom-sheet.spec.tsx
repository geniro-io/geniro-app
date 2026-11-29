// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BottomSheet, BottomSheetOptions } from './bottom-sheet';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
  return container;
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

const OPTIONS = [
  { value: 'forever', label: 'Keep for ever' },
  { value: 'week', label: 'Delete after a week' },
  { value: 'month', label: 'Delete after 30 days' },
];

describe('BottomSheetOptions', () => {
  it('marks only the chosen option as selected', () => {
    const el = render(
      <BottomSheetOptions options={OPTIONS} value="week" onSelect={() => {}} />,
    );

    const selected = [...el.querySelectorAll('[role="option"]')]
      .filter((option) => option.getAttribute('aria-selected') === 'true')
      .map((option) => option.textContent);
    expect(selected).toEqual(['Delete after a week']);
  });

  it('calls onSelect with the value of the option pressed', () => {
    const onSelect = vi.fn();
    const el = render(
      <BottomSheetOptions
        options={OPTIONS}
        value="forever"
        onSelect={onSelect}
      />,
    );

    act(() => {
      el.querySelectorAll<HTMLButtonElement>('[role="option"]')[2]!.click();
    });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('month');
  });
});

describe('BottomSheet', () => {
  it('calls onClose once when its scrim is pressed', async () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open onClose={onClose} title="Archived chats">
        <BottomSheetOptions
          options={OPTIONS}
          value="forever"
          onSelect={() => {}}
        />
      </BottomSheet>,
    );

    const scrim = document.querySelector<HTMLElement>(
      '[data-slot="bottom-sheet"] > div[aria-hidden="true"]',
    );
    expect(scrim).not.toBeNull();
    act(() => {
      scrim!.click();
    });

    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
