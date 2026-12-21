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

describe('BlockShell column fit', () => {
  function renderShell(fitsColumn: boolean): HTMLElement {
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Team"
          eyebrowIcon={<span />}
          title="Team activity"
          fitsColumn={fitsColumn}>
          <p>body</p>
        </BlockShell>,
      ),
    );
    return container.querySelector('[data-role="block-shell"]')!;
  }

  it('is the block container its compact, roomy and tight classes measure', () => {
    const shell = renderShell(true);
    expect(shell.classList).toContain('@container/work-block');
    expect(shell.getAttribute('data-fits-column')).toBe('');
  });

  it('is no container unless the block asks for its column to be judged', () => {
    const shell = renderShell(false);
    expect(shell.className).not.toContain('@container');
    expect(shell.hasAttribute('data-fits-column')).toBe(false);
  });
});

describe('BlockShell', () => {
  it('renders no disclosure control when it is not collapsible, and shows the body', () => {
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Agent communication"
          eyebrowIcon={<span />}
          title={<span>Orchestrator → Poet</span>}
          status="running">
          <p>inner thread</p>
        </BlockShell>,
      ),
    );

    expect(container.textContent).toContain('Agent communication');
    expect(container.textContent).toContain('Orchestrator → Poet');
    expect(container.textContent).toContain('inner thread');
    expect(toggle()).toBeNull();
  });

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

  it('puts a header action BESIDE the disclosure, never inside it', () => {
    // Interactive content nested in a <button> is invalid HTML whatever role
    // it carries, and a control there also swallows presses meant for the
    // toggle. Both halves are asserted: the action is outside the button, and
    // pressing it does not open the block.
    const pressed: string[] = [];
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Sub-agent"
          eyebrowIcon={<span />}
          title={<span>code-reviewer</span>}
          status="done"
          collapsible
          toggleLabel="Show the sub-agent's conversation"
          headerAction={
            <button
              type="button"
              aria-label="Open in a panel"
              onClick={() => pressed.push('action')}
            />
          }>
          <p>inner thread</p>
        </BlockShell>,
      ),
    );

    const action = container.querySelector('[aria-label="Open in a panel"]');
    expect(action).not.toBeNull();
    expect(toggle()?.contains(action)).toBe(false);

    act(() => {
      action?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(pressed).toEqual(['action']);
    expect(toggle()?.getAttribute('aria-expanded')).toBe('false');
    expect(container.textContent).not.toContain('inner thread');
  });

  it('spins only while running', () => {
    const shell = (status: 'running' | 'done'): React.JSX.Element => (
      <BlockShell
        eyebrow="Sub-agent"
        eyebrowIcon={<span />}
        title={<span>code-reviewer</span>}
        status={status}
        collapsible
        toggleLabel="Show the sub-agent's conversation">
        <p>inner thread</p>
      </BlockShell>
    );

    act(() => root.render(shell('running')));
    expect(container.querySelector('.spinner-frames')).not.toBeNull();
    expect(container.textContent).toContain('running');
    // One mark, not two: a spinner BESIDE a `running` pill said it twice.
    expect(
      container.querySelector('[data-slot="block-status-badge"]'),
    ).toBeNull();

    act(() => root.render(shell('done')));
    expect(container.querySelector('.spinner-frames')).toBeNull();
  });

  it('keeps the WORD for the two statuses a glyph cannot carry', () => {
    // The pill did not go away, it narrowed to where it earns its ink: a
    // failed or abandoned block is what a reader scans a long transcript for,
    // and a red or grey glyph among a column of green checks is not enough to
    // stop on.
    //
    // A failure says the run's word; a stop says "stopped", the word the
    // agents panel uses for the same call. Both are glyphs on the row, the word
    // kept for a screen reader.
    const word: Record<string, string> = {
      error: 'failed',
      stopped: 'stopped',
    };
    for (const status of ['error', 'stopped'] as const) {
      act(() =>
        root.render(
          <BlockShell
            eyebrow="Sub-agent"
            eyebrowIcon={<span />}
            title={<span>code-reviewer</span>}
            status={status}
            collapsible
            toggleLabel="Show the sub-agent's conversation">
            <p>inner thread</p>
          </BlockShell>,
        ),
      );
      expect(
        container.querySelector('[data-slot="block-status-badge"]'),
      ).toBeNull();
      const mark = container.querySelector(
        `[data-slot="block-state"][data-state="${status}"]`,
      );
      expect(mark?.textContent).toBe(word[status]);
    }
  });

  it('draws each state with the thread list’s own glyph, a waiting call included', () => {
    for (const status of [
      'running',
      'waiting',
      'done',
      'error',
      'stopped',
    ] as const) {
      act(() => root.render(<BlockStateMark status={status} />));
      const mark = container.querySelector(
        '[data-slot="block-state"] [data-status]',
      );
      act(() => root.render(<RunStatusGlyph status={RUN_STATUS_OF[status]} />));
      const listGlyph = container.querySelector('[data-status]');
      expect(mark?.getAttribute('class')).toBe(
        listGlyph?.getAttribute('class'),
      );
      expect(mark?.getAttribute('data-status')).toBe(RUN_STATUS_OF[status]);
    }
    act(() => root.render(<BlockStateMark status="waiting" />));
    expect(container.querySelector('svg.lucide-pause')).toBeNull();
    expect(container.querySelector('svg.lucide-timer')).not.toBeNull();
  });

  it('states the KIND of aside on the header, never as a line above the card', () => {
    // The eyebrow line is what made a delegate read as its own message in the
    // flow: an icon and a word sitting outside the card, so two stacked
    // delegates were four things on screen. It is a glyph on the header now,
    // with the word left for a screen reader — so the label is still in the
    // page and must be found INSIDE the card, never before it.
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Sub-agent"
          eyebrowIcon={<span data-testid="kind-glyph" />}
          title={<span>code-reviewer</span>}
          status="done"
          collapsible
          toggleLabel="Show the sub-agent's conversation">
          <p>inner thread</p>
        </BlockShell>,
      ),
    );

    const shell = container.querySelector('[data-role="block-shell"]');
    const header = shell?.querySelector('[data-slot="block-header"]');
    expect(header?.textContent).toContain('Sub-agent');
    expect(header?.querySelector('[data-testid="kind-glyph"]')).not.toBeNull();
    expect(shell?.firstElementChild).toBe(header);
  });
});

describe('BlockPendingLine', () => {
  // Pinned on the Spinner primitive's own marker (`data-slot="spinner"`).
  it('carries a spinner beside the text, by default', () => {
    act(() =>
      root.render(
        <BlockPendingLine>Engineer is running Bash</BlockPendingLine>,
      ),
    );
    expect(container.textContent).toContain('Engineer is running Bash');
    expect(container.querySelector('[data-slot="spinner"]')).not.toBeNull();
  });

  it('drops the spinner when the line is told not to pulse', () => {
    act(() =>
      root.render(
        <BlockPendingLine pulse={false}>
          Engineer is running Bash
        </BlockPendingLine>,
      ),
    );
    expect(container.querySelector('[data-slot="spinner"]')).toBeNull();
  });

  it('keeps the clamp classes on the TEXT the spinner sits beside', () => {
    act(() =>
      root.render(<BlockPendingLine clamp="one">a long line</BlockPendingLine>),
    );
    const line = container.querySelector('[data-slot="block-pending"]');
    expect(line?.className).toContain('truncate');
  });
});

describe('BlockRequest / BlockResult tints', () => {
  /** The tinted panel each of them wraps its text in. */
  function panelClasses(node: React.JSX.Element): string {
    act(() => root.render(node));
    const panel = container.querySelector('div > div[class*="rounded-lg"]');
    return panel?.className ?? '';
  }

  it('gives the request panel a tint of its own, not the card’s own beige', () => {
    // `primary/5` was 5% of a brown already close to the cream background: the
    // panel came out the same colour as the card holding it, so "what this was
    // asked to do" read as one more paragraph of the surrounding block. It is
    // the FIRST thing in every enclosure and the one panel that has to be
    // separable at a glance.
    const request = panelClasses(<BlockRequest label="Task" text="do it" />);
    expect(request).not.toContain('bg-primary/5');
    expect(request).toContain('bg-secondary/20');
  });

  it('keeps the two panels DISTINGUISHABLE, which is what the pair means', () => {
    // The real promise, and the one a future retint must not break: a reader
    // tells the ask from the answer by colour. Asserting they merely differ
    // would pass with both set to the same near-invisible wash, so each is also
    // pinned to its own token family.
    const request = panelClasses(<BlockRequest label="Task" text="do it" />);
    const result = panelClasses(
      <BlockResult label="Result" text="done" status="done" />,
    );

    expect(request).not.toBe(result);
    expect(request).toContain('secondary');
    expect(result).toContain('success');
  });

  it('frames a result as a success only for work that succeeded', () => {
    const frameOf = (status: BlockStatus): string =>
      panelClasses(<BlockResult label="Result" text="x" status={status} />);

    expect(frameOf('error')).toContain('destructive');
    expect(frameOf('error')).not.toContain('success');
    for (const status of ['stopped', 'running', 'untracked'] as const) {
      expect(frameOf(status)).not.toContain('success');
      expect(frameOf(status)).not.toContain('destructive');
    }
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

  it('drops the clamp entirely once expanded, rather than clipping a taller box', () => {
    act(() => root.render(<BlockRequest label="Task" text={LONG} />));
    const more = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Show more'),
    );
    act(() => {
      more?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(clamp()).toBeNull();
  });
});

describe('BlockShell header hover surface', () => {
  /** The header row and the disclosure inside it. */
  function header(): { row: Element; button: Element | null } {
    const row = container.querySelector('[data-slot="block-header"]');
    if (row === null) {
      throw new Error('expected a header row');
    }
    return { row, button: row.querySelector('button[aria-expanded]') };
  }

  it('puts the hover fill on the ROW, never on the disclosure inside it', () => {
    // Measured on a live block before this: the button's own hover filled
    // x=0..858 of an 888px row, leaving the 30px the header action occupies at
    // the row's untouched tone — two colours in one row, which is why the expand
    // control read as a separate cell notched into the card's corner. Moving the
    // fill up to the row is what makes it one surface, so the assertion is about
    // WHERE the class lives.
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Sub-agent"
          eyebrowIcon={<span />}
          title={<span>code-reviewer</span>}
          status="done"
          collapsible
          toggleLabel="Show the sub-agent's conversation"
          headerAction={<button type="button">open</button>}>
          <p>inner thread</p>
        </BlockShell>,
      ),
    );
    const { row, button } = header();

    // The FAMILY, not the alpha: which token carries the hover is the promise
    // (see below), while `/70` vs `/60` is a designer's dial and pinning it
    // would fail a tone tweak that keeps every claim here true.
    expect(row.className).toMatch(/hover:bg-accent/);
    expect(button?.className ?? '').not.toMatch(/hover:bg-/);
  });

  it('offers no hover affordance on a header that is not a disclosure', () => {
    // A call block's header does not open anything — highlighting it on hover
    // promises a press that does nothing.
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
    const { row, button } = header();

    expect(button).toBeNull();
    expect(row.className).not.toMatch(/hover:bg-/);
  });
});

describe('SectionLabel', () => {
  it('imposes its OWN type size on a button inside it', () => {
    // jsdom computes no cascade, so what is asserted is the invariant rather
    // than the pixels: the size the caption sets on itself and the size it
    // imposes on an interactive child must be THE SAME size. Written as a
    // comparison, not against a literal, so it fails both ways — dropping the
    // button rule, and retuning the caption without retuning the rule.
    //
    // It has teeth because the two genuinely came apart: `global.css` gives
    // every `<button>` `font-size: var(--text-base)` as a base rule, so the
    // caption's 10px reached the text around the button and not the button's
    // own label. The task list's heading — the one interactive caption in the
    // app — rendered at 15px/500 inside this 10px/400 caption, half again the
    // size of every tool row beside it.
    act(() =>
      root.render(
        <SectionLabel>
          <button type="button">Task list</button>
        </SectionLabel>,
      ),
    );
    const classes = container.querySelector('p')!.className.split(/\s+/);
    const own = classes.find((c) => /^text-\[\d+px\]$/.test(c));
    const forButtons = classes.find((c) =>
      /^\[&_button\]:text-\[\d+px\]$/.test(c),
    );

    expect(own).toBeDefined();
    expect(forButtons).toBe(`[&_button]:${own}`);
    // The weight too: the base rule sets buttons to medium, and a caption at
    // its own weight beside a heavier one reads as two different labels.
    expect(classes).toContain('[&_button]:font-normal');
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

  it('draws the open body footer’s Collapse with an open fold chevron', () => {
    const onCollapse = vi.fn();
    act(() =>
      root.render(
        <WorkRow
          title="Writer"
          fold={{
            toggleLabel: 'Show the call',
            open: true,
            onToggle: vi.fn(),
            onCollapse,
            rootRef: { current: null },
          }}>
          <BlockToolFooter count={2} />
        </WorkRow>,
      ),
    );

    const collapse = slot('block-footer-collapse');
    expect(
      collapse
        ?.querySelector('[data-slot="fold-chevron"]')
        ?.getAttribute('data-state'),
    ).toBe('open');
    act(() => (collapse as HTMLButtonElement).click());
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it('keeps the state mark on the title line at every width', () => {
    renderRow({
      detail: 'Builder',
      state: <span>running</span>,
      figures: <span>1s</span>,
    });

    const state = slot('work-row-state');
    expect(state?.classList.contains('self-start')).toBe(true);
    expect(state?.classList.contains('h-[1lh]')).toBe(true);
    expect(state?.classList.contains('items-center')).toBe(true);
    expect(state?.classList.contains('shrink-0')).toBe(true);
  });

  it('spans an open body across the card, inset by 12px and never by a left indent', () => {
    renderRow({});

    const body = slot('work-row-body');
    expect(body?.className).toBe(WORK_ROW_BODY_CLASS);
    expect(body?.className).not.toContain('pl-[56px]');
  });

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

  it('puts chips after a phone line break inside the toggle', () => {
    renderRow({ chips: <span data-slot="a-chip">3 tools</span> });

    const toggle = slot('work-row-toggle')!;
    const lineBreak = toggle.querySelector('[data-slot="phone-line-break"]');
    const chip = toggle.querySelector('[data-slot="a-chip"]')!;
    expect(lineBreak).not.toBeNull();
    expect(
      lineBreak!.compareDocumentPosition(chip) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('sets the state right after the figures, reserving no width for it', () => {
    renderRow({ figures: <span>1m 02s</span>, state: <span>done</span> });

    const figures = slot('work-row-figures')!;
    const state = figures.nextElementSibling!;
    expect(state.textContent).toBe('done');
    expect(state.className).not.toContain('min-w-');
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

  it('opens a folded row once from a press on its toggle', () => {
    const onToggle = vi.fn();
    renderRow({
      fold: {
        toggleLabel: 'Show the call',
        open: false,
        onToggle,
        onCollapse: vi.fn(),
        rootRef: { current: null },
      },
    });

    toggle()!.click();
    expect(onToggle).toHaveBeenCalledTimes(1);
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

  it('draws no line break and no figures slot without figures or chips', () => {
    renderRow({});

    expect(slot('work-row-figures')).toBeNull();
    expect(slot('phone-line-break')).toBeNull();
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

  it('keeps the header one line on a phone with figuresInline: no wrap, whole figures, the title gives way', () => {
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Team"
          eyebrowIcon={<svg data-testid="kind-glyph" />}
          title="Team activity"
          figuresInline
          figures={<span>total</span>}>
          <p>body</p>
        </BlockShell>,
      ),
    );

    const header = container.querySelector('[data-slot="block-header"]')!;
    expect(header.querySelector('[data-slot="phone-line-break"]')).toBeNull();
    expect(header.className).not.toContain('compact:flex-wrap');
    const figures = container.querySelector('[data-slot="block-figures"]');
    expect(figures?.className).not.toContain('compact:order-4');
    expect(figures?.className).toContain('shrink-0');
    expect(header.querySelector('[data-slot="row-text"]')?.className).toContain(
      'truncate',
    );
    expect(
      container.querySelector('[data-testid="kind-glyph"]')?.parentElement
        ?.className,
    ).toContain('compact:[&_svg]:hidden');
  });

  it('moves inline figures under the title in a tight column only when they do not fit beside it', () => {
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Team"
          eyebrowIcon={<span />}
          title="Team activity"
          figuresInline
          figures={<span>total</span>}>
          <p>body</p>
        </BlockShell>,
      ),
    );

    const header = container.querySelector('[data-slot="block-header"]')!;
    expect(header.className).toContain('tight:flex-wrap');
    expect(header.className).toContain('tight:gap-y-0');
    const identity = header.firstElementChild!;
    expect(identity.className).toContain('tight:flex-auto');
    expect(identity.className).toContain('tight:min-h-[36px]');
    expect(identity.className).not.toContain('basis-full');
    expect(
      container.querySelector('[data-slot="block-figures"]')?.className,
    ).toContain('tight:min-h-[28px]');
  });

  it('right-aligns the figures on a phone when no state mark stands beside them', () => {
    act(() =>
      root.render(
        <BlockShell
          eyebrow="Team"
          eyebrowIcon={<span />}
          title="Team activity"
          figures={<span>total</span>}>
          <p>body</p>
        </BlockShell>,
      ),
    );

    const figures = container.querySelector('[data-slot="block-figures"]');
    expect(figures?.className).toContain('compact:ml-auto');
  });

  it('leaves the figures beside a state mark, which takes the right edge on a phone', () => {
    renderShell(<span>total</span>);

    const figures = container.querySelector('[data-slot="block-figures"]');
    expect(figures?.className).not.toContain('compact:ml-auto');
    expect(figures?.parentElement?.lastElementChild?.className).toContain(
      'compact:ml-auto',
    );
  });

  it('draws no line break and does not wrap the header without figures', () => {
    renderShell();

    expect(container.querySelector('[data-slot="block-figures"]')).toBeNull();
    expect(
      container.querySelector('[data-slot="phone-line-break"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-slot="block-header"]')?.className,
    ).not.toContain('compact:flex-wrap');
  });
});
