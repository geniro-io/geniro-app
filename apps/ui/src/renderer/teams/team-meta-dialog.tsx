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
import { Stepper } from '../components/ui/stepper';
import { Switch } from '../components/ui/switch';
import { cn } from '../components/ui/utils';
import { ChangedElsewhereNotice } from './changed-elsewhere-notice';
import type { TeamMeta } from './team-doc';

/** Where a newly switched-on limit starts: low enough to mean something. */
const DEFAULT_MAX_ACTIVE_TURNS = 4;

const CLASH_FIELDS = [
  ['name', 'name'],
  ['description', 'description'],
  ['limit', 'agents working at once'],
] as const;

/**
 * The one team-meta form (name, optional description, optional cap on
 * member turns working at once), shared by BOTH meta flows so they stay
 * identical: "New team" (empty form; Create persists a fresh team) and
 * the builder's "Change team" (form prefilled from the open team; Save
 * persists the new meta). Submit hands the trimmed meta to the caller; Cancel
 * changes nothing.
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
  maxActiveTurnsCeiling,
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
  /**
   * This Mac's ceiling on agent turns working at once in one run
   * (`GET /v1/capabilities`) — what no limit means, and the most a limit can
   * be set to. Null until it is read.
   */
  maxActiveTurnsCeiling: number | null;
  /** The rest is the base team's, for a team based on another. */
  nameOnly?: boolean;
  onClose: () => void;
  onSubmit: (meta: TeamMeta) => void;
}): React.JSX.Element {
  const name = useOwnLiveValue('');
  const description = useOwnLiveValue('');
  // Off = no limit of the team's own: the run goes up to the ceiling.
  const [limited, setLimited] = useState(false);
  const [maxActiveTurns, setMaxActiveTurns] = useState(
    DEFAULT_MAX_ACTIVE_TURNS,
  );

  const prefilled = useRef<{
    name: string;
    description: string;
    limit: number | undefined;
  } | null>(null);
  /** The fields typed here that were also saved elsewhere meanwhile. */
  const [clashes, setClashes] = useState<readonly string[]>([]);
  const limit = useRef<number | undefined>(undefined);
  limit.current = limited ? maxActiveTurns : undefined;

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
      limit: initial?.maxActiveTurns,
    };
    const held = prefilled.current;
    prefilled.current = next;
    const typed = {
      name: name.get(),
      description: description.get(),
      limit: limit.current,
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
    if (held === null || limit.current === held.limit) {
      setLimited(next.limit !== undefined);
      setMaxActiveTurns(next.limit ?? DEFAULT_MAX_ACTIVE_TURNS);
    }
  }, [
    open,
    initial?.name,
    initial?.description,
    initial?.maxActiveTurns,
    name,
    description,
  ]);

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
            ...(limited ? { maxActiveTurns } : {}),
          });
        }}>
        <Field label="Name" htmlFor="team-name">
          <LiveInput id="team-name" text={name} placeholder="Review team" />
        </Field>
        {nameOnly ? null : (
          <>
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
            <Field
              label="Agents working at once"
              htmlFor="team-limit-turns"
              hint="How many agent calls of a run may work at the same time, at any depth; the rest wait their turn.">
              <div className="flex min-h-[34px] items-center justify-between gap-x-[10px] gap-y-[4px] max-sm:flex-wrap">
                <label
                  htmlFor="team-limit-turns"
                  className="flex min-w-0 items-center gap-2 text-sm max-sm:min-h-[34px]">
                  <Switch
                    id="team-limit-turns"
                    checked={limited}
                    onCheckedChange={setLimited}
                  />
                  <span className="truncate">
                    {limited ? 'Limited to' : 'No limit of its own'}
                  </span>
                </label>
                {limited ? (
                  <Stepper
                    value={maxActiveTurns}
                    min={1}
                    // Until the ceiling is read, the value can go down but not up.
                    max={maxActiveTurnsCeiling ?? maxActiveTurns}
                    aria-label="Agents working at once"
                    onChange={setMaxActiveTurns}
                  />
                ) : null}
                <span
                  data-slot="max-active-turns-ceiling"
                  className={cn(
                    'text-sm text-muted-foreground tabular-nums max-sm:w-full',
                    limited && 'sm:hidden',
                  )}>
                  {maxActiveTurnsCeiling === null
                    ? 'this Mac’s ceiling'
                    : `up to ${maxActiveTurnsCeiling}, this Mac’s ceiling`}
                </span>
              </div>
            </Field>
          </>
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
