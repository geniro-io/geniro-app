// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { PageHeader } from './page-header';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function mount(props: Parameters<typeof PageHeader>[0]): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<PageHeader {...props} />);
  });
  return container;
}

describe('PageHeader', () => {
  it('draws its parents before the title, separated by a chevron', () => {
    const host = mount({ title: 'Memory', parents: ['Settings'] });
    expect(host.querySelector('h2')?.textContent).toBe('Memory');
    expect(host.textContent).toBe('Settings›Memory');
  });

  it('draws the count after the title and nothing while it is not read', () => {
    const counted = mount({ title: 'Teams', count: 3 });
    expect(counted.querySelector('h2')?.textContent).toBe('Teams');
    expect(counted.textContent).toBe('Teams3');
    act(() => root?.unmount());
    container?.remove();
    const pending = mount({ title: 'Teams', count: null });
    expect(pending.textContent).toBe('Teams');
  });

  it('draws the actions at the right of the row', () => {
    const host = mount({
      title: 'Teams',
      actions: <button type="button">New team</button>,
    });
    const actions = host.querySelector('button')!.parentElement!;
    expect(actions.className).toContain('ml-auto');
    expect(actions.className).toContain('items-center');
  });
});
