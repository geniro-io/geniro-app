// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real editor pulls in the whole remark/rehype stack and a stylesheet —
// far more than this spec needs. Stub it down to the one thing the dialog
// contracts on: a controlled value + an onChange.
vi.mock('./ui/md-editor', () => ({
  MdEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange?: (next: string) => void;
  }) => (
    <textarea
      data-testid="md-editor"
      value={value}
      onChange={(event) => onChange?.(event.target.value)}
    />
  ),
}));

import {
  DIALOG_EXITS,
  leaveAsked,
  pressButton,
} from '../__tests__/dialog-exits';
import { MarkdownEditorDialog } from './markdown-editor-dialog';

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

type Props = React.ComponentProps<typeof MarkdownEditorDialog>;

function render(props: Partial<Props> = {}): void {
  const merged: Props = {
    open: true,
    title: 'Role / system prompt',
    value: 'original',
    onSave: vi.fn(),
    onCancel: vi.fn(),
    ...props,
  };
  act(() => {
    root.render(<MarkdownEditorDialog {...merged} />);
  });
}

function editor(): HTMLTextAreaElement {
  const el = document.body.querySelector<HTMLTextAreaElement>(
    '[data-testid="md-editor"]',
  );
  if (!el) {
    throw new Error(`no editor rendered (saw: ${document.body.textContent})`);
  }
  return el;
}

function type(el: HTMLTextAreaElement, value: string): void {
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function button(label: string): HTMLButtonElement {
  const found = [
    ...document.body.querySelectorAll<HTMLButtonElement>('button'),
  ].find((el) => el.textContent?.trim() === label);
  if (!found) {
    throw new Error(`no "${label}" button (saw: ${document.body.textContent})`);
  }
  return found;
}

function click(el: HTMLElement): void {
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

describe('MarkdownEditorDialog', () => {
  it('STAGES edits — nothing reaches the field until Save', () => {
    // The whole point of a popup editor: you can rewrite a prompt freely and
    // still back out. If typing wired straight through to onSave/onChange,
    // Cancel could not undo anything.
    const onSave = vi.fn();
    render({ value: 'original', onSave });

    type(editor(), 'rewritten');
    expect(onSave).not.toHaveBeenCalled();

    click(button('Save'));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('rewritten');
  });

  it('reopens on the caller value, never a previous visit’s abandoned draft', () => {
    render({ value: 'original' });
    type(editor(), 'abandoned');

    render({ open: false, value: 'original' });
    render({ open: true, value: 'original' });
    expect(editor().value).toBe('original');
  });

  it('reopens on a value changed elsewhere while it was closed', () => {
    render({ value: 'original' });
    render({ open: false, value: 'original' });
    render({ open: true, value: 'edited inline' });
    expect(editor().value).toBe('edited inline');
  });

  it('keeps the text being edited when the value changes elsewhere while open', () => {
    render({ value: 'original' });
    type(editor(), 'mid-edit');

    render({ value: 'changed in another window' });
    expect(editor().value).toBe('mid-edit');
  });

  it('keeps Cancel and Save in the row that docks above the on-screen keyboard', () => {
    render();

    const row = document.body.querySelector('[data-keyboard-actions]');

    expect(row?.contains(button('Cancel'))).toBe(true);
    expect(row?.contains(button('Save'))).toBe(true);
  });

  it('refuses to Save a draft past maxLength and says by how much', () => {
    const onSave = vi.fn();
    render({ value: 'ok', maxLength: 5, onSave });

    type(editor(), 'too long');
    expect(button('Save').disabled).toBe(true);
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(
      '3 characters over the 5 limit',
    );

    type(editor(), 'fits');
    expect(button('Save').disabled).toBe(false);
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
    click(button('Save'));
    expect(onSave).toHaveBeenCalledWith('fits');
  });
});

describe.each(DIALOG_EXITS)(
  'MarkdownEditorDialog — leaving through $exit',
  ({ leave }) => {
    it('asks before it drops what was typed, keeps it and closes on Leave', () => {
      const onCancel = vi.fn();
      render({ value: 'original', onCancel });
      type(editor(), 'original, and more');

      leave();
      expect(leaveAsked()).toBe(true);
      pressButton('Keep editing');
      expect(onCancel).not.toHaveBeenCalled();
      expect(editor().value).toBe('original, and more');

      leave();
      pressButton('Leave');
      expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it('closes at once over the text it was opened with', () => {
      const onCancel = vi.fn();
      render({ value: 'original', onCancel });

      leave();

      expect(leaveAsked()).toBe(false);
      expect(onCancel).toHaveBeenCalledTimes(1);
    });
  },
);

it('drops what was typed on Cancel without asking', () => {
  const onCancel = vi.fn();
  render({ value: 'original', onCancel });
  type(editor(), 'original, and more');

  click(button('Cancel'));

  expect(leaveAsked()).toBe(false);
  expect(onCancel).toHaveBeenCalledTimes(1);
});
