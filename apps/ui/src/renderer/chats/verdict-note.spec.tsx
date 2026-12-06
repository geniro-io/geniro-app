// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MAX_ANSWER_LENGTH,
  useVerdictNote,
  VerdictNoteField,
} from './verdict-note';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

let ownerRenders = 0;
const respond = vi.fn();

function Owner(): React.JSX.Element {
  const note = useVerdictNote(respond);
  ownerRenders += 1;
  return (
    <>
      <VerdictNoteField
        text={note.text}
        tooLong={note.tooLong}
        placeholder="Optional note"
      />
      <button type="button" onClick={() => note.send(true)}>
        Approve
      </button>
    </>
  );
}

function mount(): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<Owner />);
  });
  return container;
}

function typeNote(el: HTMLDivElement, value: string): void {
  const field = el.querySelector<HTMLTextAreaElement>('textarea')!;
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function approve(el: HTMLDivElement): void {
  act(() => {
    [...el.querySelectorAll('button')]
      .find((button) => button.textContent === 'Approve')!
      .click();
  });
}

describe('typing a verdict note redraws the note field, not the card that owns it', () => {
  it('leaves the owner alone while the note is typed, and sends the typed note with the verdict', () => {
    respond.mockClear();
    ownerRenders = 0;
    const el = mount();
    typeNote(el, 'a');
    const before = ownerRenders;

    typeNote(el, 'ab');
    typeNote(el, 'abc');
    typeNote(el, 'abcd');

    expect(ownerRenders).toBe(before);
    approve(el);
    expect(respond).toHaveBeenLastCalledWith(true, 'abcd');
  });

  it('sends the verdict alone when the note is empty', () => {
    respond.mockClear();
    const el = mount();
    typeNote(el, '   ');

    approve(el);
    expect(respond).toHaveBeenLastCalledWith(true);
  });

  it('refuses to send a note past the limit and says so', () => {
    respond.mockClear();
    const el = mount();
    typeNote(el, 'x'.repeat(MAX_ANSWER_LENGTH + 1));

    expect(el.textContent).toContain('That note is too long to send.');
    approve(el);
    expect(respond).not.toHaveBeenCalled();
  });
});
