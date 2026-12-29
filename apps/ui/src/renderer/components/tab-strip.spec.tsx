// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TabStrip } from './tab-strip';

type Id = 'first' | 'second' | 'third';

const TABS = [
  { id: 'first', label: 'First' },
  { id: 'second', label: 'Second', count: '200+' },
  { id: 'third', label: 'Third' },
] as const;

const LEFT: Record<Id, number> = { first: 0, second: 120, third: 240 };

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function draw(value: Id): void {
  act(() => {
    root.render(
      <TabStrip<Id>
        label="Sections"
        idPrefix="sections"
        tabs={TABS}
        value={value}
        onSelect={() => undefined}
      />,
    );
  });
}

function laidOut(): HTMLElement {
  const strip = container.querySelector<HTMLElement>(
    '[data-slot="tab-strip"]',
  )!;
  Object.defineProperty(strip, 'clientWidth', {
    value: 200,
    configurable: true,
  });
  for (const id of Object.keys(LEFT) as Id[]) {
    const tab = container.querySelector<HTMLElement>(`#sections-tab-${id}`)!;
    Object.defineProperty(tab, 'offsetLeft', { value: LEFT[id] });
    Object.defineProperty(tab, 'offsetWidth', { value: 100 });
  }
  return strip;
}

describe('TabStrip', () => {
  it('scrolls a tab picked past the strip’s right edge into view, and back for one past its left', () => {
    draw('first');
    const strip = laidOut();

    draw('third');
    expect(strip.scrollLeft).toBe(140);

    draw('first');
    expect(strip.scrollLeft).toBe(0);
  });

  it('keeps the selected tab whole when the strip gets narrower', () => {
    let resize: (width: number) => void = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(answer: (entries: unknown[]) => void) {
          resize = (width) => answer([{ contentRect: { width, height: 40 } }]);
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    draw('first');
    const strip = laidOut();
    draw('third');
    expect(strip.scrollLeft).toBe(140);

    Object.defineProperty(strip, 'clientWidth', { value: 170 });
    act(() => resize(170));

    expect(strip.scrollLeft).toBe(170);
    vi.unstubAllGlobals();
  });

  it('scrolls a closable tab into view whole, its leading mark and × included', () => {
    const drawClosable = (value: Id): void => {
      act(() => {
        root.render(
          <TabStrip<Id>
            label="Sections"
            idPrefix="sections"
            tabs={TABS.map((tab) => ({ ...tab, leading: <span /> }))}
            value={value}
            onSelect={() => undefined}
            onClose={() => undefined}
          />,
        );
      });
    };
    drawClosable('first');
    const strip = laidOut();
    const items = container.querySelectorAll<HTMLElement>(
      '[role="tablist"] > [role="presentation"]',
    );
    expect(items).toHaveLength(3);
    items.forEach((item, index) => {
      Object.defineProperty(item, 'offsetLeft', { value: index * 140 });
      Object.defineProperty(item, 'offsetWidth', { value: 130 });
    });

    drawClosable('third');
    expect(strip.scrollLeft).toBe(210);
  });
});
