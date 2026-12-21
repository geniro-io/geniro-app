// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { RunsOnRow } from './runs-on-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function mount(withActions: boolean): HTMLElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <RunsOnRow
        slot="fallback"
        number={2}
        agent={<span>Claude</span>}
        model={<span data-testid="model">default model</span>}
        actions={
          withActions ? <button type="button">Remove</button> : undefined
        }
      />,
    );
  });
  return container.querySelector<HTMLElement>('[data-slot="fallback"]')!;
}

describe('RunsOnRow on a phone', () => {
  it('sizes the model by its content, so a narrow row wraps instead of cutting the chip', () => {
    const row = mount(true);
    const model = row.querySelector('[data-testid="model"]')!.parentElement!;

    expect(row.className).toContain('max-sm:flex-wrap');
    expect(model.className).toContain('flex-1');
    expect(model.className).toContain('max-sm:basis-auto');
  });

  it('keeps the row’s actions at the right edge when they wrap onto a line of their own', () => {
    const row = mount(true);
    const actions = row.querySelector('button')!.parentElement!;

    expect(actions.className).toContain('max-sm:ml-auto');
  });
});
