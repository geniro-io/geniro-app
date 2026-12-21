// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { rowTextHoldsBleedOf } from '../__tests__/row-text-focus';
import {
  CardAge,
  CardCaptionProvider,
  CardLayoutProvider,
  EVENT_ROW_PEEK_PANEL_CLASS,
  EVENT_ROW_PEEK_TRIGGER_CLASS,
  EventRow,
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardFooter,
  TranscriptCardHeader,
} from './transcript-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function footerOf(node: React.ReactNode): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  const footer = container.querySelector<HTMLElement>(
    '[data-slot="transcript-card-footer"]',
  );
  if (footer === null) {
    throw new Error('no footer drawn');
  }
  act(() => root.unmount());
  container.remove();
  return footer;
}

describe('TranscriptCardFooter', () => {
  it('keeps the chat layout outside the gallery, where a refusal sits at the far end', () => {
    const footer = footerOf(
      <TranscriptCardFooter>
        <button type="button">Approve</button>
      </TranscriptCardFooter>,
    );
    expect(footer.getAttribute('data-layout')).toBe('chat');
    expect(footer.className).not.toContain('justify-center');
  });

  it('draws the gallery footer as a bar under a hairline, its actions from the left, reaching into none of them', () => {
    const footer = footerOf(
      <CardLayoutProvider value="gallery">
        <TranscriptCardFooter>
          <button type="button">Approve</button>
        </TranscriptCardFooter>
      </CardLayoutProvider>,
    );
    expect(footer.getAttribute('data-layout')).toBe('gallery');
    expect(footer.className).toContain('border-t');
    expect(footer.className).not.toContain('justify-center');
    expect(footer.className).not.toContain('[&');
  });

  it('docked above the composer, sticks to the dock’s foot on the card’s own ground, and its card clips without becoming the scroller it would stick to', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() =>
      root.render(
        <CardLayoutProvider value="docked">
          <TranscriptCard>
            <TranscriptCardFooter className="px-0 pb-0">
              <button type="button">Approve</button>
            </TranscriptCardFooter>
          </TranscriptCard>
        </CardLayoutProvider>,
      ),
    );
    const card = container.querySelector<HTMLElement>(
      '[data-slot="transcript-card"]',
    )!;
    const footer = container.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    expect(footer.dataset.layout).toBe('docked');
    expect(footer.className).toMatch(/(^|\s)sticky(\s|$)/);
    expect(footer.className).toContain('-bottom-(--dock-foot,0px)');
    expect(footer.className).toContain('bg-card');
    expect(card.className).toContain('overflow-clip');
    expect(card.className).not.toContain('overflow-hidden');
    act(() => root.unmount());
    container.remove();
  });

  it('docked, draws its footer at the card’s end outside the body, so it sticks to the card and not to a body that starts below the header', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() =>
      root.render(
        <CardLayoutProvider value="docked">
          <TranscriptCard>
            <TranscriptCardHeader title="Question" />
            <TranscriptCardBody>
              <p>Options</p>
              <TranscriptCardFooter>
                <button type="button">Approve</button>
              </TranscriptCardFooter>
            </TranscriptCardBody>
          </TranscriptCard>
        </CardLayoutProvider>,
      ),
    );
    const card = container.querySelector<HTMLElement>(
      '[data-slot="transcript-card"]',
    )!;
    const footer = container.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    const slot = footer.parentElement!;
    expect(slot.dataset.slot).toBe('transcript-card-footer-slot');
    expect(card.lastElementChild).toBe(slot);
    act(() => root.unmount());
    container.remove();
  });

  it('docked, keeps the card’s own side and foot padding when the body that held it drew them', () => {
    const footer = footerOf(
      <CardLayoutProvider value="docked">
        <TranscriptCard>
          <TranscriptCardBody>
            <TranscriptCardFooter className="px-0 pb-0">
              <button type="button">Apply selected</button>
            </TranscriptCardFooter>
          </TranscriptCardBody>
        </TranscriptCard>
      </CardLayoutProvider>,
    );
    const classes = footer.className.split(' ');
    expect(classes).toContain('px-[12px]');
    expect(classes).toContain('pb-[12px]');
    expect(classes).not.toContain('px-0');
    expect(classes).not.toContain('pb-0');
  });

  it('stays in the flow, and its card clips its corners, outside the dock', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() =>
      root.render(
        <TranscriptCard>
          <TranscriptCardFooter>
            <button type="button">Approve</button>
          </TranscriptCardFooter>
        </TranscriptCard>,
      ),
    );
    const card = container.querySelector<HTMLElement>(
      '[data-slot="transcript-card"]',
    )!;
    const footer = container.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    expect(footer.className).not.toMatch(/(^|\s)sticky(\s|$)/);
    expect(card.className).toContain('overflow-hidden');
    act(() => root.unmount());
    container.remove();
  });

  it("draws the age as the footer bar's last item only in the gallery", () => {
    const chat = footerOf(
      <TranscriptCardFooter>
        <CardAge>4h</CardAge>
      </TranscriptCardFooter>,
    );
    expect(chat.querySelector('[data-slot="transcript-card-age"]')).toBeNull();
    const gallery = footerOf(
      <CardLayoutProvider value="gallery">
        <TranscriptCardFooter>
          <CardAge>4h</CardAge>
        </TranscriptCardFooter>
      </CardLayoutProvider>,
    );
    const age = gallery.querySelector('[data-slot="transcript-card-age"]')!;
    expect(age.textContent).toBe('4h');
    expect(age.className).not.toContain('text-center');
  });
});

describe('TranscriptCardHeader', () => {
  function headerOf(node: React.ReactNode): HTMLElement {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(node));
    const header = container.querySelector<HTMLElement>(
      '[data-slot="transcript-card-header"]',
    );
    if (header === null) {
      throw new Error('no header drawn');
    }
    act(() => root.unmount());
    container.remove();
    return header;
  }

  const chips = <b data-slot="test-chip">chip</b>;

  it('keeps the chat title row on one line', () => {
    const header = headerOf(
      <TranscriptCardHeader title="Title" chips={chips} />,
    );
    expect(header.className).not.toContain('max-sm:flex-wrap');
    expect(
      header.querySelector('[data-slot="test-chip"]')!.parentElement!.className,
    ).not.toContain('max-sm:basis-full');
    expect(
      header.querySelector('[data-slot="row-text"]')!.className,
    ).not.toContain('sm:shrink-0');
  });

  it('keeps the gallery title whole up to half the row, so the labels give way before it', () => {
    const header = headerOf(
      <CardLayoutProvider value="gallery">
        <TranscriptCardHeader title="Title" chips={chips} />
      </CardLayoutProvider>,
    );
    const title = header.querySelector('[data-slot="row-text"]')!;
    expect(title.className).toContain('sm:shrink-0');
    expect(title.className).toContain('sm:max-w-1/2');
    expect(
      header.querySelector('[data-slot="transcript-card-chips"]')!.className,
    ).toContain('min-w-0');
  });

  it('lets the gallery title row wrap on a phone, the title on line one and the chips under it', () => {
    const header = headerOf(
      <CardLayoutProvider value="gallery">
        <TranscriptCardHeader title="Title" chips={chips} />
      </CardLayoutProvider>,
    );
    expect(header.className).toContain('max-sm:flex-wrap');
    expect(header.querySelector('[data-slot="row-text"]')!.className).toContain(
      'max-sm:basis-0',
    );
    expect(
      header.querySelector('[data-slot="test-chip"]')!.parentElement!.className,
    ).toContain('max-sm:basis-full');
  });
});

describe('CardCaptionProvider', () => {
  it('puts the caption inside the card, under its own header, and not under a card nested in it', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() =>
      root.render(
        <CardCaptionProvider
          value={<span data-slot="test-caption">From a script</span>}>
          <TranscriptCard data-testid="outer">
            <TranscriptCardHeader icon={<svg />} title="Outer" />
            <TranscriptCard data-testid="inner">
              <TranscriptCardHeader title="Inner" />
            </TranscriptCard>
          </TranscriptCard>
        </CardCaptionProvider>,
      ),
    );
    const captions = container.querySelectorAll('[data-slot="test-caption"]');
    expect(captions).toHaveLength(1);
    const line = captions[0]!.closest('[data-slot="transcript-card-caption"]');
    expect(line?.previousElementSibling?.textContent).toBe('Outer');
    expect(line?.closest('[data-testid="outer"]')).not.toBeNull();
    expect(line?.closest('[data-testid="inner"]')).toBeNull();
    act(() => root.unmount());
    container.remove();
  });

  it('draws no caption line without a provider', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() =>
      root.render(
        <TranscriptCard>
          <TranscriptCardHeader title="Plain" />
        </TranscriptCard>,
      ),
    );
    expect(
      container.querySelector('[data-slot="transcript-card-caption"]'),
    ).toBeNull();
    act(() => root.unmount());
    container.remove();
  });
});

describe('TranscriptCardBody', () => {
  it('pads its top only as the card’s first block, where no header row stands above it', () => {
    const body = bodyOf(<TranscriptCardBody>Lessons</TranscriptCardBody>);
    expect(body.className).toContain('first:pt-[10px]');
    expect(body.className).toContain('pb-[12px]');
    expect(body.className).not.toMatch(/(^|\s)pt-/);
  });
});

function bodyOf(node: React.ReactNode): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  const body = container.querySelector<HTMLElement>(
    '[data-slot="transcript-card-body"]',
  );
  if (body === null) {
    throw new Error('no body drawn');
  }
  act(() => root.unmount());
  container.remove();
  return body;
}

describe('TranscriptCard attention bar', () => {
  function barsOf(node: React.ReactNode): number {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(node));
    const count = container.querySelectorAll(
      '[data-slot="attention-bar"]',
    ).length;
    act(() => root.unmount());
    container.remove();
    return count;
  }

  it('draws one bar for a card that needs the user inside another that does', () => {
    expect(
      barsOf(
        <TranscriptCard needsYou>
          <TranscriptCard needsYou>question</TranscriptCard>
        </TranscriptCard>,
      ),
    ).toBe(1);
  });

  it('keeps the inner card’s bar when the card around it needs nothing', () => {
    expect(
      barsOf(
        <TranscriptCard>
          <TranscriptCard needsYou>question</TranscriptCard>
        </TranscriptCard>,
      ),
    ).toBe(1);
  });
  it('lets the bar of the card around it show through the inner card’s ground', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() =>
      root.render(
        <TranscriptCard needsYou>
          <TranscriptCard needsYou>question</TranscriptCard>
        </TranscriptCard>,
      ),
    );
    const [outer, inner] = container.querySelectorAll<HTMLElement>(
      '[data-slot="transcript-card"]',
    );
    expect(outer?.className.split(' ')).toContain('bg-card');
    expect(inner?.className.split(' ')).toContain('bg-transparent');
    expect(inner?.className.split(' ')).not.toContain('bg-card');
    act(() => root.unmount());
    container.remove();
  });

  it('raises the bar above the docked footer', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() =>
      root.render(
        <CardLayoutProvider value="docked">
          <TranscriptCard needsYou>
            <TranscriptCardFooter>
              <button type="button">Approve</button>
            </TranscriptCardFooter>
          </TranscriptCard>
        </CardLayoutProvider>,
      ),
    );
    const bar = container.querySelector<HTMLElement>(
      '[data-slot="attention-bar"]',
    );
    const footer = container.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    );
    expect(bar?.className.split(' ')).toContain('z-[2]');
    expect(footer?.className.split(' ')).toContain('z-[1]');
    act(() => root.unmount());
    container.remove();
  });
});

describe('EventRow peek', () => {
  function rowOf(peek: boolean): { rowText: Element; press: Element } {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() =>
      root.render(
        <EventRow icon={<span />} peek={peek}>
          <button type="button" className={EVENT_ROW_PEEK_TRIGGER_CLASS}>
            Saved to memory
          </button>
        </EventRow>,
      ),
    );
    const rowText = container.querySelector('[data-slot="row-text"]');
    const press = container.querySelector('button');
    act(() => root.unmount());
    container.remove();
    if (rowText === null || press === null) {
      throw new Error('no row drawn');
    }
    return { rowText, press };
  }

  it('holds the whole backdrop of its press inside its own clip, with its words where they were', () => {
    const { rowText, press } = rowOf(true);
    expect(rowTextHoldsBleedOf(rowText, press)).toBe(true);
  });

  it('leaves a row with no press unpadded', () => {
    const { rowText, press } = rowOf(false);
    expect(rowTextHoldsBleedOf(rowText, press)).toBe(false);
    expect(rowText.className).not.toMatch(/(^|\s)(-mx|px)-/);
  });
});

describe('EVENT_ROW_PEEK_PANEL_CLASS', () => {
  it('caps the panel at the width its popover leaves it, never at one taken from the viewport', () => {
    const classes = EVENT_ROW_PEEK_PANEL_CLASS.split(' ');
    expect(classes).toContain('w-[28rem]');
    expect(classes).toContain('max-w-full');
    expect(EVENT_ROW_PEEK_PANEL_CLASS).not.toContain('vw');
  });
});
