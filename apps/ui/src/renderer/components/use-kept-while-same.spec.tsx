// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { useKeptEachWhileSame } from './use-kept-while-same';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Item = { id: string; label: string };

const idOf = (item: Item): string => item.id;
const sameLabel = (next: Item, kept: Item): boolean =>
  next.label === kept.label;

let root: Root | null = null;

const openRoot = mountRoots();

function renderKept(): {
  show: (items: readonly Item[]) => void;
  seen: () => readonly Item[];
} {
  let last: readonly Item[] = [];
  function Probe({ items }: { items: readonly Item[] }) {
    last = useKeptEachWhileSame(items, idOf, sameLabel);
    return null;
  }
  root = openRoot(document.createElement('div')).root;
  return {
    show: (items) => act(() => root!.render(<Probe items={items} />)),
    seen: () => last,
  };
}

describe('useKeptEachWhileSame', () => {
  it('keeps an unchanged item while another item of a rebuilt list changes', () => {
    const probe = renderKept();
    probe.show([
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ]);
    const [firstA, firstB] = probe.seen();

    const movedB = { id: 'b', label: 'B moved' };
    probe.show([{ id: 'a', label: 'A' }, movedB]);

    expect(probe.seen()[0]).toBe(firstA);
    expect(probe.seen()[1]).toBe(movedB);
    expect(probe.seen()[1]).not.toBe(firstB);
  });

  it('keeps the item under its id when the list is reordered or grows', () => {
    const probe = renderKept();
    probe.show([
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ]);
    const [firstA, firstB] = probe.seen();

    const added = { id: 'c', label: 'C' };
    probe.show([{ id: 'b', label: 'B' }, added, { id: 'a', label: 'A' }]);

    expect(probe.seen()).toEqual([firstB, added, firstA]);
    expect(probe.seen()[0]).toBe(firstB);
    expect(probe.seen()[2]).toBe(firstA);
  });

  it('forgets an item that left the list, so its return is a new identity', () => {
    const probe = renderKept();
    probe.show([{ id: 'a', label: 'A' }]);
    const firstA = probe.seen()[0];

    probe.show([]);
    const returned = { id: 'a', label: 'A' };
    probe.show([returned]);

    expect(probe.seen()[0]).toBe(returned);
    expect(probe.seen()[0]).not.toBe(firstA);
  });
});
