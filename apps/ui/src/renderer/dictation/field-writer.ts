import {
  caretAfter,
  changeBetween,
  type LiveDraft,
  type TextChange,
} from './live-draft';

/** Scroll positions are fractions of a pixel. */
const BOTTOM_SLACK = 2;

interface View {
  start: number;
  end: number;
  top: number;
  atBottom: boolean;
}

function setValue(field: HTMLTextAreaElement, text: string): void {
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value',
  )?.set?.call(field, text);
  announce(field);
}

function announce(field: HTMLTextAreaElement): void {
  field.dispatchEvent(new InputEvent('input', { bubbles: true }));
}

function viewOf(field: HTMLTextAreaElement): View {
  return {
    start: field.selectionStart,
    end: field.selectionEnd,
    top: field.scrollTop,
    atBottom:
      field.scrollTop + field.clientHeight >= field.scrollHeight - BOTTOM_SLACK,
  };
}

/**
 * Writes dictated text into a field with the browser's own editing commands,
 * which keep the user's undo history whole, and leaves the caret and the scroll
 * where the user has them: a field scrolled to its end stays at its end.
 * Those commands work only in the focused field; in any other the value is set.
 */
export class FieldWriter {
  private commands = 0;
  /** Whether undoing the commands gives the first draft back. */
  private undoable = true;
  private field: HTMLTextAreaElement | null = null;

  constructor(
    private readonly original: string,
    private readonly selection: { start: number; end: number },
  ) {}

  /** `end` is where the dictated words end: a caret at their end goes on with them. */
  write(field: HTMLTextAreaElement, { text, end }: LiveDraft): void {
    if (field.value !== text) {
      this.deselect(field);
      this.replace(
        field,
        text,
        viewOf(field),
        changeBetween(field.value, text, end),
      );
    }
  }

  /** The words take the place of the selected text, so the caret goes after them. */
  private deselect(field: HTMLTextAreaElement): void {
    const { start, end } = this.selection;
    if (
      field.value === this.original &&
      field.selectionStart === start &&
      field.selectionEnd === end
    ) {
      field.setSelectionRange(end, end);
    }
  }

  /**
   * Writes the last text as one step of the field's history: the partials are
   * undone first, so one undo takes the whole dictation out.
   */
  finish(
    field: HTMLTextAreaElement,
    { text, end, untouched }: LiveDraft,
  ): void {
    if (field.value === text && (this.commands === 0 || !untouched)) {
      return;
    }
    this.deselect(field);
    const view = viewOf(field);
    const change = changeBetween(field.value, text, end);
    if (untouched && this.unwind(field) && text === this.original) {
      announce(field);
    }
    this.replace(field, text, view, change);
    if (text === this.original && this.selection.start < this.selection.end) {
      field.setSelectionRange(this.selection.start, this.selection.end);
    }
  }

  private replace(
    field: HTMLTextAreaElement,
    text: string,
    view: View,
    moved: TextChange,
  ): void {
    if (field.value !== text && !this.command(field, text)) {
      this.undoable = false;
      setValue(field, text);
    }
    const start = caretAfter(view.start, moved);
    const end = caretAfter(view.end, moved);
    if (field.selectionStart !== start || field.selectionEnd !== end) {
      field.setSelectionRange(start, end);
    }
    field.scrollTop = view.atBottom ? field.scrollHeight : view.top;
  }

  private command(field: HTMLTextAreaElement, text: string): boolean {
    if (document.activeElement !== field) {
      return false;
    }
    this.undoable &&= this.field === null || this.field === field;
    this.field = field;
    const { from, to, text: words } = changeBetween(field.value, text);
    field.setSelectionRange(from, to);
    document.execCommand(words === '' ? 'delete' : 'insertText', false, words);
    this.commands += 1;
    return field.value === text;
  }

  private unwind(field: HTMLTextAreaElement): boolean {
    if (
      !this.undoable ||
      this.field !== field ||
      document.activeElement !== field
    ) {
      return false;
    }
    const quiet = (event: Event): void => event.stopImmediatePropagation();
    window.addEventListener('input', quiet, true);
    try {
      for (
        let left = this.commands;
        left > 0 && field.value !== this.original;
        left -= 1
      ) {
        document.execCommand('undo');
      }
    } finally {
      window.removeEventListener('input', quiet, true);
    }
    return field.value === this.original;
  }
}
