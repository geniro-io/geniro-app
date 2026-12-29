import { useEffect, useRef, useState } from 'react';

import { ErrorText } from '../components/error-text';
import { Field } from '../components/field';
import { LiveInput, LiveTextarea } from '../components/live-text-fields';
import {
  type LiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from '../components/live-value';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { ChangedElsewhereNotice } from './changed-elsewhere-notice';
import type { TeamMeta } from './team-doc';

const CLASH_FIELDS = [
  ['name', 'name'],
  ['description', 'description'],
] as const;

/**
 * A team's name and optional description, prefilled from the open team. Save
 * hands the trimmed texts to the caller; Cancel changes nothing.
 */
export function TeamMetaDialog({
  open,
  busy,
  error,
  heldReason = null,
  heldAction,
  title,
  submitLabel,
  initial,
  nameOnly = false,
  onClose,
  onSubmit,
}: {
  open: boolean;
  busy: boolean;
  error?: string | null;
  /** Why the team cannot be written right now; Save is off while it stands. */
  heldReason?: string | null;
  /** What makes the team writable again, offered beside `heldReason`; what is typed stays. */
  heldAction?: { label: string; busy: boolean; onPress: () => void };
  title: string;
  submitLabel: string;
  /** Prefill for editing an existing team's meta; omit for a blank form. */
  initial?: TeamMeta;
  /** The rest is the base team's, for a team based on another. */
  nameOnly?: boolean;
  onClose: () => void;
  onSubmit: (meta: TeamMeta) => void;
}): React.JSX.Element {
  const name = useOwnLiveValue('');
  const description = useOwnLiveValue('');

  const prefilled = useRef<{
    name: string;
    description: string;
  } | null>(null);
  /** The fields typed here that were also saved elsewhere meanwhile. */
  const [clashes, setClashes] = useState<readonly string[]>([]);

  // A reopened dialog starts from `initial` (or blank) — never from the
  // previous visit's abandoned draft.
  useEffect(() => {
    if (!open) {
      prefilled.current = null;
      return;
    }
    const next = {
      name: initial?.name ?? '',
      description: initial?.description ?? '',
    };
    const held = prefilled.current;
    prefilled.current = next;
    const typed = {
      name: name.get(),
      description: description.get(),
    };
    setClashes((shown) =>
      held === null
        ? []
        : CLASH_FIELDS.filter(
            ([field, label]) =>
              typed[field] !== next[field] &&
              (shown.includes(label) ||
                (typed[field] !== held[field] && next[field] !== held[field])),
          ).map(([, label]) => label),
    );
    if (held === null || name.get() === held.name) {
      name.set(next.name);
    }
    if (held === null || description.get() === held.description) {
      description.set(next.description);
    }
  }, [open, initial?.name, initial?.description, name, description]);

  const canSubmit = !busy && heldReason === null;

  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSubmit || name.get().trim().length === 0) {
            return;
          }
          const trimmedDescription = description.get().trim();
          onSubmit({
            name: name.get().trim(),
            ...(trimmedDescription ? { description: trimmedDescription } : {}),
          });
        }}>
        <Field label="Name" htmlFor="team-name">
          <LiveInput id="team-name" text={name} placeholder="Review team" />
        </Field>
        {nameOnly ? null : (
          <Field
            label="Description"
            htmlFor="team-description"
            hint="Optional — shown on the team's library card.">
            <LiveTextarea
              id="team-description"
              text={description}
              rows={3}
              placeholder="What this agent team does…"
            />
          </Field>
        )}
        {heldReason === null ? null : heldAction === undefined ? (
          <p role="status" className="m-0 type-meta text-attention">
            {heldReason}
          </p>
        ) : (
          <ChangedElsewhereNotice
            label={heldReason}
            action={heldAction.label}
            busy={heldAction.busy}
            onReload={heldAction.onPress}
          />
        )}
        {clashes.length === 0 ? null : (
          <p role="status" className="m-0 type-meta text-attention">
            Also changed elsewhere: {clashes.join(', ')}. Save keeps yours,
            Cancel keeps theirs.
          </p>
        )}
        {error ? <ErrorText>{error}</ErrorText> : null}
        <div data-keyboard-actions="" className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <SubmitButton
            name={name}
            busy={busy}
            held={heldReason !== null}
            submitLabel={submitLabel}
          />
        </div>
      </form>
    </Dialog>
  );
}

function SubmitButton({
  name,
  busy,
  held,
  submitLabel,
}: {
  name: LiveValue<string>;
  busy: boolean;
  held: boolean;
  submitLabel: string;
}): React.JSX.Element {
  const empty = useLiveValueFact(name, (text) => text.trim().length === 0);
  return (
    <Button type="submit" busy={busy} disabled={empty || held}>
      {submitLabel}
    </Button>
  );
}
