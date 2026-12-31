import { useImperativeHandle, useRef, useState } from 'react';

import {
  DictatedActions,
  FieldDictationNotice,
  useFieldDictation,
} from '../dictation/field-dictation';
import { ErrorText } from './error-text';
import { type HeldText, isTypedText } from './typed-text';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { MdEditor } from './ui/md-editor';

/** Editor height inside the popup — roomy enough to hold a full role prompt. */
const EDITOR_HEIGHT = 520;

/** On a short phone the editor gives up height, so the buttons under it stay whole: 161px is the rest of the dialog. */
const EDITOR_FITS_PHONE =
  'max-sm:[&>.w-md-editor]:max-h-[max(240px,calc(100dvh-var(--tab-bar-height)-161px))]';

/**
 * The expanded editor popup for one long-text field — the desktop counterpart
 * of the sibling Geniro web app's `NodeExpandedTextareaModal`: a wide dialog
 * holding a live markdown editor, with Cancel / Save.
 *
 * Edits are STAGED: typing here changes nothing until Save, so Cancel
 * genuinely abandons the edit, while ✕, Escape and the backdrop ask first when
 * that would drop typed words. A reopened dialog
 * always starts from the caller's current value, never from a previous
 * visit's abandoned draft — the same contract as `TeamMetaDialog`.
 */
export function MarkdownEditorDialog({
  open,
  title,
  value,
  placeholder,
  maxLength,
  dictationId,
  onSave,
  onCancel,
}: {
  open: boolean;
  /** Names the draft in this window, for a field that can be dictated into. */
  dictationId?: string;
  /**
   * The longest text the field can store. The editor cannot cut a paste the
   * way a native `maxLength` does, so an over-long draft disables Save and
   * says by how much rather than being trimmed silently.
   */
  maxLength?: number;
  /** Names the field being edited, e.g. "Role / system prompt". */
  title: string;
  value: string;
  placeholder?: string;
  onSave: (next: string) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const form = useRef<HeldText>(null);
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      holdsText={() => form.current?.holdsText() ?? false}
      title={title}
      className="max-w-[1100px]">
      <EditorForm
        ref={form}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        dictationId={dictationId}
        onSave={onSave}
        onCancel={onCancel}
      />
    </Dialog>
  );
}

/**
 * The popup's editor, there only while it is open: its draft starts from the
 * field's text at that moment, and a value that moves elsewhere (a thread's
 * notes, edited in another window) never replaces what is being edited here.
 */
function EditorForm({
  ref,
  value,
  placeholder,
  maxLength,
  dictationId,
  onSave,
  onCancel,
}: Omit<React.ComponentProps<typeof MarkdownEditorDialog>, 'open' | 'title'> & {
  ref: React.Ref<HeldText>;
}): React.JSX.Element {
  const [opened] = useState(value);
  const [draft, setDraft] = useState(value);
  useImperativeHandle(ref, () => ({
    holdsText: () => isTypedText(draft, opened),
  }));
  const over =
    maxLength === undefined ? 0 : Math.max(0, draft.length - maxLength);
  const root = useRef<HTMLDivElement>(null);
  const voice = useFieldDictation({
    id: dictationId ?? null,
    root,
    empty: draft === '',
    rewrite: setDraft,
  });
  return (
    <div ref={root} className="flex flex-col gap-4">
      <FieldDictationNotice view={voice} />
      <MdEditor
        value={draft}
        onChange={setDraft}
        height={EDITOR_HEIGHT}
        className={EDITOR_FITS_PHONE}
        placeholder={placeholder}
      />
      <DictatedActions
        view={voice}
        data-keyboard-actions=""
        className="-mx-px justify-end gap-2 px-px">
        {(microphone) => (
          <>
            {over > 0 ? (
              <ErrorText className="mr-auto">
                {`${over.toLocaleString('en-US')} characters over the ${maxLength?.toLocaleString('en-US')} limit`}
              </ErrorText>
            ) : null}
            {microphone}
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              type="button"
              data-sends=""
              disabled={over > 0}
              aria-disabled={voice?.landed || undefined}
              onClick={() => onSave(draft)}>
              Save
            </Button>
          </>
        )}
      </DictatedActions>
    </div>
  );
}

/** The same popup, locked, for a text edited somewhere else: Close alone. */
export function MarkdownViewerDialog({
  open,
  title,
  value,
  onClose,
}: {
  open: boolean;
  title: string;
  value: string;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      className="max-w-[1100px]">
      <div data-slot="markdown-viewer" className="flex flex-col gap-4">
        <MdEditor
          value={value}
          height={EDITOR_HEIGHT}
          className={EDITOR_FITS_PHONE}
          readOnly
        />
        <div className="flex items-center justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
