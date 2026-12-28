// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { KpiTile } from './kpi-tile';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(element);
  });
  return container;
}

const openRoot = mountRoots();

describe('KpiTile hero', () => {
  it('is a button that reports its pick as pressed and as a tone, never a ring', () => {
    const onSelect = vi.fn();
    const el = render(
      <KpiTile
        layout="hero"
        caption="Spent"
        value="$1.00"
        sub="$1.00 a day"
        selected
        onSelect={onSelect}
      />,
    );
    const tile = el.querySelector<HTMLButtonElement>(
      'button[data-slot="kpi-tile"]',
    )!;
    expect(tile.getAttribute('aria-pressed')).toBe('true');
    expect(tile.className).toContain('bg-accent');
    expect(tile.className).not.toContain('ring');
    act(() => {
      tile.click();
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('reads a figure nothing measured as a dash with its reason, not a zero', () => {
    const el = render(
      <KpiTile
        layout="hero"
        caption="Spent"
        value={null}
        sub="$0 a day"
        reason="cursor reported no cost"
      />,
    );
    expect(el.textContent).toContain('—');
    expect(el.querySelector('[data-slot="kpi-reason"]')?.textContent).toBe(
      'cursor reported no cost',
    );
    expect(el.querySelector('[data-slot="kpi-sub"]')).toBeNull();
  });

  it('keeps its "?" outside the tile’s own button, so a press on it picks nothing', () => {
    const onSelect = vi.fn();
    const el = render(
      <KpiTile
        layout="hero"
        caption="Chats"
        value="3"
        help={<button type="button" aria-label="About Chats" />}
        onSelect={onSelect}
      />,
    );
    const help = el.querySelector<HTMLButtonElement>(
      'button[aria-label="About Chats"]',
    )!;
    expect(help.closest('[data-slot="kpi-tile"]')).toBeNull();
    act(() => {
      help.click();
    });
    expect(onSelect).not.toHaveBeenCalled();
  });
});
