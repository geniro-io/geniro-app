// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BlockPendingLine,
  BlockRequest,
  BlockResult,
  BlockShell,
  BlockStateMark,
  type BlockStatus,
  BlockToolFooter,
  RUN_STATUS_OF,
  SectionLabel,
  WORK_ROW_BODY_CLASS,
  WorkRow,
} from './block-shell';
import { RunStatusGlyph } from './thread-row-parts';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function toggle(): HTMLButtonElement | null {
  return container.querySelector('button[aria-expanded]');
}

describe('BlockShell', () => {
  it('starts CLOSED when collapsible, and opens on click', () => {
    // A collapsible block is an aside the reader opens deliberately, so it
    // starts shut — `defaultOpen` is the one thing that can make it START open,
    // and a press outranks both, which is the second half of this case.
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Sub-agent"
          eyebrowIcon={<span />}
          title={<span>code-reviewer</span>}
          status="done"
          collapsible
          toggleLabel="Show the sub-agent's conversation">
          <p>inner thread</p>
        </BlockShell>,
      ),
    );

    const button = toggle();
    expect(button?.getAttribute('aria-expanded')).toBe('false');
    // Closed: the identity line and status still read, the thread does not.
    expect(container.textContent).toContain('code-reviewer');
    expect(container.textContent).toContain('completed');
    expect(container.textContent).not.toContain('inner thread');
    // And a settled block reads as the CHECK, not as a pill: it is the
    // common case, so a green chip on every one of them was the loudest thing
    // in a run of asides. The word survives for a screen reader only, which is
    // why the assertion above cannot tell the two apart and this one can.
    expect(
      container.querySelector('[data-slot="block-state"][data-state="done"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-slot="block-status-badge"]'),
    ).toBeNull();

    act(() => {
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('inner thread');
  });

  it('opens a block already on screen when defaultOpen turns true', () => {
    // The reason `open` is DERIVED rather than seeded into `useState`, which
    // reads its argument only at mount. A render card streams in after the
    // delegate's block is already drawn, so a seeded block would stay shut on
    // exactly the delegate whose report the prop exists to reveal.
    //
    // Pinned HERE rather than through `SubagentBlock`: both of its cases render
    // their card in the first render of a fresh root, so neither ever changes
    // `defaultOpen` after mount — the branch was described in a comment and
    // entered by nothing.
    const shell = (defaultOpen: boolean): React.JSX.Element => (
      <BlockShell
        eyebrow="Sub-agent"
        eyebrowIcon={<span />}
        title={<span>code-reviewer</span>}
        status="done"
        collapsible
        defaultOpen={defaultOpen}
        toggleLabel="Show the sub-agent's conversation">
        <p>inner thread</p>
      </BlockShell>
    );

    act(() => root.render(shell(false)));
    expect(toggle()?.getAttribute('aria-expanded')).toBe('false');

    // The SAME root — a re-render, not a remount.
    act(() => root.render(shell(true)));

    expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('inner thread');
  });

});

describe('the clamped panel', () => {
  /** A prompt long enough that the panel clamps it. */
  const LONG = Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n');

  /** The clamped box itself — the one carrying the max-height. */
  function clamp(): HTMLElement | null {
    return container.querySelector('div[style*="max-height"]');
  }

  it('truncates WITHOUT becoming a scroll container', () => {
    // The reported bug, and the reason this is asserted on the class rather
    // than on behaviour: `overflow: hidden` truncates AND makes the box
    // scrollable — invisibly, with no scrollbar and no gesture that scrolls it
    // back. Anything bringing a descendant into view then shifts the content up
    // for good, so the clamp cuts through the middle of its FIRST line. It is
    // reproducible: `Dialog` focuses the first focusable child on open, and for
    // a request panel leading with a fenced block that child is the fence's
    // Copy button INSIDE this box. jsdom implements neither scrolling nor
    // overflow, so the browser half was probe-confirmed instead (`scrollTop =
    // 40` sticks under `hidden`, is refused under `clip`) and what is pinned
    // here is the one thing this component decides: which of the two it asks
    // for.
    act(() => root.render(<BlockRequest label="Task" text={LONG} />));
    const box = clamp();
    expect(box).not.toBeNull();
    expect(box?.className).toContain('overflow-clip');
    expect(box?.className).not.toContain('overflow-hidden');
  });
});

describe('BlockToolFooter on a narrow card', () => {
  // jsdom computes no layout, so the wrap itself is unobservable here; the
  // CLASSES are the whole mechanism. Reported on a phone as `4453 tools`
  // broken across two lines while the context reading ran off the card.
  it('wraps whole figures to a new line rather than breaking one', () => {
    act(() =>
      root.render(
        <BlockToolFooter
          count={4453}
          tokens={162_900}
          costUsd={1.5}
          action={<button type="button">Message Engineer</button>}
        />,
      ),
    );
    const footer = container.querySelector('[data-slot="block-footer"]')!;
    expect(footer.className.split(/\s+/)).toContain('flex-wrap');
    for (const slot of [
      'block-footer-count',
      'block-footer-tokens',
      'block-footer-cost',
    ]) {
      const figure = container.querySelector(`[data-slot="${slot}"]`)!;
      expect(figure.className.split(/\s+/)).toContain('whitespace-nowrap');
    }
    expect(
      container.querySelector('[data-slot="block-footer-count"]')!.textContent,
    ).toBe('4453 tools');
  });
});

describe('BlockShell jump to end', () => {
  function jump(): HTMLButtonElement | null {
    return container.querySelector('[data-slot="block-jump-to-end"]');
  }

  /** An open collapsible shell inside a scroller whose geometry is stubbed. */
  function renderInScroller(blockBottom: number): HTMLDivElement {
    act(() =>
      root.render(
        <div data-testid="scroller" style={{ overflowY: 'auto' }}>
          <BlockShell
            eyebrow="Agent communication"
            eyebrowIcon={<span />}
            title={<span>Engineer</span>}
            status="running"
            collapsible
            defaultOpen
            toggleLabel="Show the call">
            <p>a long sub-turn</p>
          </BlockShell>
        </div>,
      ),
    );
    const scroller = container.querySelector<HTMLDivElement>(
      '[data-testid="scroller"]',
    )!;
    // jsdom lays nothing out, so the scroller is made to scroll and both
    // boxes are given the positions a real long card would have.
    Object.defineProperty(scroller, 'scrollHeight', { value: 20_000 });
    Object.defineProperty(scroller, 'clientHeight', { value: 600 });
    scroller.getBoundingClientRect = () => ({ top: 0, bottom: 600 }) as DOMRect;
    const shell = container.querySelector<HTMLElement>(
      '[data-role="block-shell"]',
    )!;
    shell.getBoundingClientRect = () =>
      ({ top: -200, bottom: blockBottom }) as DOMRect;
    scroller.scrollTop = 1_000;
    return scroller;
  }

  it('is offered on an OPEN fold only — never shut, never on a plain card', () => {
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Sub-agent"
          eyebrowIcon={<span />}
          title={<span>code-reviewer</span>}
          status="done"
          collapsible
          toggleLabel="Show the sub-agent's conversation">
          <p>inner thread</p>
        </BlockShell>,
      ),
    );
    expect(jump()).toBeNull();
    act(() => toggle()?.click());
    expect(jump()).not.toBeNull();
    // WORDED: an icon alone was read as a download button.
    expect(jump()?.textContent).toBe('Jump to end');
    // Beside the disclosure, never nested in it.
    expect(toggle()?.contains(jump())).toBe(false);

    act(() =>
      root.render(
        <BlockShell
          eyebrow="Agent communication"
          eyebrowIcon={<span />}
          title={<span>poet</span>}
          status="running">
          <p>the sub-turn</p>
        </BlockShell>,
      ),
    );
    expect(jump()).toBeNull();
  });

  it('brings the bottom of the card to the bottom of the scroller', () => {
    const scroller = renderInScroller(5_000);
    act(() => jump()?.click());
    // 4,400px of card below the viewport, plus the 8px breathing room.
    expect(scroller.scrollTop).toBe(1_000 + 4_400 + 8);
  });

  it('leaves the scroll alone when the card’s end is already on screen', () => {
    const scroller = renderInScroller(400);
    act(() => jump()?.click());
    expect(scroller.scrollTop).toBe(1_000);
  });
});

describe('BlockShell — a narrow header', () => {
  it('keeps the counts whole so the title is what truncates, and folds Jump to end to its glyph on a phone', () => {
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Script"
          eyebrowIcon={<span />}
          title="Read nine descriptions"
          meta="read 9 descriptions · 0.9s"
          status="done"
          collapsible
          toggleLabel="Script"
          defaultOpen>
          <p>body</p>
        </BlockShell>,
      ),
    );

    const meta = container.querySelector('[data-slot="block-meta"]');
    expect(meta?.textContent).toBe('read 9 descriptions · 0.9s');
    expect(meta?.className).toContain('shrink-0');
    expect(meta?.className).not.toContain('truncate');
    expect(
      container.querySelector('[data-slot="row-text"]')?.className,
    ).toContain('truncate');

    const jump = container.querySelector('[data-slot="block-jump-to-end"]');
    expect(jump?.getAttribute('title')).toBeTruthy();
    expect(jump?.querySelector('.compact\\:sr-only')?.textContent).toBe(
      'Jump to end',
    );
  });
});

describe('WorkRow', () => {
  function renderRow(
    props: Partial<React.ComponentProps<typeof WorkRow>>,
  ): void {
    act(() =>
      root.render(
        <WorkRow
          title="Writer"
          fold={{
            toggleLabel: 'Show the call',
            open: true,
            onToggle: vi.fn(),
            onCollapse: vi.fn(),
            rootRef: { current: null },
          }}
          {...props}>
          <p>inner</p>
        </WorkRow>,
      ),
    );
  }
  const slot = (name: string): Element | null =>
    container.querySelector(`[data-slot="${name}"]`);

  it('draws figures beside the state, outside the toggle, with a phone line break after them', () => {
    renderRow({ figures: <span>1m 02s</span>, state: <span>done</span> });

    const figures = slot('work-row-figures');
    expect(figures?.textContent).toBe('1m 02s');
    expect(figures?.className).toContain('compact:order-3');
    expect(figures?.classList.contains('roomy:self-start')).toBe(true);
    expect(slot('work-row-toggle')?.contains(figures ?? null)).toBe(false);
    const header = slot('work-row-header')!;
    const lineBreak = header.querySelector(
      ':scope > [data-slot="phone-line-break"]',
    );
    expect(lineBreak).toBe(header.lastElementChild);
    expect(
      figures!.compareDocumentPosition(lineBreak!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(lineBreak?.className).toContain('hidden');
    expect(lineBreak?.className).toContain('compact:block');
    expect(lineBreak?.className).toContain('compact:basis-full');
    expect(lineBreak?.className).toContain('compact:order-2');
  });

  it('opens a folded row from a press on its figures or its state, not only its title', () => {
    const onToggle = vi.fn();
    renderRow({
      figures: <span data-slot="probe-figures">1m 02s</span>,
      state: <span data-slot="probe-state">done</span>,
      fold: {
        toggleLabel: 'Show the call',
        open: false,
        onToggle,
        onCollapse: vi.fn(),
        rootRef: { current: null },
      },
    });

    slot('probe-figures')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    slot('probe-state')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it('keeps a control of the header to its own press, without opening the row', () => {
    const onToggle = vi.fn();
    const onPress = vi.fn();
    renderRow({
      figures: (
        <button type="button" data-slot="probe-control" onClick={onPress}>
          3 tasks
        </button>
      ),
      fold: {
        toggleLabel: 'Show the call',
        open: false,
        onToggle,
        onCollapse: vi.fn(),
        rootRef: { current: null },
      },
    });

    slot('probe-control')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });
});

describe('BlockShell figures', () => {
  function renderShell(figures?: React.ReactNode): void {
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Team"
          eyebrowIcon={<span />}
          title="Team activity"
          status="done"
          figures={figures}>
          <p>body</p>
        </BlockShell>,
      ),
    );
  }

  it('draws figures in the header aside, then a phone line break, and lets the header wrap', () => {
    renderShell(<span>total</span>);

    const figures = container.querySelector('[data-slot="block-figures"]');
    expect(figures?.textContent).toBe('total');
    const header = container.querySelector('[data-slot="block-header"]')!;
    expect(header.contains(figures)).toBe(true);
    expect(header.className).toContain('compact:flex-wrap');
    const lineBreak = header.querySelector(
      ':scope > [data-slot="phone-line-break"]',
    );
    expect(lineBreak).not.toBeNull();
    expect(lineBreak?.className).toContain('compact:basis-full');
  });

});
