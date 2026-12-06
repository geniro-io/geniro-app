import { useId, useMemo, useState } from 'react';

import { MarkdownContent } from '../chats/markdown-content';
import { LiveInput, LiveTextarea } from '../components/live-text-fields';
import {
  liveField,
  type LiveValue,
  useLiveValue,
  useLiveValueFact,
} from '../components/live-value';
import { FieldError } from '../components/ui/input';
import { SegmentedControl } from '../components/ui/segmented-control';
import { Select, type SelectGroup } from '../components/ui/select';
import { cn } from '../components/ui/utils';
import { formatBytes } from '../format-bytes';
import {
  handleFromTitle,
  KNOWLEDGE_BODY_MAX_BYTES,
  KNOWLEDGE_TITLE_MAX_CHARS,
  KNOWLEDGE_WHEN_MAX_CHARS,
  type KnowledgePlace,
} from './knowledge-text';

export interface KnowledgeFormValue {
  title: string;
  whenToRead: string;
  handle: string;
  body: string;
  place: string;
}

export interface KnowledgeFieldErrors {
  title?: string;
  whenToRead?: string;
  handle?: string;
  body?: string;
}

/** Drops the refusals an edit makes stale; with none shown, the same object comes back, so typing redraws nothing. */
export function clearErrors(
  current: KnowledgeFieldErrors,
): KnowledgeFieldErrors {
  return Object.keys(current).length === 0 ? current : {};
}

type TextMode = 'write' | 'preview';

function refuseEmpty(value: KnowledgeFormValue): KnowledgeFieldErrors {
  return {
    ...(value.title.trim().length === 0
      ? { title: 'Give the document a title.' }
      : {}),
    ...(value.whenToRead.trim().length === 0
      ? { whenToRead: 'Say when to read it: agents choose by this line.' }
      : {}),
    ...(value.body.trim().length === 0
      ? { body: 'Write the text of the document.' }
      : {}),
  };
}

/** Pick the place of a new document; projects first, then teams, then Global. */
export function placeGroups(places: readonly KnowledgePlace[]): SelectGroup[] {
  const of = (kind: KnowledgePlace['kind']) =>
    places
      .filter((place) => place.kind === kind)
      .map((place) => ({
        value: place.key,
        label: place.label,
        hint: place.hint,
      }));
  return [
    { label: 'Projects', items: of('project') },
    { label: 'Teams', items: of('team') },
    { items: of('global') },
  ].filter((group) => group.items.length > 0);
}

function FormField({
  label,
  hint,
  htmlFor,
  error,
  className,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  htmlFor?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className={cn('flex min-w-0 flex-col', className)}>
      <div className="mb-[5px] flex min-h-[24px] items-center gap-[6px] text-[12px] text-muted-foreground max-sm:text-[13px]">
        <label htmlFor={htmlFor}>{label}</label>
        {hint === undefined ? null : (
          <span className="ml-auto flex items-center gap-[8px] text-hint">
            {hint}
          </span>
        )}
      </div>
      {children}
      <FieldError>{error}</FieldError>
    </div>
  );
}

/** The text's size, drawn by itself so that typing redraws only this count. */
function BodySize({ body }: { body: LiveValue<string> }): React.JSX.Element {
  const bytes = useLiveValueFact(
    body,
    (text) => new TextEncoder().encode(text).length,
  );
  return (
    <span
      className={cn(
        'type-figures',
        bytes > KNOWLEDGE_BODY_MAX_BYTES && 'text-destructive',
      )}>
      <span className="max-sm:hidden">Markdown · </span>
      {formatBytes(bytes)}
      <span className="max-sm:hidden">
        {' '}
        of {formatBytes(KNOWLEDGE_BODY_MAX_BYTES)}
      </span>
    </span>
  );
}

/** The text as the preview draws it, read only while the preview is open. */
function BodyPreview({ body }: { body: LiveValue<string> }): React.JSX.Element {
  const text = useLiveValue(body);
  return (
    <div
      data-slot="knowledge-preview"
      className="min-h-[220px] min-w-0 rounded-card bg-card px-[14px] py-[12px]">
      <MarkdownContent content={text} />
    </div>
  );
}

/** The document's handle as the edit head draws it: typing the title redraws the head's handle alone. */
export function FormHandle({
  draft,
}: {
  draft: LiveValue<KnowledgeFormValue>;
}): React.JSX.Element {
  const handle = useLiveValue(
    useMemo(() => liveField(draft, 'handle'), [draft]),
  );
  return <>{handle}</>;
}

/**
 * A document's fields, in the document pane. A new one's handle follows its
 * title until the user edits it, and it picks a place; an existing one keeps
 * its place. The text opens as a plain editor without a preview pane (a live
 * preview re-renders a 256 KB document on every key); Preview draws it only
 * when pressed. Save is the head's button, submitting this form by its id.
 */
export function KnowledgeForm({
  formId,
  draft,
  places,
  isNew,
  errors,
  onEdit,
  onSubmit,
}: {
  formId: string;
  /** The fields, held by the screen as a store: typing redraws the field typed in, not the form. */
  draft: LiveValue<KnowledgeFormValue>;
  places: readonly KnowledgePlace[];
  isNew: boolean;
  /** What the daemon refused, on the field it belongs to. */
  errors: KnowledgeFieldErrors;
  /** Every edit, so the screen drops the refusals it holds. */
  onEdit: () => void;
  onSubmit: () => void;
}): React.JSX.Element {
  const id = useId();
  const [local, setLocal] = useState<KnowledgeFieldErrors>({});
  const [handleEdited, setHandleEdited] = useState(!isNew);
  const [mode, setMode] = useState<TextMode>('write');
  const fields = useMemo(
    () => ({
      title: liveField(draft, 'title'),
      whenToRead: liveField(draft, 'whenToRead'),
      handle: liveField(draft, 'handle'),
      body: liveField(draft, 'body'),
      place: liveField(draft, 'place'),
    }),
    [draft],
  );
  const place = useLiveValue(fields.place);
  const shown = { ...errors, ...local };

  const edited = (): void => {
    setLocal(clearErrors);
    onEdit();
  };

  return (
    <form
      id={formId}
      data-slot="knowledge-form"
      className="flex min-w-0 flex-col"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const empty = refuseEmpty(draft.get());
        setLocal(empty);
        if (Object.keys(empty).length === 0) {
          onSubmit();
        }
      }}>
      <div className="grid min-w-0 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-x-[12px] max-sm:grid-cols-1">
        <FormField
          label="Title"
          htmlFor={`${id}-title`}
          error={shown.title}
          className="order-1">
          <LiveInput
            id={`${id}-title`}
            text={fields.title}
            maxLength={KNOWLEDGE_TITLE_MAX_CHARS}
            aria-invalid={shown.title !== undefined}
            onChange={(event) => {
              if (!handleEdited) {
                fields.handle.set(handleFromTitle(event.target.value));
              }
              edited();
            }}
          />
        </FormField>
        <FormField
          label="Place"
          htmlFor={`${id}-place`}
          className="order-2 max-sm:order-3">
          <Select
            id={`${id}-place`}
            aria-label="Place"
            groups={placeGroups(places)}
            side="bottom"
            disabled={!isNew}
            value={place}
            onValueChange={(next) => {
              fields.place.set(next);
              edited();
            }}
          />
        </FormField>
        <FormField
          label="When to read"
          htmlFor={`${id}-when`}
          hint={
            <span className="max-sm:hidden">
              agents see this line in their index
            </span>
          }
          error={shown.whenToRead}
          className="order-3 max-sm:order-2">
          <LiveTextarea
            id={`${id}-when`}
            rows={1}
            text={fields.whenToRead}
            maxLength={KNOWLEDGE_WHEN_MAX_CHARS}
            aria-invalid={shown.whenToRead !== undefined}
            className="min-h-[32px] py-[7px] leading-[1.45] [field-sizing:content]"
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
              }
            }}
            onChange={(event) => {
              const single = event.target.value.replace(/\s*\n\s*/g, ' ');
              if (single !== event.target.value) {
                fields.whenToRead.set(single);
              }
              edited();
            }}
          />
        </FormField>
        <FormField
          label="Handle"
          htmlFor={`${id}-handle`}
          error={shown.handle}
          className="order-4">
          <LiveInput
            id={`${id}-handle`}
            text={fields.handle}
            title={
              isNew
                ? 'How instructions name this document. Follows the title until you edit it.'
                : 'Instructions that name the old handle stop finding this document.'
            }
            className="type-mono"
            aria-invalid={shown.handle !== undefined}
            onChange={() => {
              setHandleEdited(true);
              edited();
            }}
          />
        </FormField>
      </div>
      <FormField
        label="Text"
        htmlFor={`${id}-body`}
        error={shown.body}
        hint={
          <>
            <BodySize body={fields.body} />
            <span className="max-sm:hidden">
              <SegmentedControl<TextMode>
                ariaLabel="Text view"
                value={mode}
                onSelect={setMode}
                options={[
                  { id: 'write', label: 'Write' },
                  { id: 'preview', label: 'Preview' },
                ]}
              />
            </span>
          </>
        }>
        {mode === 'write' ? (
          <LiveTextarea
            id={`${id}-body`}
            text={fields.body}
            spellCheck={false}
            aria-invalid={shown.body !== undefined}
            className="min-h-[220px] resize-y rounded-card bg-card px-[14px] py-[12px] font-mono text-[12.5px] leading-[1.65] [field-sizing:content] [font-variant-ligatures:none]"
            onChange={edited}
          />
        ) : (
          <BodyPreview body={fields.body} />
        )}
      </FormField>
    </form>
  );
}
