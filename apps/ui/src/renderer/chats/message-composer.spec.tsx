// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { MessageComposer } from './message-composer';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(look: 'line' | 'thread'): HTMLElement {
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
        actions={<button type="button">Send</button>}>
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

describe('MessageComposer one-line look', () => {
  it('keeps the paperclip, the field, the chip and Send in one row on every width', () => {
    const card = render('line');
    expect(card.className).not.toContain('flex-wrap');
    expect(card.querySelector('textarea')!.className).not.toContain(
      'basis-full',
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

  it('hides the chip words on a phone so the line keeps its field', () => {
    expect(render('line').className).toContain(
      'max-sm:[&_[data-slot=who-chip-text]]:hidden',
    );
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
    expect(card.className).not.toContain('who-chip-text');
  });
});
