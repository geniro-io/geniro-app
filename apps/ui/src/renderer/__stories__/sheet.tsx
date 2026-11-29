import type * as React from 'react';

import { cn } from '../components/ui/utils';

/**
 * Catalog-only helpers that lay a component out the way the redesign's
 * step-13 sheet does, so a story can be put beside its reference image.
 * Never imported by app code.
 */

const SURFACE = {
  window: 'bg-window',
  side: 'bg-sidebar',
  page: 'bg-background',
  block: 'bg-card',
} as const;

export type SheetSurface = keyof typeof SURFACE;

/**
 * The same content in both themes, side by side. Each pane carries its own
 * `data-theme`, which the theme files key on, so both palettes paint at once
 * whatever the catalog's toolbar says.
 */
export function ThemePair({
  children,
  surface = 'window',
  className,
}: {
  children: React.ReactNode;
  surface?: SheetSurface;
  className?: string;
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-start gap-6">
      {(['dark', 'light'] as const).map((theme) => (
        <div key={theme} className="flex min-w-0 flex-col gap-2">
          <span className="type-meta text-muted-foreground">
            {theme === 'dark' ? 'Dark' : 'Light'}
          </span>
          <div
            data-theme={theme}
            className={cn(
              'rounded-[14px] p-5 font-sans text-foreground [font-size:13px]',
              SURFACE[surface],
              className,
            )}>
            {children}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The sheet's state grid: a label column, then one column per state, every
 * cell centred on the row's line.
 */
export function StateGrid({
  columns,
  rows,
  labelWidth = 104,
}: {
  columns: readonly string[];
  rows: readonly { label: string; cells: readonly React.ReactNode[] }[];
  labelWidth?: number;
}): React.JSX.Element {
  return (
    <div
      className="grid items-center gap-x-3 gap-y-2.5"
      style={{
        gridTemplateColumns: `${labelWidth}px repeat(${columns.length}, max-content)`,
      }}>
      <span />
      {columns.map((column) => (
        <span key={column} className="text-[11.5px] text-hint">
          {column}
        </span>
      ))}
      {rows.map((row) => (
        <Row key={row.label} label={row.label} cells={row.cells} />
      ))}
    </div>
  );
}

function Row({
  label,
  cells,
}: {
  label: string;
  cells: readonly React.ReactNode[];
}): React.JSX.Element {
  return (
    <>
      <span className="text-xs text-muted-foreground">{label}</span>
      {cells.map((cell, index) => (
        <div key={index} className="flex min-w-0 items-center">
          {cell}
        </div>
      ))}
    </>
  );
}

/** A phone-wide column (390px), for the parts that differ there. */
export function PhoneWidth({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return <div className="w-[358px]">{children}</div>;
}
