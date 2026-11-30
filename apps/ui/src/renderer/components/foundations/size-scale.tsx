import type * as React from 'react';
import { Fragment } from 'react';

import { cn } from '../ui/utils';

const SPACING = [4, 8, 12, 16, 24, 32] as const;

const HEIGHTS: readonly (readonly [string, number])[] = [
  ['Window title bar', 38],
  ['Page header', 46],
  ['Alert strip', 32],
  ['Button, select', 28],
  ['Field', 32],
  ['Menu item', 30],
  ['Setting row, at least', 44],
  ['Button on a phone', 40],
  ['Phone tab bar', 48],
];

const RADII = [
  { label: '6 · tag', className: 'rounded-md' },
  { label: '7 · button', className: 'rounded-control' },
  { label: '8 · field', className: 'rounded-lg' },
  { label: '10 · block', className: 'rounded-card' },
  { label: '14 · dialog', className: 'rounded-dialog' },
  { label: '16 · sheet', className: 'rounded-sheet' },
] as const;

function SpacingBars(): React.JSX.Element {
  return (
    <div className="flex items-end gap-[14px]">
      {SPACING.map((px) => (
        <div
          key={px}
          className="flex flex-col items-center gap-[6px] text-[11.5px] text-hint">
          <span
            className="block h-[10px] rounded-[2px] bg-muted-foreground"
            style={{ width: px }}
          />
          {px}
        </div>
      ))}
    </div>
  );
}

function HeightList(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[16px] gap-y-[6px] text-[12.5px] text-foreground">
      {HEIGHTS.map(([label, px]) => (
        <Fragment key={label}>
          <span>{label}</span>
          <span className="font-mono text-[11.5px] text-hint [font-variant-ligatures:none]">
            {px}
          </span>
        </Fragment>
      ))}
    </div>
  );
}

export function SizeScale(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[14px]">
      <div className="rounded-card bg-card p-[14px]">
        <SpacingBars />
      </div>
      <div className="rounded-card bg-card p-[14px]">
        <HeightList />
      </div>
    </div>
  );
}

export function RadiusScale(): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-end gap-[14px] rounded-card bg-card p-[14px]">
      {RADII.map((radius) => (
        <div
          key={radius.label}
          className="flex flex-col items-center gap-[6px] text-[11.5px] text-hint">
          <span
            className={cn(
              'h-[40px] w-[54px] border border-border bg-accent',
              radius.className,
            )}
          />
          {radius.label}
        </div>
      ))}
    </div>
  );
}
