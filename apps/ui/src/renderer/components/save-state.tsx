import { cva } from 'class-variance-authority';
import { Check, TriangleAlert } from 'lucide-react';
import * as React from 'react';

import { Button } from './ui/button';
import { Spinner } from './ui/spinner';

export type SaveStateKind =
  'saved' | 'saving' | 'error' | 'changed-elsewhere' | 'chat-working';

/** How long Saved stays in sight on a page that `fades` it. */
export const SAVED_SHOWN_MS = 2000;

const wordVariants = cva(
  'col-start-1 row-start-1 flex min-w-0 items-center gap-[5px] whitespace-nowrap type-meta max-sm:text-[13px] transition-[opacity,visibility] duration-fast ease-standard',
  {
    variants: {
      tone: {
        hint: 'text-hint',
        attention: 'text-attention',
      },
      active: {
        true: 'visible opacity-100',
        false: 'invisible opacity-0',
      },
    },
    defaultVariants: { tone: 'hint', active: false },
  },
);

/**
 * One line that says whether the page's edits are saved. Saved and Saving… share
 * one grid cell, so swapping between them moves nothing and the box keeps the
 * width of the wider one. A held state — `chat-working` (autosave held while a
 * chat's agent changes the same thing, with Open chat when `onOpenChat` is given),
 * `error` (Retry, when `onRetry` is given) and `changed-elsewhere` (Reload) — is
 * mounted only while it is the state, so it takes width only while shown; in a
 * row too narrow for it, its words give way with an ellipsis and its button keeps
 * its width. `errorReason` follows Not saved after a dash when the page knows why.
 * With `fades`, Saved answers a save for two seconds and then leaves its place
 * empty; every other state stays as long as it is true.
 */
export function SaveState({
  state,
  onRetry,
  onReload,
  onOpenChat,
  chatWorkingLabel = 'A chat is changing this',
  elsewhereLabel = 'Changed elsewhere',
  reloadLabel = 'Reload',
  reloading = false,
  errorReason,
  fades = false,
}: {
  state: SaveStateKind;
  onRetry?: () => void;
  onReload?: () => void;
  onOpenChat?: () => void;
  chatWorkingLabel?: string;
  elsewhereLabel?: string;
  reloadLabel?: string;
  /** The `onReload` press is still being answered. */
  reloading?: boolean;
  errorReason?: string;
  fades?: boolean;
}): React.JSX.Element {
  const justSaved = useJustSaved(state);
  return (
    <span
      data-slot="save-state"
      data-state={state}
      aria-live="polite"
      className="inline-grid min-w-0 grid-cols-[minmax(0,auto)] items-center">
      <Cell active={state === 'saved' && (justSaved || !fades)} tone="hint">
        <Check aria-hidden="true" className="size-[12px] shrink-0" />
        Saved
      </Cell>
      <Cell active={state === 'saving'} tone="hint">
        <Spinner className="size-[12px] text-hint" />
        Saving…
      </Cell>
      {state === 'chat-working' ? (
        <Cell active tone="hint">
          <Spinner className="size-[12px] text-hint" />
          <span className="min-w-0 truncate">{chatWorkingLabel}</span>
          {onOpenChat === undefined ? null : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="shrink-0"
              onClick={onOpenChat}>
              Open chat
            </Button>
          )}
        </Cell>
      ) : null}
      {state === 'error' ? (
        <Cell active tone="attention">
          <TriangleAlert aria-hidden="true" className="size-[12px] shrink-0" />
          <span className="min-w-0 truncate">
            {errorReason === undefined
              ? 'Not saved'
              : `Not saved — ${errorReason}`}
          </span>
          {onRetry === undefined ? null : (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="shrink-0"
              onClick={onRetry}>
              Retry
            </Button>
          )}
        </Cell>
      ) : null}
      {state === 'changed-elsewhere' ? (
        <Cell active tone="attention">
          <TriangleAlert aria-hidden="true" className="size-[12px] shrink-0" />
          <span title={elsewhereLabel} className="min-w-0 truncate">
            {elsewhereLabel}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="shrink-0"
            busy={reloading}
            onClick={onReload}>
            {reloadLabel}
          </Button>
        </Cell>
      ) : null}
    </span>
  );
}

/** True for {@link SAVED_SHOWN_MS} after the state came back to saved. */
function useJustSaved(state: SaveStateKind): boolean {
  const before = React.useRef(state);
  const [fresh, setFresh] = React.useState(false);
  React.useEffect(() => {
    const was = before.current;
    before.current = state;
    if (state !== 'saved' || was === 'saved') {
      return undefined;
    }
    setFresh(true);
    const timer = setTimeout(() => setFresh(false), SAVED_SHOWN_MS);
    return () => {
      clearTimeout(timer);
      setFresh(false);
    };
  }, [state]);
  return fresh;
}

function Cell({
  active,
  tone,
  children,
}: {
  active: boolean;
  tone: 'hint' | 'attention';
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      aria-hidden={active ? undefined : true}
      inert={!active}
      className={wordVariants({ tone, active })}>
      {children}
    </span>
  );
}
