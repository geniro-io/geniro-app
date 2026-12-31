import { useEffect, useId, useMemo, useState } from 'react';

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
import { daemonErrorCode, describeDaemonError } from '../daemon-api';
import { formatBytes } from '../format-bytes';
import {
  KnowledgeMoveChecking,
  KnowledgeMoveFailed,
  KnowledgeMovePreview,
  KnowledgeMoveResting,
} from './knowledge-move-preview';
import { DeletedPlaceName } from './knowledge-place-mark';
import {
  GLOBAL_PLACE,
  KNOWLEDGE_BODY_MAX_BYTES,
  KNOWLEDGE_TITLE_MAX_CHARS,
  KNOWLEDGE_WHEN_MAX_CHARS,
  type KnowledgePlace,
  placeLabel,
} from './knowledge-text';
import {
  type CheckedMove,
  type KnowledgeMoveCheck,
  previewMove,
} from './preview-move';

/**
 * Where the check of a move stands, for the place it was asked for; null
 * while the place is the document's own. Save moves only on a `ready` check
 * of the place as it is, which also carries the consent the move is sent with.
 */
export type KnowledgeMoveState =
  | ({ to: string } & (
      | { phase: 'checking' }
      | { phase: 'failed'; reason: string; gone: boolean }
      | ({ phase: 'ready' } & CheckedMove)
    ))
  | null;

/** What the Place field says once the place it names was deleted. */
export const PLACE_GONE = 'This place is gone: pick another.';

/** Whether the daemon refused because the place itself no longer exists. */
export function placeIsGone(err: unknown): boolean {
  const code = daemonErrorCode(err);
  return code === 'NO_PROJECT' || code === 'NO_TEAM';
}

const WAIT_FOR_CHECK = 'Wait for the check of what this move changes.';

/**
 * Whether Save may send the move the form asks for: the preview it was shown
 * when it may, else why not.
 */
export function moveSendable(
  state: KnowledgeMoveState,
  to: string,
): CheckedMove | { held: KnowledgeFieldErrors } {
  if (state === null || state.to !== to || state.phase === 'checking') {
    return { held: { place: WAIT_FOR_CHECK } };
  }
  if (state.phase === 'failed') {
    return {
      held: {
        place: state.gone
          ? PLACE_GONE
          : 'Check what this move changes again before saving.',
      },
    };
  }
  return { preview: state.preview, rename: state.rename };
}

/** Whether a check stands in the way of Save: one that has not answered or failed. */
export function moveHeld(state: KnowledgeMoveState): boolean {
  return state !== null && state.phase !== 'ready';
}

/**
 * What saving would change once the place differs from the document's own,
 * checked again as it changes, once the place is no longer `offered`, or as
 * `recheck` moves on. Where the check stands is `state`, which Save reads.
 */
function MovePreviewField({
  place,
  from,
  check,
  places,
  offered,
  state,
  recheck,
  draft,
}: {
  place: LiveValue<string>;
  from: KnowledgeMoveFrom;
  draft: LiveValue<KnowledgeFormValue>;
  check: KnowledgeMoveCheck;
  places: readonly KnowledgePlace[];
  offered: boolean;
  state: LiveValue<KnowledgeMoveState>;
  recheck: LiveValue<number>;
}): React.JSX.Element | null {
  const to = useLiveValue(place);
  const round = useLiveValue(recheck);
  const shown = useLiveValue(state);
  const rewrites = useLiveValueFact(draft, (value) =>
    rewritesText(value, from),
  );
  const changed = to !== from.place;

  useEffect(() => {
    if (!changed) {
      state.set(null);
      return;
    }
    state.set({ to, phase: 'checking' });
    let current = true;
    previewMove(check, to)
      .then((checked) => {
        if (current) {
          state.set({ to, phase: 'ready', ...checked });
        }
      })
      .catch((err: unknown) => {
        if (current) {
          state.set({
            to,
            phase: 'failed',
            ...(placeIsGone(err)
              ? { gone: true, reason: 'The chosen place no longer exists.' }
              : { gone: false, reason: describeDaemonError(err) }),
          });
        }
      });
    return () => {
      current = false;
    };
  }, [changed, check, to, offered, round, state]);

  if (shown === null) {
    return (
      <div className="@[560px]/form:hidden">
        <KnowledgeMoveResting />
      </div>
    );
  }
  switch (shown.phase) {
    case 'checking':
      return <KnowledgeMoveChecking />;
    case 'failed':
      return (
        <KnowledgeMoveFailed
          reason={shown.reason}
          onCheckAgain={() => recheck.set(recheck.get() + 1)}
        />
      );
    case 'ready':
      return (
        <KnowledgeMovePreview
          preview={shown.preview}
          places={places}
          rewrites={rewrites}
        />
      );
  }
}

export interface KnowledgeFormValue {
  title: string;
  whenToRead: string;
  body: string;
  place: string;
}

/** The document as stored, as a move and its text are compared with it. */
export type KnowledgeMoveFrom = KnowledgeFormValue;

/** Whether saving `value` would replace the stored text, and so leave it in the history. */
export function rewritesText(
  value: KnowledgeFormValue,
  saved: KnowledgeMoveFrom,
): boolean {
  return (
    value.title !== saved.title ||
    value.whenToRead !== saved.whenToRead ||
    value.body !== saved.body
  );
}

export interface KnowledgeFieldErrors {
  title?: string;
  whenToRead?: string;
  place?: string;
  body?: string;
}

/** Drops the refusals an edit makes stale; with none shown, the same object comes back, so typing redraws nothing. */
export function clearErrors(
  current: KnowledgeFieldErrors,
): KnowledgeFieldErrors {
  return Object.keys(current).length === 0 ? current : {};
}

type TextMode = 'write' | 'preview';

/** What a list of documents and an agent's index cannot hold: one line each. */
const LINE_BREAKS = /\s*[\n\r\u2028\u2029]\s*/g;

/** The fields a save may find empty, in the order a refusal takes the focus to the first of them. */
const FIELD_ORDER = ['title', 'whenToRead', 'body'] as const;
const FIELD_IDS = {
  title: 'title',
  whenToRead: 'when',
  body: 'body',
} as const;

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

/** Who a document filed in `place` reaches, said under the field that picks it. */
function readersNote(place: string): string {
  if (place === GLOBAL_PLACE) {
    return 'Every chat can read it.';
  }
  return place.startsWith('team:')
    ? 'Only this team’s chats can read it.'
    : 'Only this project’s chats can read it.';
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
  note,
  htmlFor,
  error,
  errorId,
  className,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  /** A line under the control, in place of which a refusal is shown. */
  note?: string;
  htmlFor?: string;
  error?: string;
  /** Names the error line for a control that points at it. */
  errorId?: string;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col',
        note !== undefined && 'pb-[12px]',
        className,
      )}>
      <div className="mb-[5px] flex min-h-[24px] items-center gap-[6px] text-[12.5px] text-foreground max-sm:text-[13px]">
        <label htmlFor={htmlFor}>{label}</label>
        {hint === undefined ? null : (
          <span className="ml-auto flex items-center gap-[8px] text-hint">
            {hint}
          </span>
        )}
      </div>
      {children}
      <FieldError
        id={errorId}
        className={cn(
          'max-sm:text-[13px]',
          error === undefined && 'text-muted-foreground',
        )}>
        {error ?? note}
      </FieldError>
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
        'type-figures whitespace-nowrap',
        bytes > KNOWLEDGE_BODY_MAX_BYTES && 'text-destructive',
      )}>
      <span className="max-sm:hidden @max-[360px]/form:hidden">
        Markdown ·{' '}
      </span>
      {formatBytes(bytes)}
      <span className="max-sm:hidden @max-[360px]/form:hidden">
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

/**
 * A document's fields, in the document pane. A new one starts in Global and
 * takes its name from its title; an existing one keeps its name, moves to
 * another place when saved, and shows what that changes before the save. The text opens as a plain editor without a preview pane (a live
 * preview re-renders a 256 KB document on every key); Preview draws it only
 * when pressed. Save is the head's button, submitting this form by its id.
 */
export function KnowledgeForm({
  formId,
  draft,
  places,
  names = places,
  isNew,
  errors,
  onEdit,
  onSubmit,
  move,
}: {
  formId: string;
  /** The fields, held by the screen as a store: typing redraws the field typed in, not the form. */
  draft: LiveValue<KnowledgeFormValue>;
  places: readonly KnowledgePlace[];
  /** The same with the draft's place always among them, a deleted one by its last name (`usePlaceNames`). */
  names?: readonly KnowledgePlace[];
  isNew: boolean;
  /** What the daemon refused, on the field it belongs to. */
  errors: KnowledgeFieldErrors;
  /** Every edit, so the screen drops the refusals it holds. */
  onEdit: () => void;
  onSubmit: () => void;
  /**
   * An existing document's move: the document as stored, the check a new
   * place goes through before the save, and where that check stands. Absent
   * for a new document.
   */
  move?: {
    saved: KnowledgeMoveFrom;
    check: KnowledgeMoveCheck;
    state: LiveValue<KnowledgeMoveState>;
    recheck: LiveValue<number>;
  };
}): React.JSX.Element {
  const id = useId();
  const [local, setLocal] = useState<KnowledgeFieldErrors>({});
  const [mode, setMode] = useState<TextMode>('write');
  const fields = useMemo(
    () => ({
      title: liveField(draft, 'title'),
      whenToRead: liveField(draft, 'whenToRead'),
      body: liveField(draft, 'body'),
      place: liveField(draft, 'place'),
    }),
    [draft],
  );
  const place = useLiveValue(fields.place);
  const deletedName = names.find(({ key }) => key === place)?.deletedName;
  const shown = { ...errors, ...local };

  const edited = (): void => {
    setLocal(clearErrors);
    onEdit();
  };

  return (
    <form
      id={formId}
      data-slot="knowledge-form"
      className="@container/form flex min-w-0 flex-col max-sm:[&_input]:h-touch"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const empty = refuseEmpty(draft.get());
        setLocal(empty);
        const first = FIELD_ORDER.find((name) => empty[name] !== undefined);
        if (first === undefined) {
          onSubmit();
        } else {
          document.getElementById(`${id}-${FIELD_IDS[first]}`)?.focus();
        }
      }}>
      <div className="flex min-w-0 flex-col">
        <FormField label="Title" htmlFor={`${id}-title`} error={shown.title}>
          <LiveInput
            id={`${id}-title`}
            text={fields.title}
            maxLength={KNOWLEDGE_TITLE_MAX_CHARS}
            aria-invalid={shown.title !== undefined}
            onChange={edited}
          />
        </FormField>
        <FormField
          label="When to read"
          htmlFor={`${id}-when`}
          note="Agents choose what to read by this line."
          error={shown.whenToRead}>
          <LiveTextarea
            id={`${id}-when`}
            text={fields.whenToRead}
            maxLength={KNOWLEDGE_WHEN_MAX_CHARS}
            aria-invalid={shown.whenToRead !== undefined}
            className="min-h-[76px] [field-sizing:content]"
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
              }
            }}
            onChange={(event) => {
              const single = event.target.value.replace(LINE_BREAKS, ' ');
              if (single !== event.target.value) {
                fields.whenToRead.set(single);
              }
              edited();
            }}
          />
        </FormField>
        {/* The check of a move has room of its own whether it runs or not, so the text under it stays put. */}
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-[16px] @[560px]/form:min-h-[98px] @[560px]/form:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
          <FormField
            label="Who can read it"
            note={deletedName === undefined ? readersNote(place) : undefined}
            htmlFor={`${id}-place`}
            error={shown.place}
            errorId={`${id}-place-error`}>
            <Select
              id={`${id}-place`}
              aria-label="Who can read it"
              groups={placeGroups(places)}
              side="bottom"
              className="h-[32px] max-sm:h-touch"
              value={place}
              placeholder={placeLabel(place, names)}
              triggerLabel={
                deletedName === undefined ? undefined : (
                  <DeletedPlaceName name={deletedName} />
                )
              }
              aria-invalid={shown.place !== undefined}
              aria-describedby={`${id}-place-error`}
              onValueChange={(next) => {
                fields.place.set(next);
                edited();
              }}
            />
          </FormField>
          {isNew || move === undefined ? null : (
            <MovePreviewField
              place={fields.place}
              from={move.saved}
              draft={draft}
              check={move.check}
              places={names}
              offered={places.some(({ key }) => key === place)}
              state={move.state}
              recheck={move.recheck}
            />
          )}
        </div>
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
