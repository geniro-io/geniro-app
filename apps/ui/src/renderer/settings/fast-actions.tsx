import { Pencil, Plus, Trash2, Zap } from 'lucide-react';
import * as React from 'react';

import type { FastAction } from '../../shared/contracts';
import {
  MAX_FAST_ACTION_NAME,
  MAX_FAST_ACTION_TEXT,
  MAX_FAST_ACTIONS,
} from '../../shared/contracts';
import { EmptyState } from '../components/empty-state';
import { ErrorBanner } from '../components/error-banner';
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
import { Row, RowText } from '../components/ui/row';
import {
  PHONE_TOUCH_CLUSTER_CLASS,
  PHONE_TOUCH_REACH_CLASS,
} from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';

/** Everything about an action except its identity. */
export type FastActionDraft = Omit<FastAction, 'id'>;

/** A save held back because the action was changed elsewhere under the edit. */
export interface FastActionConflict {
  /** Puts the version saved elsewhere in the editor, or closes it when that one was deleted. */
  reload: () => void;
}

const EMPTY_DRAFT: FastActionDraft = { name: '', description: '' };

const SHOWN_LIMIT = 8;

const NAME_REQUIRED = 'Give the action a name.';

/**
 * Fast actions — the user's own buttons for writing a message.
 *
 * An action is a NAME and a DESCRIPTION and nothing else. Pressing its button
 * under the composer writes the description into the message box; it chooses no
 * folder, no agent and no model, so the same action is usable under whatever
 * setup the composer already carries.
 *
 * This is the second shape of the feature. The first bundled a whole new-chat
 * setup into each action — folder, branch, agent, model, approval mode — and
 * that was wrong twice over: it made every action usable in exactly one
 * configuration, and it gave the run's setup a second, invisible source that
 * moved chips the user had set by hand. The editor below is what is left once
 * that is taken out, and the smallness is the point rather than an omission.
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
  /** The row whose Delete has been pressed once — the second press commits. */
  const [confirmingDelete, setConfirmingDelete] = React.useState<string | null>(
    null,
  );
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
      setError('Write what pressing this action should say.');
      return;
    }
    // Refuse here what the IPC schema would refuse anyway. That boundary
    // rejects the WHOLE settings patch by throwing, so without these guards an
    // over-long name or a 51st entry closes the editor, shows the row from
    // React state, and writes nothing.
    if (name.length > MAX_FAST_ACTION_NAME) {
      setError(
        `That name is ${name.length} characters — keep it to ${MAX_FAST_ACTION_NAME}.`,
      );
      return;
    }
    if (description.length > MAX_FAST_ACTION_TEXT) {
      setError(
        `That description is ${description.length} characters — keep it to ${MAX_FAST_ACTION_TEXT}.`,
      );
      return;
    }
    if (editing.id === null && actions.length >= MAX_FAST_ACTIONS) {
      setError(
        `You already have ${MAX_FAST_ACTIONS} actions — delete one before adding another.`,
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

  return (
    <SettingsGroups>
      <SettingsGroup
        title="Your actions"
        count={
          editing || !listed ? null : `${actions.length} of ${MAX_FAST_ACTIONS}`
        }
        help="A fast action is a message you write once and reuse, like “Review the branch and report findings”. Its button appears under the message box on the new-chat screen. Pressing it writes the text into the message box and sends nothing, so you can still edit it, add to it, or change the agent before you send."
        actions={
          editing || !listed ? undefined : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Write a new fast action: a name for its button and the text it puts in the message box."
              onClick={openNew}>
              <Plus className="size-4" />
              New action
            </Button>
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
            onCommit={commit}
          />
        ) : listed ? (
          // `overflow-hidden` so a row's hover fill clips to the card's radius.
          // Safe here and NOT on `SettingsPanel`, whose rows can hold a `Select`
          // whose panel would then be cut off.
          <SettingsList className="overflow-hidden">
            {shown.map((action) => (
              <FastActionRow
                key={action.id}
                action={action}
                confirmingDelete={confirmingDelete === action.id}
                onEdit={() => {
                  setConfirmingDelete(null);
                  openAction(action);
                }}
                onDeletePress={() => setConfirmingDelete(action.id)}
                onDeleteCancel={() => setConfirmingDelete(null)}
                onDeleteConfirm={() => {
                  setConfirmingDelete(null);
                  onDelete(action.id);
                }}
              />
            ))}
          </SettingsList>
        ) : (
          <SettingsPanel>
            <EmptyState
              icon={<Zap className="size-[18px]" />}
              heading="No fast actions yet"
              actions={
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  title="Write a new fast action: a name for its button and the text it puts in the message box."
                  onClick={openNew}>
                  <Plus className="size-4" />
                  New action
                </Button>
              }>
              Name one and write what it should say — its button appears under
              the composer.
            </EmptyState>
          </SettingsPanel>
        )}
        {editing ? null : (
          <ShowAllButton
            total={actions.length}
            limit={SHOWN_LIMIT}
            expanded={expanded}
            onToggle={() => setExpanded(!expanded)}
            noun="actions"
          />
        )}
      </SettingsGroup>
    </SettingsGroups>
  );
}

/** One fast action: what it says, and the two things you can do to it. */
function FastActionRow({
  action,
  confirmingDelete,
  onEdit,
  onDeletePress,
  onDeleteCancel,
  onDeleteConfirm,
}: {
  action: FastAction;
  confirmingDelete: boolean;
  onEdit: () => void;
  onDeletePress: () => void;
  onDeleteCancel: () => void;
  onDeleteConfirm: () => void;
}): React.JSX.Element {
  return (
    <li className="min-h-row px-[14px] py-[10px] transition-colors duration-fast is-hover:bg-accent">
      <Row>
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit the fast action “${action.name}”`}
          title={action.description}
          className="flex min-w-0 flex-1 flex-col items-start gap-[2px] text-left focus-outline">
          <RowText className="w-full text-[13px] font-medium text-foreground">
            {action.name}
          </RowText>
          {/* The first line of what it writes. Truncated at the END: a sentence
              is identified by its opening, so the tail is the half to lose. */}
          <RowText className="w-full text-[12.5px] text-muted-foreground">
            {action.description}
          </RowText>
        </button>
        {confirmingDelete ? (
          // Two presses rather than a nested dialog, which would fight this one
          // for the focus trap. Keep is not decoration: the confirm button
          // takes the icons' place under the pointer, so a double-click would
          // otherwise land straight on it.
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Keep ${action.name}`}
              title="Keep this action and do not delete it."
              onClick={onDeleteCancel}>
              Keep
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              aria-label={`Confirm delete ${action.name}`}
              title="Delete this action for good."
              onClick={onDeleteConfirm}>
              Delete
            </Button>
          </>
        ) : (
          <span
            data-slot="fast-action-controls"
            className={cn(
              'flex shrink-0 items-center gap-[8px]',
              PHONE_TOUCH_CLUSTER_CLASS,
            )}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={PHONE_TOUCH_REACH_CLASS}
              aria-label={`Edit ${action.name}`}
              title="Change this action’s name or text."
              onClick={onEdit}>
              <Pencil className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={PHONE_TOUCH_REACH_CLASS}
              aria-label={`Delete ${action.name}`}
              title="Delete this action. You are asked once more first."
              onClick={onDeletePress}>
              <Trash2 className="size-4" />
            </Button>
          </span>
        )}
      </Row>
    </li>
  );
}

/** Two fields, because an action is two things. */
function FastActionEditor({
  draft,
  isNew,
  nameError,
  conflict,
  onCancel,
  onCommit,
}: {
  draft: LiveValue<FastActionDraft>;
  isNew: boolean;
  nameError: string | null;
  conflict: 'changed' | 'deleted' | null;
  onCancel: () => void;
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
          <span className="flex items-baseline justify-between gap-[8px] text-[12.5px] font-medium">
            Name
            <FastActionCount
              draft={draft}
              field="name"
              max={MAX_FAST_ACTION_NAME}
            />
          </span>
          <LiveInput
            text={name}
            placeholder="Name"
            aria-label="Fast action name"
            aria-invalid={nameError !== null}
            maxLength={MAX_FAST_ACTION_NAME}
          />
          <span
            data-slot="fast-action-name-error"
            aria-live="polite"
            className="min-h-[17px] text-[12px] leading-[17px] text-destructive">
            {nameError}
          </span>
        </label>

        {/* `ExpandableTextarea` rather than a bare one: this is a whole brief, and
            the corner ⤢ opens it in the markdown editor. */}
        <label className="flex flex-col gap-[6px]">
          <span className="flex items-baseline justify-between gap-[8px] text-[12.5px] font-medium">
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

        <div className="flex items-center justify-end gap-[8px] pt-[2px]">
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
                ? 'Add this action to your list.'
                : 'Save your changes to this action.'
            }
            onClick={onCommit}>
            {isNew ? 'Add action' : 'Save'}
          </Button>
        </div>
        {/* Last in the form, so it moves no field. */}
        {conflict === null ? null : (
          <ErrorBanner
            tone="warning"
            size="sm"
            message={
              conflict === 'deleted'
                ? 'Not saved: this action was deleted elsewhere while you edited it. Save again to put it back with your text.'
                : 'Not saved: this action was changed elsewhere while you edited it. Save again to replace that version with yours.'
            }
          />
        )}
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
}): React.JSX.Element {
  const length = useLiveValueFact(draft, (current) => current[field].length);
  return (
    <span className="text-[12px] font-normal text-hint tabular-nums">
      {`${length.toLocaleString('en-US')} / ${max.toLocaleString('en-US')}`}
    </span>
  );
}
