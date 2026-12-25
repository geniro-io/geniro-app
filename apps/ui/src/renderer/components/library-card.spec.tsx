// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { LibraryCard } from './library-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function mount(element: ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(<ul>{element}</ul>);
  });
  return container;
}

describe('LibraryCard', () => {
  it('opens the item from its press, named by its label', () => {
    const onOpen = vi.fn();
    const host = mount(
      <LibraryCard
        label="Open Dev Team"
        onOpen={onOpen}
        top={null}
        title="Dev Team"
        line="3 members"
      />,
    );
    const press = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Open Dev Team"]',
    )!;
    act(() => press.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('says what the item is for in at most two lines, the whole of it in the tooltip, and nothing for a blank one', () => {
    const about = 'Plans a change, builds it and reviews it. '.repeat(6).trim();
    const draw = (description: string): HTMLElement | null =>
      mount(
        <LibraryCard
          label="Open Dev Team"
          onOpen={() => undefined}
          top={null}
          title="Dev Team"
          description={description}
          line="3 members"
        />,
      ).querySelector<HTMLElement>('[data-slot="library-card-description"]');

    const shown = draw(about)!;
    expect(shown.textContent).toBe(about);
    expect(shown.title).toBe(about);
    expect(shown.className).toContain('line-clamp-2');
    expect(draw('  ')).toBeNull();
  });
});
