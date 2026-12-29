// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InstructionBlockCard } from './instruction-blocks';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function card(
  overrides: Partial<React.ComponentProps<typeof InstructionBlockCard>> = {},
) {
  return {
    id: 'b1',
    title: 'Build',
    text: 'Use pnpm only.\nRun pnpm full-check.',
    onTitleChange: () => undefined,
    onTextChange: () => undefined,
    onRemove: () => undefined,
    ...overrides,
  };
}

function draw(
  props: React.ComponentProps<typeof InstructionBlockCard>,
): HTMLElement {
  act(() => {
    root.render(
      <ul>
        <InstructionBlockCard {...props} />
      </ul>,
    );
  });
  return container;
}

describe('InstructionBlockCard', () => {
  it('opens on a press', () => {
    draw(card());
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[aria-expanded="false"]')!
        .click(),
    );
    expect(container.querySelector('[data-open="true"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Block text"]')).not.toBeNull();
  });

  it('keeps keyboard focus on the block as it opens and shuts', () => {
    draw(card());
    const row = (): HTMLButtonElement =>
      container.querySelector<HTMLButtonElement>('[aria-expanded="false"]')!;
    row().focus();
    act(() => row().click());
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Shut block',
    );

    act(() => (document.activeElement as HTMLButtonElement).click());
    expect(document.activeElement).toBe(row());
  });

  it('takes no focus when its owner opens it', () => {
    draw(card({ open: false }));
    draw(card({ open: true }));
    expect(document.activeElement).toBe(document.body);
  });

  it('deletes a block that holds nothing without asking', () => {
    const onRemove = vi.fn();
    draw(card({ title: '', text: '', onRemove }));
    act(() =>
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Delete block')!
        .click(),
    );
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows the first line of the text under the title of a shut row, once', () => {
    draw(card({ preview: true }));
    expect(container.textContent).toBe('BuildUse pnpm only.');

    draw(card({ preview: true, title: '' }));
    expect(container.textContent).toBe('Use pnpm only.');
  });

  it('says what is wrong in place of the first line', () => {
    draw(
      card({
        preview: true,
        issues: [{ field: 'title', message: 'Too long.' }],
      }),
    );
    expect(container.textContent).toBe('BuildToo long.');
  });

  it('opens by itself when the block is still empty', () => {
    draw(card({ title: '', text: '' }));
    expect(container.querySelector('[data-open="true"]')).not.toBeNull();
  });

  it('keeps the title one line of text: Enter adds nothing, a pasted line break is a space', () => {
    const onTitleChange = vi.fn();
    draw(card({ open: true, onTitleChange }));
    const title = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Block title"]',
    )!;
    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });

    act(() => {
      title.dispatchEvent(enter);
    });
    expect(enter.defaultPrevented).toBe(true);

    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(title, 'Build\r\nand\nrelease');
      title.setSelectionRange(9, 9);
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onTitleChange).toHaveBeenCalledExactlyOnceWith('Build and release');
  });

  it('calls onOpenChange and leaves the open state to its owner when open is controlled', () => {
    const onOpenChange = vi.fn();
    draw(card({ open: false, onOpenChange }));
    expect(container.querySelector('[data-open="false"]')).not.toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('button')!.click());
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(container.querySelector('[data-open="false"]')).not.toBeNull();
  });
});
