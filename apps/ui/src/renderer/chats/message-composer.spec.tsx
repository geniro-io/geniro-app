// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { MessageComposer } from './message-composer';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(
  look: 'line' | 'thread',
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

describe('MessageComposer queued messages', () => {
  it.each(['line', 'thread'] as const)(
    'draws them inside the card above the field in the %s look, the field still the one named as the composer field',
    (look) => {
      const card = render(
        look,
        undefined,
        <textarea aria-label="Edit queued message 1" />,
      );
      const slot = card.querySelector('[data-slot="composer-queue"]')!;
      expect(slot.querySelector('textarea')).not.toBeNull();
      const field = card.querySelector('[data-slot="composer-field"]')!;
      expect(field.getAttribute('aria-label')).toBe('Message');
      expect(
        Boolean(
          slot.compareDocumentPosition(field) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ).toBe(true);
      if (look === 'line') {
        expect(slot.classList).toContain('order-first');
        expect(slot.classList).toContain('min-w-0');
      }
    },
  );

  it('draws no queue slot while nothing is queued', () => {
    const card = render('thread');
    expect(card.querySelector('[data-slot="composer-queue"]')).toBeNull();
  });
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

  it('stands the wrapped controls row 5px under the field on a phone, as the thread look does, so no 40px press box of a 28px control starts inside the field', () => {
    const line = render('line');
    const thread = render('thread');

    expect(line.className).toContain('max-sm:gap-y-[5px]');
    expect(thread.querySelector('.max-sm\\:mt-\\[5px\\]')).not.toBeNull();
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
