// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { MessageComposer } from './message-composer';
import type { StagedAttachment } from './use-attachments';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(
  look: 'line' | 'thread' | 'dock',
  actions: React.ReactNode = <button type="button">Send</button>,
  queued?: React.ReactNode,
  attachments: StagedAttachment[] = [],
): HTMLElement {
  ({ root, container: host } = openRoot());
  act(() => {
    root!.render(
      <MessageComposer
        look={look}
        attachments={attachments}
        onRemoveAttachment={() => {}}
        onAttachFiles={() => {}}
        onPasteImages={() => false}
        textareaProps={{
          'aria-label': 'Message',
          value: '',
          onChange: () => {},
        }}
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
});

describe('MessageComposer one-line look on a phone', () => {
  const PICTURE: StagedAttachment = {
    key: 'picture',
    mediaType: 'image/png',
    data: '',
    preview: 'data:image/png;base64,',
    name: 'shot.png',
    owner: null,
  };

  it('keeps one row while nothing is typed or attached', () => {
    const card = render('line');

    expect(card.hasAttribute('data-empty')).toBe(true);
    expect(card.querySelector('textarea')!.className).not.toContain(
      'max-sm:basis-full',
    );
  });

  it('gives the field its own row once something is attached, so its hint is not squeezed', () => {
    const card = render('line', undefined, undefined, [PICTURE]);
    const field = card.querySelector('textarea')!;

    expect(field.className).toContain('max-sm:basis-full');
    expect(field.className).toContain('max-sm:order-first');
    expect(card.hasAttribute('data-empty')).toBe(false);
    expect(
      card.querySelector('[data-testid="chip"]')!.parentElement!.className,
    ).toContain('max-sm:grow');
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
