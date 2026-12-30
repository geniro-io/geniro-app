import { cva } from 'class-variance-authority';
import { ArrowDown } from 'lucide-react';

import { cn } from './ui/utils';

/** One column of a {@link FigureTable}. */
export interface FigureColumn<Row> {
  header: string;
  /** Figures read right-aligned, labels left. */
  align?: 'start' | 'end';
  cell: (row: Row) => React.ReactNode;
  /** A tooltip for the cell, when its text may be cut. */
  title?: (row: Row) => string | undefined;
  /** Takes the width the other columns leave, for a bar drawn in the cell. */
  fill?: boolean;
  /** Never wider than the width the other columns leave: its cell cuts its own text. */
  truncate?: boolean;
  /** In a table with a `template`: the text goes on to the next line instead of ending in an ellipsis. */
  wrap?: boolean;
  /** Left out while the table is narrower than this, for a figure the table reads without. */
  hideBelow?: '26rem' | '32rem';
  /** Pressing the header sorts the table by this key, when the table is sortable. */
  sortKey?: string;
}

/** Which column a sortable {@link FigureTable} is sorted by, and how a header press asks for another. */
export interface FigureTableSort {
  key: string;
  onSort: (key: string) => void;
}

const cellVariants = cva('px-2 py-1.5 align-baseline', {
  variants: {
    align: {
      start: 'text-left',
      end: 'text-right tabular-nums whitespace-nowrap',
    },
    fill: { true: 'w-full', false: '' },
    truncate: { true: 'max-w-0', false: '' },
    hideBelow: {
      none: '',
      '26rem': 'hidden @[26rem]:table-cell',
      '32rem': 'hidden @[32rem]:table-cell',
    },
  },
  defaultVariants: {
    align: 'start',
    fill: false,
    truncate: false,
    hideBelow: 'none',
  },
});

function cellClass<Row>(column: FigureColumn<Row>): string {
  return cellVariants({
    align: column.align,
    fill: column.fill,
    truncate: column.truncate,
    hideBelow: column.hideBelow ?? 'none',
  });
}

/**
 * A compact ruled table of daemon figures: one row per thing measured, one column
 * per figure. A figure nothing measured is the caller's dash, never a zero.
 *
 * With `template` (a CSS grid template, one track per column) it is the
 * redesign's ranked table instead: a 26px muted header over rows of
 * at least 36px split by a hairline, each cell cut with an ellipsis, so a bar
 * cell can take exactly the width its track gives.
 */
export function FigureTable<Row>({
  columns,
  rows,
  rowKey,
  emptyLabel,
  ariaLabel,
  template,
  className,
  sort,
  wrapHeaders = false,
  onRowPress,
  selectedKey,
}: {
  columns: readonly FigureColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  emptyLabel: string;
  ariaLabel: string;
  template?: string;
  className?: string;
  sort?: FigureTableSort;
  /** Headers break between words, so a figure column is only as wide as its figures. */
  wrapHeaders?: boolean;
  /** Opens a row's own page; the first cell is then the row's button. With `template` only. */
  onRowPress?: (row: Row) => void;
  /** The row whose page is open. */
  selectedKey?: string | null;
}): React.JSX.Element {
  if (rows.length === 0) {
    return (
      <p
        data-slot="figure-table-empty"
        className={
          template === undefined
            ? 'text-[13px] text-muted-foreground'
            : 'text-[12.5px] text-muted-foreground'
        }>
        {emptyLabel}
      </p>
    );
  }
  if (template !== undefined) {
    return (
      <GridFigureTable
        columns={columns}
        rows={rows}
        rowKey={rowKey}
        ariaLabel={ariaLabel}
        template={template}
        className={className}
        wrapHeaders={wrapHeaders}
        onRowPress={onRowPress}
        selectedKey={selectedKey}
      />
    );
  }
  return (
    <div
      className={cn(
        'min-w-0 overflow-x-auto',
        columns.some((column) => column.hideBelow !== undefined) &&
          '@container',
        className,
      )}>
      <table
        data-slot="figure-table"
        aria-label={ariaLabel}
        className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-border text-[11.5px] text-muted-foreground">
            {columns.map((column) => {
              const sortKey = sort === undefined ? undefined : column.sortKey;
              const sorted = sortKey !== undefined && sort?.key === sortKey;
              return (
                <th
                  key={column.header}
                  scope="col"
                  aria-sort={sorted ? 'descending' : undefined}
                  className={cn(
                    cellClass(column),
                    'font-medium',
                    wrapHeaders && 'align-bottom whitespace-normal',
                  )}>
                  {sortKey === undefined ? (
                    column.header
                  ) : (
                    <button
                      type="button"
                      data-slot="figure-table-sort"
                      title={`Sort by ${column.header}`}
                      onClick={() => sort?.onSort(sortKey)}
                      className={cn(
                        'focus-outline inline-flex cursor-pointer items-center gap-1 rounded-sm text-[11.5px] font-medium transition-colors hover:text-foreground',
                        sorted && 'text-foreground',
                      )}>
                      {column.header}
                      <ArrowDown
                        aria-hidden
                        className={cn('size-[12px]', !sorted && 'invisible')}
                      />
                    </button>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className="border-b border-border/60 last:border-b-0">
              {columns.map((column) => (
                <td
                  key={column.header}
                  title={column.title?.(row)}
                  className={cellClass(column)}>
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const GRID_LINE = 'grid items-center gap-x-[14px]';
/** A row that opens a page: its tint reaches the card's edges, 12px past the columns. */
const PRESSED_LINE =
  'relative -mx-[12px] px-[12px] transition-colors duration-fast ease-standard is-hover:bg-accent/50';

function gridCell(
  align: 'start' | 'end' | undefined,
  wrap: boolean = false,
): string {
  return cn(
    'min-w-0',
    wrap ? 'py-[8px] wrap-anywhere' : 'truncate',
    align === 'end' && 'text-right tabular-nums',
  );
}

function GridFigureTable<Row>({
  columns,
  rows,
  rowKey,
  ariaLabel,
  template,
  className,
  wrapHeaders,
  onRowPress,
  selectedKey,
}: {
  columns: readonly FigureColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  ariaLabel: string;
  template: string;
  className?: string;
  wrapHeaders: boolean;
  onRowPress?: ((row: Row) => void) | undefined;
  selectedKey?: string | null | undefined;
}): React.JSX.Element {
  return (
    <table
      role="table"
      aria-label={ariaLabel}
      data-slot="figure-table"
      data-layout="grid"
      className={cn(
        'block w-full text-[12.5px] max-sm:text-[14px]',
        className,
      )}>
      <thead role="rowgroup" className="block">
        <tr
          role="row"
          className={cn(
            GRID_LINE,
            'min-h-[26px] text-[12px] text-muted-foreground max-sm:text-[13px]',
          )}
          style={{ gridTemplateColumns: template }}>
          {columns.map((column) => (
            <th
              key={column.header}
              role="columnheader"
              scope="col"
              className={cn(
                gridCell(column.align),
                wrapHeaders && 'pb-[4px] whitespace-normal wrap-anywhere',
                'text-left font-normal',
                column.align === 'end' && 'text-right',
              )}>
              {column.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block">
        {rows.map((row) => (
          <tr
            key={rowKey(row)}
            role="row"
            aria-current={rowKey(row) === selectedKey || undefined}
            className={cn(
              GRID_LINE,
              'min-h-[36px] border-t border-border',
              onRowPress !== undefined && PRESSED_LINE,
              rowKey(row) === selectedKey && 'bg-accent is-hover:bg-accent',
            )}
            style={{ gridTemplateColumns: template }}>
            {columns.map((column, index) => (
              <td
                key={column.header}
                role="cell"
                title={column.title?.(row)}
                className={gridCell(column.align, column.wrap)}>
                {index === 0 && onRowPress !== undefined ? (
                  <button
                    type="button"
                    className="block max-w-full cursor-pointer truncate text-left [font:inherit] outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                    onClick={() => onRowPress(row)}>
                    {column.cell(row)}
                  </button>
                ) : (
                  column.cell(row)
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
