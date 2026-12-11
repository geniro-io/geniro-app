// @vitest-environment jsdom
import { UsersRound } from 'lucide-react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
  Object.defineProperty(strip, 'clientWidth', { value: 200 });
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

  it('draws a closable tab’s × inside the pill that wears the selected tone', () => {
    act(() => {
      root.render(
        <TabStrip<Id>
          label="Sections"
          idPrefix="sections"
          tabs={TABS}
          value="second"
          onSelect={() => undefined}
          onClose={() => undefined}
        />,
      );
    });

    const pills = container.querySelectorAll('[data-slot="tab-pill"]');
    expect(pills).toHaveLength(3);
    const selected = container.querySelector('#sections-tab-second')!;
    const pill = selected.closest('[data-slot="tab-pill"]')!;
    expect(pill.className.split(/\s+/)).toContain('bg-accent');
    expect(pill.querySelector('[data-slot="tab-close"]')).not.toBeNull();
    expect(selected.className.split(/\s+/)).not.toContain('bg-accent');
    const other = container
      .querySelector('#sections-tab-first')!
      .closest('[data-slot="tab-pill"]')!;
    expect(other.className.split(/\s+/)).not.toContain('bg-accent');
  });

  it('draws a tab’s dot inside the tab before its label, with its own tooltip', () => {
    act(() => {
      root.render(
        <TabStrip<Id>
          label="Sections"
          idPrefix="sections"
          tabs={[
            { id: 'first', label: 'First' },
            {
              id: 'second',
              label: 'Second',
              title: 'Second, in full',
              dot: <i data-testid="dot" />,
            },
          ]}
          value="first"
          onSelect={() => undefined}
        />,
      );
    });

    const tab = container.querySelector<HTMLElement>('#sections-tab-second')!;
    expect(tab.firstElementChild?.getAttribute('data-testid')).toBe('dot');
    expect(tab.title).toBe('Second, in full');
  });

  it('draws a tab’s mark inside the tab, after its label and count', () => {
    act(() => {
      root.render(
        <TabStrip<Id>
          label="Sections"
          idPrefix="sections"
          tabs={[
            { id: 'first', label: 'First' },
            {
              id: 'second',
              label: 'Second',
              count: 2,
              mark: <i data-testid="mark" />,
            },
          ]}
          value="first"
          onSelect={() => undefined}
        />,
      );
    });

    const tab = container.querySelector('#sections-tab-second')!;
    expect(tab.lastElementChild?.getAttribute('data-testid')).toBe('mark');
  });

  it('draws a count given as text after the label', () => {
    draw('first');

    expect(container.querySelector('#sections-tab-second')?.textContent).toBe(
      'Second200+',
    );
  });

  it('draws a tab’s icon before its label', () => {
    act(() => {
      root.render(
        <TabStrip<Id>
          label="Sections"
          idPrefix="sections"
          tabs={[
            { id: 'first', label: 'First', icon: UsersRound },
            { id: 'second', label: 'Second' },
          ]}
          value="first"
          onSelect={() => undefined}
        />,
      );
    });
    const first = container.querySelector<HTMLElement>(
      '[role="tab"]#sections-tab-first',
    )!;
    const second = container.querySelector<HTMLElement>(
      '[role="tab"]#sections-tab-second',
    )!;

    expect(first.querySelector('[data-slot="tab-icon"]')).not.toBeNull();
    expect(first.firstElementChild?.getAttribute('data-slot')).toBe('tab-icon');
    expect(second.querySelector('[data-slot="tab-icon"]')).toBeNull();
  });
});

describe('TabStrip · focus ring', () => {
  it('draws the focus ring inside each tab, where the scrolling strip cannot clip it', () => {
    draw('first');
    const tabs = [...container.querySelectorAll<HTMLElement>('[role="tab"]')];

    expect(tabs).toHaveLength(TABS.length);
    for (const tab of tabs) {
      expect(tab.classList.contains('focus-outline-inset')).toBe(true);
      expect(tab.classList.contains('focus-outline')).toBe(false);
    }
  });
});
