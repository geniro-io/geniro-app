import { ChevronRight, Plus, Zap } from 'lucide-react';
import * as React from 'react';

import type { FastAction } from '../../shared/contracts';
import {
  MAX_FAST_ACTION_NAME,
  MAX_FAST_ACTION_TEXT,
  MAX_FAST_ACTIONS,
} from '../../shared/contracts';
import { ConfirmActionButton } from '../components/confirm-action-button';
import { CREATE_PILL_ROOM, CreatePill } from '../components/create-pill';
import { EmptyState } from '../components/empty-state';
import { ErrorText } from '../components/error-text';
import { LiveExpandableTextarea } from '../components/expandable-textarea';
import { LiveInput } from '../components/live-text-fields';
import {
  createLiveValue,
  liveField,
  type LiveValue,
  useLiveValueFact,
} from '../components/live-value';
import { keepIfSame } from '../components/same-read';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import { SettingsList, SettingsPanel } from '../components/settings-panel';
import { ShowAllButton, useShowAll } from '../components/show-all';
import { Button } from '../components/ui/button';
import { RowText } from '../components/ui/row';
import { useLatestCallback } from '../components/use-latest-callback';
import { FAST_ACTIONS_SETTINGS } from './catalog/fast-actions';

/** Everything about an action except its identity. */
export type FastActionDraft = Omit<FastAction, 'id'>;

/** A save held back because the action was changed elsewhere under the edit. */
export interface FastActionConflict {
  /** Puts the version saved elsewhere in the editor, or closes it when that one was deleted. */
  reload: () => void;
}

const EMPTY_DRAFT: FastActionDraft = { name: '', description: '' };

const SHOWN_LIMIT = 8;

/** The list says how many of the most it may hold only from here on. */
const COUNT_FROM = 40;
/** A field says its length only once this much of it is used. */
const LENGTH_FROM = 0.8;

const NAME_REQUIRED = 'Give the prompt a name.';

/**
 * Saved prompts: the user's own texts for a message. Each is a name and a text
 * and nothing else; picking it under the composer's + writes the text into the
 * message box, so it is usable under whatever setup the composer carries. A
 * press on a row opens its editor, which also deletes it.
 */
export function FastActionsPane({
  actions,
  onSave,
  onDelete,
  onConflict,
}: {
  actions: readonly FastAction[];
  /** Create when the id is null, replace when it names an existing entry. */
  onSave: (draft: FastActionDraft, id: string | null) => void;
  onDelete: (id: string) => void;
  /** Set while the open edit is held back by one saved elsewhere, null once it is not. */
  onConflict?: (conflict: FastActionConflict | null) => void;
}): React.JSX.Element {
  /**
   * `null` is the list; anything else is the editor, carrying the id it will
   * save back to (`null` for an action that does not exist yet).
   */
  const [editing, setEditing] = React.useState<{
    id: string | null;
    draft: LiveValue<FastActionDraft>;
    /** The stored action the edit started from. */
    opened: FastAction | null;
    conflict: 'changed' | 'deleted' | null;
  } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [nameError, setNameError] = React.useState<string | null>(null);
  const { shown, expanded, setExpanded } = useShowAll(actions, SHOWN_LIMIT);

  const openNew = (): void => {
    setError(null);
    setNameError(null);
    setEditing({
      id: null,
      draft: createLiveValue(EMPTY_DRAFT),
      opened: null,
      conflict: null,
    });
  };
  const openAction = (action: FastAction): void => {
    const { id, ...draft } = action;
    setError(null);
    setNameError(null);
    setEditing({
      id,
      draft: createLiveValue(draft),
      opened: action,
      conflict: null,
    });
  };

  const conflict = editing?.conflict ?? null;
  const reload = useLatestCallback((): void => {
    const stored = actions.find((action) => action.id === editing?.id);
    if (stored === undefined) {
      setEditing(null);
    } else {
      openAction(stored);
    }
  }, []);
  React.useEffect(() => {
    if (conflict === null) {
      return undefined;
    }
    onConflict?.({ reload });
    return () => onConflict?.(null);
  }, [conflict, reload, onConflict]);

  const commit = useLatestCallback((): void => {
    if (!editing) {
      return;
    }
    const draft = editing.draft.get();
    const name = draft.name.trim();
    const description = draft.description.trim();
    if (name === '') {
      setNameError(NAME_REQUIRED);
      return;
    }
    if (description === '') {
      setError('Write what the prompt says.');
      return;
    }
    // Refuse here what the IPC schema would refuse anyway. That boundary
    // rejects the WHOLE settings patch by throwing, so without these guards an
    // over-long name or a 51st entry closes the editor, shows the row from
    // React state, and writes nothing.
    if (name.length > MAX_FAST_ACTION_NAME) {
      setError(
        `That name is ${name.length} characters, the most is ${MAX_FAST_ACTION_NAME}.`,
      );
      return;
    }
    if (description.length > MAX_FAST_ACTION_TEXT) {
      setError(
        `That text is ${description.length} characters, the most is ${MAX_FAST_ACTION_TEXT}.`,
      );
      return;
    }
    if (editing.id === null && actions.length >= MAX_FAST_ACTIONS) {
      setError(
        `You already have ${MAX_FAST_ACTIONS} prompts. Delete one before adding another.`,
      );
      return;
    }
    if (editing.opened !== null) {
      const { opened } = editing;
      const stored = actions.find((action) => action.id === opened.id) ?? null;
      if (keepIfSame<FastAction | null>(opened, stored) !== opened) {
        setError(null);
        setNameError(null);
        setEditing({
          ...editing,
          opened: stored,
          conflict: stored === null ? 'deleted' : 'changed',
        });
        return;
      }
    }
    // Clear the refusal this save just resolved. The message renders above the
    // LIST as well as the editor, so a stale one sits over the row that proves
    // it wrong — the user is told to name an action that is on screen carrying
    // its name.
    setError(null);
    setNameError(null);
    onSave({ name, description }, editing.id);
    if (editing.id === null) {
      setExpanded(true);
    }
    setEditing(null);
  }, [editing, actions, onSave, setExpanded]);

  const listed = actions.length > 0;

  const newButton = (variant: 'default' | 'secondary'): React.JSX.Element => (
    <Button
      type="button"
      variant={variant}
      size="sm"
      title="Write a new prompt: its name in the + menu and the text it puts in the message field."
      onClick={openNew}>
      <Plus aria-hidden="true" />
      New prompt
    </Button>
  );

  return (
    <SettingsGroups
      className={listed && editing === null ? CREATE_PILL_ROOM : undefined}>
      <SettingsGroup
        title={
          editing === null
            ? FAST_ACTIONS_SETTINGS.prompts.label
            : editing.id === null
              ? 'New prompt'
              : 'Edit prompt'
        }
        settingId={FAST_ACTIONS_SETTINGS.prompts.id}
        count={
          editing !== null || actions.length < COUNT_FROM
            ? null
            : `${actions.length} of ${MAX_FAST_ACTIONS}`
        }
        actions={
          editing !== null || !listed ? undefined : (
            <span className="max-sm:hidden">{newButton('secondary')}</span>
          )
        }>
        {error ? <ErrorText>{error}</ErrorText> : null}
        {editing ? (
          <FastActionEditor
            draft={editing.draft}
            isNew={editing.id === null}
            nameError={nameError}
            conflict={conflict}
            onCancel={() => {
              setError(null);
              setNameError(null);
              setEditing(null);
            }}
            onDelete={() => {
              if (editing.id !== null) {
                onDelete(editing.id);
              }
              setError(null);
              setNameError(null);
              setEditing(null);
            }}
            onCommit={commit}
          />
        ) : listed ? (
          // Clipped so a row's hover fill keeps to the card's radius.
          <SettingsList className="overflow-hidden">
            {shown.map((action) => (
              <li key={action.id}>
                <button
                  type="button"
                  onClick={() => openAction(action)}
                  aria-label={`Edit the prompt “${action.name}”`}
                  title={action.description}
                  className="flex min-h-[54px] w-full items-center gap-[12px] px-[14px] py-[8px] text-left transition-colors duration-fast ease-standard focus-outline -outline-offset-2 is-hover:bg-accent max-sm:min-h-[60px]">
                  <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                    <RowText className="w-full text-[13px] font-medium text-foreground max-sm:text-[15px]">
                      {action.name}
                    </RowText>
                    <RowText className="w-full text-[12.5px] text-muted-foreground max-sm:text-[13px]">
                      {action.description}
                    </RowText>
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-[16px] shrink-0 text-hint"
                  />
                </button>
              </li>
            ))}
          </SettingsList>
        ) : (
          <SettingsPanel>
            <EmptyState
              icon={<Zap className="size-[18px]" />}
              heading="No saved prompts yet"
              actions={newButton('default')}>
              Save a message you send often. You find it under + in the message
              field of a chat.
            </EmptyState>
          </SettingsPanel>
        )}
        {editing ? null : (
          <ShowAllButton
            total={actions.length}
            limit={SHOWN_LIMIT}
            expanded={expanded}
            onToggle={() => setExpanded(!expanded)}
            noun="prompts"
          />
        )}
      </SettingsGroup>
      {listed && editing === null ? (
        <CreatePill label="New prompt" onPress={openNew} />
      ) : null}
    </SettingsGroups>
  );
}

/** Two fields, because a prompt is two things. */
function FastActionEditor({
  draft,
  isNew,
  nameError,
  conflict,
  onCancel,
  onDelete,
  onCommit,
}: {
  draft: LiveValue<FastActionDraft>;
  isNew: boolean;
  nameError: string | null;
  conflict: 'changed' | 'deleted' | null;
  onCancel: () => void;
  onDelete: () => void;
  onCommit: () => void;
}): React.JSX.Element {
  const name = React.useMemo(() => liveField(draft, 'name'), [draft]);
  const description: LiveValue<string> = React.useMemo(
    () => ({
      get: () => draft.get().description,
      set: (next) =>
        draft.set((current) => ({
          ...current,
          // Capped where it is TYPED as well as where it is saved: the
          // editor refuses the save, so someone who has pasted 6000
          // characters would otherwise learn that only on Save.
          description: (typeof next === 'function'
            ? next(current.description)
            : next
          ).slice(0, MAX_FAST_ACTION_TEXT),
        })),
      subscribe: draft.subscribe,
    }),
    [draft],
  );
  return (
    <SettingsPanel>
      <div className="flex min-w-0 flex-col gap-[10px] px-[14px] py-[14px]">
        <label className="flex flex-col gap-[6px]">
          <span className="flex items-baseline justify-between gap-[8px] text-[12.5px] font-medium max-sm:text-[13px]">
            Name
            {/* The refusal stands in the label's line, so the fields under it never move. */}
            <span
              data-slot="fast-action-name-error"
              aria-live="polite"
              className="text-[12px] font-normal text-destructive max-sm:text-[13px]">
              {nameError}
            </span>
            {nameError === null ? (
              <FastActionCount
                draft={draft}
                field="name"
                max={MAX_FAST_ACTION_NAME}
              />
            ) : null}
          </span>
          <LiveInput
            text={name}
            className="max-sm:h-touch"
            placeholder="Name"
            aria-label="Prompt name"
            aria-invalid={nameError !== null}
            maxLength={MAX_FAST_ACTION_NAME}
          />
        </label>

        {/* `ExpandableTextarea` rather than a bare one: this is a whole brief, and
            the corner ⤢ opens it in the markdown editor. */}
        <label className="flex flex-col gap-[6px]">
          <span className="flex items-baseline justify-between gap-[8px] text-[12.5px] font-medium max-sm:text-[13px]">
            What it says
            <FastActionCount
              draft={draft}
              field="description"
              max={MAX_FAST_ACTION_TEXT}
            />
          </span>
          <LiveExpandableTextarea
            text={description}
            rows={4}
            title="What it says"
            placeholder="Review what changed on this branch and report findings."
          />
        </label>

        {/* Two text lines tall with or without the refusal, so the card never grows. */}
        <div
          data-slot="fast-action-footer"
          className="flex min-h-[32px] items-center justify-end gap-[8px] max-sm:[&_[data-slot=button]]:h-touch">
          {isNew || conflict !== null ? null : (
            <span className="mr-auto">
              <ConfirmActionButton
                variant="ghost"
                className="text-destructive"
                title="Delete this prompt. You are asked first."
                question="Delete this prompt?"
                description="It goes from the + menu of the message field too. This cannot be undone."
                confirmLabel="Delete"
                busyLabel="Deleting…"
                onConfirm={async () => onDelete()}>
                Delete
              </ConfirmActionButton>
            </span>
          )}
          {conflict === null ? null : (
            <ErrorText className="min-w-0 flex-1 text-[12px] leading-[16px] text-attention max-sm:text-[13px]">
              {conflict === 'deleted'
                ? 'Not saved: it was deleted. Save again to put it back.'
                : 'Not saved: it was changed. Save again to replace it.'}
            </ErrorText>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title="Close the editor without saving."
            onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            title={
              isNew
                ? 'Add this prompt to your list.'
                : 'Save your changes to this prompt.'
            }
            onClick={onCommit}>
            {isNew ? 'Add' : 'Save'}
          </Button>
        </div>
      </div>
    </SettingsPanel>
  );
}

/** The text's length, drawn by itself so that typing redraws only this count. */
function FastActionCount({
  draft,
  field,
  max,
}: {
  draft: LiveValue<FastActionDraft>;
  field: keyof FastActionDraft;
  max: number;
}): React.JSX.Element | null {
  const length = useLiveValueFact(draft, (current) => current[field].length);
  if (length < max * LENGTH_FROM) {
    return null;
  }
  return (
    <span className="text-[12px] font-normal text-hint tabular-nums max-sm:text-[13px]">
      {`${length.toLocaleString('en-US')} / ${max.toLocaleString('en-US')}`}
    </span>
  );
}
