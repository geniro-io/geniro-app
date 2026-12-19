// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import {
  isBusyButton,
  isHeldButton,
  unsettled,
} from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import { ReviewCommentEditor } from './review-comment-thread';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const openRoot = mountRoots();

function typeInto(field: HTMLTextAreaElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('ReviewCommentEditor', () => {
  it('spins on Add to review, keeping its label and its focus, while the comment is being added', async () => {
    const pending = unsettled();
    const onSubmit = vi.fn(() => pending.promise);
    ({ root } = openRoot());
    await act(async () => {
      root!.render(
        <ReviewCommentEditor
          heading="Line 4"
          onSubmit={onSubmit}
          onCancel={() => undefined}
        />,
      );
    });
    typeInto(
      document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Review comment"]',
      )!,
      'Rename this.',
    );
    const add = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Add to review',
    )!;
    add.focus();

    await act(async () => add.click());

    expect(isBusyButton(add)).toBe(true);
    expect(add.textContent).toBe('Add to review');
    expect(document.activeElement).toBe(add);
    await act(async () => add.click());
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => pending.settle(undefined));
  });

  it('keeps Add to review busy when the comment is cleared meanwhile, and holds Cancel and Escape', async () => {
    const pending = unsettled();
    const onCancel = vi.fn();
    ({ root } = openRoot());
    await act(async () => {
      root!.render(
        <ReviewCommentEditor
          heading="Line 4"
          onSubmit={vi.fn(() => pending.promise)}
          onCancel={onCancel}
        />,
      );
    });
    const field = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Review comment"]',
    )!;
    typeInto(field, 'Rename this.');
    const named = (name: string): HTMLButtonElement =>
      [...document.querySelectorAll('button')].find(
        (button) => button.textContent === name,
      )!;
    const add = named('Add to review');
    add.focus();

    await act(async () => add.click());
    typeInto(field, '');

    expect(isBusyButton(add)).toBe(true);
    expect(document.activeElement).toBe(add);
    expect(isHeldButton(named('Cancel'))).toBe(true);
    act(() => {
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(onCancel).not.toHaveBeenCalled();
    await act(async () => pending.settle(undefined));
  });
});
