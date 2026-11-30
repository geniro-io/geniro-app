// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { PAGE_BODY_SCROLL, PageHeader } from './page-header';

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

function mount(
  props: Omit<Parameters<typeof PageHeader>[0], 'column'>,
  column = 'mx-auto max-w-[880px] px-4 sm:px-6',
): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<PageHeader {...props} column={column} />);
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

  it("lays its row on the page's content column, inside a band that spans the page", () => {
    const host = mount(
      { title: 'Teams' },
      'mx-auto max-w-[880px] px-4 sm:px-6',
    );
    const band = host.querySelector('header')!;
    const row = host.querySelector('h2')!.parentElement!;
    expect(row.parentElement).toBe(band);
    expect(row.className.split(' ')).toEqual(
      expect.arrayContaining(['mx-auto', 'max-w-[880px]', 'px-4', 'sm:px-6']),
    );
    expect(band.className).not.toContain('max-w-');
  });

  it('draws the phone band as a 52px row with no hairline and a phone-sized title', () => {
    const host = mount({ title: 'Teams' });
    const band = host.querySelector('header')!;
    const title = host.querySelector('h2')!;

    expect(band.className.split(' ')).toEqual(
      expect.arrayContaining(['max-sm:h-[52px]', 'max-sm:border-b-0']),
    );
    expect(title.className.split(' ')).toContain('max-sm:type-phone-title');
  });

  it('reserves the same scrollbar gutter as the scroll pane under it', () => {
    const host = mount({ title: 'Teams' });
    const band = host.querySelector('header')!;
    expect(band.className.split(' ')).toEqual(
      expect.arrayContaining(['overflow-hidden', '[scrollbar-gutter:stable]']),
    );
    expect(PAGE_BODY_SCROLL.split(' ')).toEqual(
      expect.arrayContaining(['overflow-y-auto', '[scrollbar-gutter:stable]']),
    );
  });
});
