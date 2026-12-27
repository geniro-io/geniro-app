// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { MessageComposer } from './message-composer';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(
  look: 'line' | 'thread' | 'dock',
  actions: React.ReactNode = <button type="button">Send</button>,
  queued?: React.ReactNode,
): HTMLElement {
  ({ root, container: host } = openRoot());
  act(() => {
    root!.render(
      <MessageComposer
        look={look}
        attachments={[]}
        onRemoveAttachment={() => {}}
        onAttachFiles={() => {}}
        onPasteImages={() => false}
        textareaProps={{ 'aria-label': 'Message' }}
        actions={actions}
        queued={queued}>
        <span data-testid="chip">claude</span>
      </MessageComposer>,
    );
  });
  return host.querySelector<HTMLElement>('[data-slot="composer-card"]')!;
}

const openRoot = mountRoots();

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
    expect(
      send.closest('[data-slot="composer-actions"]')!.parentElement!.className,
    ).toContain('ml-auto');
  });

  it('takes the card’s first row on a phone for the one-line look’s field', () => {
    const field = render('line').querySelector('textarea')!;

    expect(field.className).toContain('max-sm:basis-full');
    expect(field.className).toContain('max-sm:order-first');
  });
});

describe('MessageComposer docked look', () => {
  it('stands the field between the paperclip and Send in one row, as many lines as it takes', () => {
    const card = render('dock');
    const field = card.querySelector('textarea')!;

    expect(card.classList.contains('items-end')).toBe(true);
    expect(field.classList.contains('flex-1')).toBe(true);
    expect(field.className).not.toContain('basis-full');
  });
});

describe('MessageComposer shelf and alert', () => {
  function renderSlots(look: 'line' | 'thread'): HTMLElement {
    ({ root, container: host } = openRoot());
    act(() => {
      root!.render(
        <MessageComposer
          look={look}
          attachments={[
            {
              key: 'a1',
              mediaType: 'image/png',
              data: '',
              preview: 'data:image/png;base64,',
              name: 'shot.png',
              owner: null,
            },
          ]}
          onRemoveAttachment={() => {}}
          onAttachFiles={() => {}}
          onPasteImages={() => false}
          textareaProps={{ 'aria-label': 'Message' }}
          actions={<button type="button">Send</button>}
          shelf={<span data-testid="shelf">chips</span>}
          alert={<span data-testid="alert">failed</span>}>
          <span />
        </MessageComposer>,
      );
    });
    return host;
  }

  const order = (el: HTMLElement, selectors: string[]): boolean =>
    selectors.every((selector, index) => {
      const next = selectors[index + 1];
      return (
        next === undefined ||
        Boolean(
          el
            .querySelector(selector)!
            .compareDocumentPosition(el.querySelector(next)!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        )
      );
    });

  it('stacks pictures, chips, the alert, then the field in the line look', () => {
    const el = renderSlots('line');
    expect(
      order(el, [
        '[data-slot="staged-attachment"]',
        '[data-testid="shelf"]',
        '[data-testid="alert"]',
        '[data-slot="composer-card"]',
      ]),
    ).toBe(true);
    expect(
      el.querySelector('[data-slot="composer-card"] [data-testid="alert"]'),
    ).toBeNull();
  });

  it('puts the alert between the chips and the card in the thread look', () => {
    const el = renderSlots('thread');
    expect(
      order(el, [
        '[data-testid="shelf"]',
        '[data-testid="alert"]',
        '[data-slot="composer-card"]',
      ]),
    ).toBe(true);
  });
});
