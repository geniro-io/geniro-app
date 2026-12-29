// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { rowTextHoldsBleedOf } from '../__tests__/row-text-focus';
import {
  CardCaptionProvider,
  CardLayoutProvider,
  EVENT_ROW_PEEK_TRIGGER_CLASS,
  EventRow,
  TITLE_BESIDE_CONTROLS_CLASS,
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardFooter,
  TranscriptCardHeader,
  WRAPPED_HEAD_CLASS,
} from './transcript-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('TranscriptCardFooter', () => {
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

  it('lets only the first line of a docked wrapping title stand beside the dock’s controls on a phone', () => {
    const docked = (meta?: string): HTMLElement =>
      headerOf(
        <CardLayoutProvider value="docked">
          <TranscriptCardHeader
            title="Claude asks Geniro to check 2 goals with commands"
            meta={meta}
            wrapTitleOnPhone
          />
        </CardLayoutProvider>,
      );
    const holdsRoom = (header: HTMLElement): boolean =>
      TITLE_BESIDE_CONTROLS_CLASS.split(' ').every((name) =>
        header
          .querySelector('[data-slot="row-text"]')!
          .classList.contains(name),
      );
    const alone = docked();
    expect(alone.classList.contains(WRAPPED_HEAD_CLASS)).toBe(true);
    expect(holdsRoom(alone)).toBe(true);

    const besideMeta = docked('2 goals');
    expect(besideMeta.classList.contains(WRAPPED_HEAD_CLASS)).toBe(false);
    expect(holdsRoom(besideMeta)).toBe(false);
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
});
