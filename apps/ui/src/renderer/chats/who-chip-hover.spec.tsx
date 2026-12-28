// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aSavedAgent } from '../__fixtures__/saved-agents';
import { mountRoots } from '../__tests__/mount-into-document';
import { AgentIdentityContext } from '../agent-identity';
import type * as ChipModule from '../components/ui/chip';
import type * as PopoverModule from '../components/ui/popover';
import type * as RowModule from '../components/ui/row';
import { WhoChip } from './who-chip';

const renders = vi.hoisted(() => ({
  texts: [] as string[],
  popover: 0,
  chip: 0,
}));

vi.mock('../components/ui/row', async (importOriginal) => {
  const actual = await importOriginal<typeof RowModule>();
  return {
    ...actual,
    RowText: (props: React.ComponentProps<typeof actual.RowText>) => {
      if (typeof props.children === 'string') {
        renders.texts.push(props.children);
      }
      return <actual.RowText {...props} />;
    },
  };
});
vi.mock('../components/ui/popover', async (importOriginal) => {
  const actual = await importOriginal<typeof PopoverModule>();
  return {
    ...actual,
    Popover: (props: React.ComponentProps<typeof actual.Popover>) => {
      renders.popover += 1;
      return <actual.Popover {...props} />;
    },
  };
});
vi.mock('../components/ui/chip', async (importOriginal) => {
  const actual = await importOriginal<typeof ChipModule>();
  return {
    ...actual,
    chipVariants: (...args: Parameters<typeof actual.chipVariants>) => {
      renders.chip += 1;
      return actual.chipVariants(...args);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const AGENTS = Array.from({ length: 5 }, (_, index) =>
  aSavedAgent(`agent${index}`, {
    name: `Agent ${index}`,
    role: `Does thing ${index}`,
  }),
);

/** The list at the left, the details pane at the right of it, as a browser would lay them out. */
const PANE = new DOMRect(320, 0, 272, 500);

const openRoot = mountRoots();

function render(): HTMLDivElement {
  const { root, container } = openRoot();
  act(() => {
    root.render(
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        <WhoChip
          target="agent:agent0"
          agents={AGENTS}
          onTargetChange={() => {}}
          defaultOpen
        />
      </AgentIdentityContext.Provider>,
    );
  });
  return container;
}

const row = (el: HTMLElement, index: number): HTMLElement =>
  el.querySelector<HTMLElement>(
    `[data-slot="composer-panel-row"][data-key="agent:agent${index}"]`,
  )!;

const details = (el: HTMLElement): string =>
  el.querySelector('[data-slot="composer-panel-details"]')?.textContent ?? '';

function mouse(
  type: 'pointerover' | 'pointerout' | 'mouseover' | 'mouseout' | 'mousemove',
  target: Element,
  x: number,
  y: number,
  related: Element | null = null,
): void {
  const event = new MouseEvent(type, {
    bubbles: true,
    clientX: x,
    clientY: y,
    relatedTarget: related,
  });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  target.dispatchEvent(event);
}

/** The pointer comes into a row from outside the list. */
function enter(el: Element, x: number, y: number): void {
  act(() => {
    mouse('pointerover', el, x, y);
    mouse('mouseover', el, x, y);
    mouse('mousemove', el, x, y);
  });
}

/** The pointer crosses from one row or pane into another. */
function cross(from: Element, to: Element, x: number, y: number): void {
  act(() => {
    mouse('pointerover', to, x, y, from);
    mouse('pointerout', from, x, y, to);
    mouse('mouseout', from, x, y, to);
    mouse('mouseover', to, x, y, from);
    mouse('mousemove', to, x, y);
  });
}

const wait = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      return this.getAttribute('data-slot') === 'composer-panel-follow'
        ? PANE
        : new DOMRect();
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('WhoChip details on hover', () => {
  it('keeps the agent shown while the pointer crosses other rows on its way to the details', () => {
    const el = render();
    enter(row(el, 4), 40, 400);
    expect(details(el)).toContain('Does thing 4');

    cross(row(el, 4), row(el, 3), 90, 370);
    wait(100);
    for (const [from, to, x, y] of [
      [3, 2, 150, 320],
      [2, 1, 210, 270],
      [1, 0, 280, 220],
    ] as const) {
      cross(row(el, from), row(el, to), x, y);
      wait(100);
      expect(details(el)).toContain('Does thing 4');
    }
    cross(
      row(el, 0),
      el.querySelector('[data-slot="composer-panel-follow"]')!,
      340,
      200,
    );
    wait(1000);
    expect(details(el)).toContain('Does thing 4');
  });

  it('shows the row the pointer stops on, and the one it turns away to at once', () => {
    const el = render();
    enter(row(el, 4), 40, 400);
    cross(row(el, 4), row(el, 3), 90, 370);
    expect(details(el)).toContain('Does thing 4');
    wait(200);
    expect(details(el)).toContain('Does thing 3');

    cross(row(el, 3), row(el, 2), 40, 300);
    act(() => {
      mouse('mousemove', row(el, 2), 40, 280);
    });
    expect(details(el)).toContain('Does thing 2');
  });

  it('redraws the details alone on a hover, never the list, the popover or the chip', () => {
    const el = render();
    enter(row(el, 1), 40, 100);
    renders.texts.length = 0;
    renders.popover = 0;
    renders.chip = 0;

    cross(row(el, 1), row(el, 2), 40, 140);
    act(() => {
      mouse('mousemove', row(el, 2), 40, 165);
    });
    expect(details(el)).toContain('Does thing 2');

    expect(renders.popover).toBe(0);
    expect(renders.chip).toBe(0);
    const redrawn = renders.texts.filter((text) => /^Agent \d$/.test(text));
    expect(redrawn.length).toBeLessThanOrEqual(3);
  });
});
