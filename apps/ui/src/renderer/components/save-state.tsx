import { cva } from 'class-variance-authority';
import * as React from 'react';

import { Button } from './ui/button';

export type SaveStateKind = 'saved' | 'saving' | 'error' | 'changed-elsewhere';

const wordVariants = cva(
  'col-start-1 row-start-1 flex items-center gap-[6px] whitespace-nowrap type-meta transition-[opacity,visibility] duration-fast ease-standard',
  {
    variants: {
      tone: {
        hint: 'text-hint',
        destructive: 'text-destructive',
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
 * One line that says whether the page's edits are saved. Every state sits in
 * one grid cell, so the box keeps the width of its widest state and swapping
 * states moves nothing.
 */
export function SaveState({
  state,
  onRetry,
  onReload,
}: {
  state: SaveStateKind;
  onRetry?: () => void;
  onReload?: () => void;
}): React.JSX.Element {
  return (
    <span
      data-slot="save-state"
      data-state={state}
      aria-live="polite"
      className="inline-grid shrink-0 items-center">
      <Cell active={state === 'saved'} tone="hint">
        Saved
      </Cell>
      <Cell active={state === 'saving'} tone="hint">
        Saving…
      </Cell>
      <Cell active={state === 'error'} tone="destructive">
        Not saved
        <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </Cell>
      <Cell active={state === 'changed-elsewhere'} tone="attention">
        Changed elsewhere
        <Button type="button" variant="ghost" size="sm" onClick={onReload}>
          Reload
        </Button>
      </Cell>
    </span>
  );
}

function Cell({
  active,
  tone,
  children,
}: {
  active: boolean;
  tone: 'hint' | 'destructive' | 'attention';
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
