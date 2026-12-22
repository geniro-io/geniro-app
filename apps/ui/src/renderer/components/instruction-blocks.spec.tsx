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
    expect(container.querySelector('textarea')).not.toBeNull();
  });

  it('opens by itself when the block is still empty', () => {
    draw(card({ title: '', text: '' }));
    expect(container.querySelector('[data-open="true"]')).not.toBeNull();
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
