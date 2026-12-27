// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  formatGigabytes,
  formatMemory,
  formatShare,
  ShareStack,
} from './process-figures';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(node: React.ReactNode): HTMLDivElement {
  ({ root, container: host } = openRoot());
  act(() => root?.render(node));
  return host;
}

const openRoot = mountRoots();

describe('formatMemory', () => {
  it.each([
    [512 * 1024, '512 KB'],
    [5 * 1024 * 1024, '5.0 MB'],
    [3 * 1024 * 1024 * 1024, '3.0 GB'],
  ])('%d bytes reads %s', (bytes, text) => {
    expect(formatMemory(bytes)).toBe(text);
  });
});

describe('formatGigabytes', () => {
  it.each([
    [0, '0.0 GB'],
    [40 * 1024 * 1024, '<0.1 GB'],
    [937 * 1024 * 1024, '0.9 GB'],
    [1126 * 1024 * 1024, '1.1 GB'],
  ])('%d bytes keeps the unit: %s', (bytes, text) => {
    expect(formatGigabytes(bytes)).toBe(text);
  });
});

describe('formatShare', () => {
  it('says <1% for a part too small to round to one, never 0%', () => {
    expect(formatShare(0.004)).toBe('<1%');
    expect(formatShare(0)).toBe('0%');
    expect(formatShare(0.336)).toBe('34%');
  });
});

describe('ShareStack', () => {
  const segment = (key: string, value: number) => ({
    key,
    label: key,
    value,
    colorClass: 'bg-group-blue',
  });

  it('divides one bar by each part’s share of the whole, and says so', () => {
    const el = mount(
      <ShareStack
        label="Memory"
        segments={[segment('a', 300), segment('b', 100), segment('c', 0)]}
      />,
    );
    const widths = [
      ...el.querySelectorAll<HTMLElement>('[data-slot="share-segment"]'),
    ].map((part) => part.style.width);
    // An empty part draws nothing rather than a sliver it does not have.
    expect(widths).toEqual(['75%', '25%']);
    expect(
      el.querySelector('[data-slot="share-stack"]')?.getAttribute('aria-label'),
    ).toBe('Memory: a 75%, b 25%, c 0%');
  });
});
