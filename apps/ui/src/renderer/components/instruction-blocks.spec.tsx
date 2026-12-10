// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  InstructionBlockCard,
  InstructionBlockList,
} from './instruction-blocks';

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

function pressByText(label: string): void {
  const button = [...container.querySelectorAll('button')].find(
    (entry) => entry.textContent?.trim() === label,
  );
  if (button === undefined) {
    throw new Error(`no button ${label}`);
  }
  act(() => button.click());
}

describe('InstructionBlockCard', () => {
  it('shows a shut block as one row with its first line and its size, and no text field', () => {
    draw(
      card({
        size: { chars: 40, approxTokens: 10 },
        summary: <span>Everyone</span>,
      }),
    );
    const row = container.querySelector('[data-slot="block-card"]');
    expect(row?.getAttribute('data-open')).toBe('false');
    expect(
      row
        ?.querySelector('[data-slot="fold-chevron"]')
        ?.getAttribute('data-state'),
    ).toBe('closed');
    expect(row?.textContent).toContain('Build');
    expect(row?.textContent).toContain('Use pnpm only.');
    expect(row?.textContent).toContain('Everyone');
    expect(row?.querySelector('[data-slot="block-tokens"]')?.textContent).toBe(
      '~10',
    );
    expect(container.querySelector('textarea')).toBeNull();
  });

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

  it('shuts again from the open block’s own press', () => {
    draw(card());
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[aria-expanded="false"]')!
        .click(),
    );
    expect(
      container
        .querySelector(
          'button[aria-label="Shut block"] [data-slot="fold-chevron"]',
        )
        ?.getAttribute('data-state'),
    ).toBe('open');
    act(() =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Shut block"]')!
        .click(),
    );
    expect(container.querySelector('[data-open="false"]')).not.toBeNull();
    expect(container.querySelector('textarea')).toBeNull();
  });

  it('opens by itself when the block is still empty', () => {
    draw(card({ title: '', text: '' }));
    expect(container.querySelector('[data-open="true"]')).not.toBeNull();
  });

  it('says what carries an open block after its size, and deletes it through Delete block', () => {
    const onRemove = vi.fn();
    draw(
      card({
        defaultOpen: true,
        size: { chars: 40, approxTokens: 10 },
        carriedBy: 'carried by 4 members',
        onRemove,
      }),
    );
    expect(
      container.querySelector('[data-slot="block-footnote"]')?.textContent,
    ).toBe('~10 tokens · carried by 4 members');
    pressByText('Delete block');
    expect(onRemove).toHaveBeenCalledTimes(1);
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

describe('InstructionBlockList', () => {
  it('draws its line when there are no blocks, and the add button when blocks can be added', () => {
    const onAdd = vi.fn();
    act(() => {
      root.render(
        <InstructionBlockList
          empty
          emptyLabel="No instructions yet."
          onAdd={onAdd}>
          {null}
        </InstructionBlockList>,
      );
    });
    expect(container.textContent).toContain('No instructions yet.');
    act(() => {
      [...container.querySelectorAll('button')]
        .find((button) =>
          button.textContent?.includes('Add instruction block'),
        )!
        .click();
    });
    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});
