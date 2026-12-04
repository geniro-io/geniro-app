// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { MessageComposer } from './message-composer';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(
  look: 'line' | 'thread',
  actions: React.ReactNode = <button type="button">Send</button>,
): HTMLElement {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <MessageComposer
        look={look}
        attachments={[]}
        onRemoveAttachment={() => {}}
        onAttachFiles={() => {}}
        onPasteImages={() => false}
        textareaProps={{ 'aria-label': 'Message' }}
        actions={actions}>
        <span data-testid="chip">claude</span>
      </MessageComposer>,
    );
  });
  return host.querySelector<HTMLElement>('[data-slot="composer-card"]')!;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('MessageComposer actions', () => {
  it.each(['line', 'thread'] as const)(
    'stands a queue control and Stop apart by the composer’s control spacing in the %s look',
    (look) => {
      const card = render(
        look,
        <>
          <button type="button">Queue</button>
          <button type="button" aria-label="Stop">
            Stop
          </button>
        </>,
      );
      const stop = card.querySelector<HTMLButtonElement>(
        'button[aria-label="Stop"]',
      )!;
      expect(stop.parentElement!.className).toContain('gap-[12px]');
    },
  );
});

describe('MessageComposer one-line look', () => {
  it('keeps the paperclip, the field, the chip and Send in one row while the field is empty', () => {
    const card = render('line');
    expect(card.querySelector('textarea')!.className).not.toMatch(
      /(^|\s)basis-full/,
    );
    const attach = card.querySelector('input[type="file"]')!;
    const field = card.querySelector('textarea')!;
    const chip = card.querySelector('[data-testid="chip"]')!;
    const send = [...card.querySelectorAll('button')].find(
      (button) => button.textContent === 'Send',
    )!;
    expect(
      Boolean(
        attach.compareDocumentPosition(field) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(
      Boolean(
        field.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(
      Boolean(
        chip.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });

  it('gives a typed message the whole first row, the paperclip, chips and Send wrapping under it', () => {
    const card = render('line');
    const field = card.querySelector('textarea')!;
    expect(card.className).toContain('flex-wrap');
    expect(field.className).toContain('not-placeholder-shown:basis-full');
    expect(field.className).toContain('not-placeholder-shown:order-first');
    const send = [...card.querySelectorAll('button')].find(
      (button) => button.textContent === 'Send',
    )!;
    expect(send.parentElement!.className).toContain('ml-auto');
  });

  it('takes the card’s first row on a phone for the one-line look’s field', () => {
    const field = render('line').querySelector('textarea')!;

    expect(field.className).toContain('max-sm:basis-full');
    expect(field.className).toContain('max-sm:order-first');
  });

  it('keeps the thread look’s field off the phone’s first-row rule', () => {
    const field = render('thread').querySelector('textarea')!;

    expect(field.className).not.toContain('max-sm:basis-full');
    expect(field.className).not.toContain('max-sm:order-first');
  });

  it('keeps the thread look on two rows, field first', () => {
    const card = render('thread');
    const field = card.querySelector('textarea')!;
    const attach = card.querySelector('input[type="file"]')!;
    expect(
      Boolean(
        field.compareDocumentPosition(attach) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });
});
