import { ShieldAlert } from 'lucide-react';
import { memo } from 'react';

import { Tag, type TagHue } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import { RUNS_UNASKED_LABEL } from '../teams/member-schema';
import type { DiffMarker, DiffRow } from './team-proposal-payload';

const MARKER: Record<DiffMarker, { hue: TagHue; word: string }> = {
  changed: { hue: 'neutral', word: 'changed' },
  added: { hue: 'green', word: 'added' },
  removed: { hue: 'crimson', word: 'removed' },
};

/** A value short enough to read inline, `before → after`. */
const INLINE_VALUE_CHARS = 60;

const fitsInline = (value: string): boolean =>
  value.length <= INLINE_VALUE_CHARS && !value.includes('\n');

function inline(detail: NonNullable<DiffRow['detail']>): boolean {
  return fitsInline(detail.before) && fitsInline(detail.after);
}

function subjectText(row: DiffRow): string {
  switch (row.scope) {
    case 'team':
      return `team ${row.subject}`;
    case 'member':
      return row.subject;
    case 'block':
      return `block ${row.subject}`;
    case 'stage':
      return `stage ${row.subject}`;
  }
}

/** One change, in words — the marker glyph is decoration beside them. */
function rowText(row: DiffRow): string {
  if (row.label !== undefined) {
    return row.label;
  }
  if (row.detail === null) {
    return `${subjectText(row)} ${MARKER[row.marker].word}`;
  }
  const head =
    row.scope === 'team'
      ? subjectText(row)
      : `${subjectText(row)} · ${row.detail.field}`;
  return inline(row.detail)
    ? `${head}: ${row.detail.before} → ${row.detail.after}`
    : head;
}

const SIDE = {
  before: {
    glyph: '−',
    className: 'bg-destructive/10 text-destructive',
  },
  after: { glyph: '+', className: 'bg-success/10 text-success' },
} as const;

function ValueSide({
  side,
  value,
}: {
  side: keyof typeof SIDE;
  value: string;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'flex gap-1.5 rounded-sm px-1.5 py-0.5',
        SIDE[side].className,
      )}>
      <span aria-hidden="true">{SIDE[side].glyph}</span>
      <span className="sr-only">{side}: </span>
      <span className="min-w-0 whitespace-pre-wrap">{value}</span>
    </span>
  );
}

const VALUE_CLASS =
  'mt-1 flex flex-col gap-0.5 font-mono text-[11px] leading-snug';

/** A long value's two sides, one under the other, as a diff draws them. */
function ValueChange({
  detail,
}: {
  detail: NonNullable<DiffRow['detail']>;
}): React.JSX.Element {
  return (
    <span data-slot="team-diff-value" className={VALUE_CLASS}>
      <ValueSide side="before" value={detail.before} />
      <ValueSide side="after" value={detail.after} />
    </span>
  );
}

/** What an added entry holds, or a removed one held: short fields inline, long ones as their one side. */
function EntryFields({ row }: { row: DiffRow }): React.JSX.Element {
  const side = row.marker === 'removed' ? 'before' : 'after';
  return (
    <span
      data-slot="team-diff-entry"
      className="mt-0.5 flex flex-col gap-0.5 text-muted-foreground">
      {row.entry.map(({ field, value }) =>
        fitsInline(value) ? (
          <span key={field} className="block">
            {`${field}: ${value}`}
          </span>
        ) : (
          <span key={field} className="block">
            {field}
            <span data-slot="team-diff-value" className={VALUE_CLASS}>
              <ValueSide side={side} value={value} />
            </span>
          </span>
        ),
      )}
    </span>
  );
}

/**
 * What a replacement changes against the saved team, one line per change: a
 * tag for what happened, then the change in words. Every change that makes an
 * agent run tools unasked comes first and is tinted — the ones a reader
 * skimming the list must still see.
 */
export const TeamDiffList = memo(function TeamDiffList({
  rows,
}: {
  /** In display order — `diffRows` puts the unasked ones first. */
  rows: readonly DiffRow[];
  /** Kept for callers that still pass it; the card's header folds the list. */
  memoryKey?: string;
}): React.JSX.Element {
  if (rows.length === 0) {
    return (
      <p
        data-slot="team-diff"
        className="m-0 px-[12px] pb-[10px] text-[12.5px] text-muted-foreground">
        Identical to the saved team
      </p>
    );
  }
  const label = `${rows.length} ${rows.length === 1 ? 'change' : 'changes'}`;
  return (
    <ul
      data-slot="team-diff"
      aria-label={label}
      className="m-0 flex max-h-96 w-full list-none flex-col overflow-auto px-[12px] pb-[10px] text-[12.5px]">
      {rows.map((row) => (
        <li
          key={row.key}
          data-to-auto={row.toAuto || undefined}
          className={cn(
            'flex items-baseline gap-[8px] rounded-sm py-[3px] break-words text-foreground',
            row.toAuto && 'bg-warning/10 px-[6px]',
          )}>
          <Tag
            variant="kind"
            hue={MARKER[row.marker].hue}
            data-slot="team-diff-marker"
            className="h-[18px] shrink-0 rounded-sm px-[5px] text-[11px] leading-[17px] font-medium">
            {MARKER[row.marker].word}
          </Tag>
          <span className="min-w-0 flex-1">
            {rowText(row)}
            {row.detail !== null && !inline(row.detail) ? (
              <ValueChange detail={row.detail} />
            ) : null}
            {row.toAuto ? (
              <span className="ml-1 inline-flex items-center gap-0.5 font-medium text-warning">
                <ShieldAlert aria-hidden="true" className="size-3" />
                {RUNS_UNASKED_LABEL.toLowerCase()}
              </span>
            ) : null}
            {row.entry.length > 0 ? <EntryFields row={row} /> : null}
          </span>
        </li>
      ))}
    </ul>
  );
});
