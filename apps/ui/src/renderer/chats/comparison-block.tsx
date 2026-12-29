import { Scale } from 'lucide-react';

import {
  TranscriptCard,
  TranscriptCardHeader,
} from '../components/transcript-card';
import { cn } from '../components/ui/utils';
import type { ComparisonSpec } from './comparison-payload';

const LABEL_COLUMN_SHARE = 0.27;
const LONGEST_WHOLE_WORD = 16;
const LETTER_EM = 0.55;
const CELL_PADDING_EM = 2;

function wordColumnEm(texts: readonly (string | null)[]): number {
  const longest = Math.max(
    0,
    ...texts.flatMap((text) =>
      (text ?? '').split(/\s+/).map((word) => word.length),
    ),
  );
  return Math.min(longest, LONGEST_WHOLE_WORD) * LETTER_EM + CELL_PADDING_EM;
}

function narrowestEm({ options, criteria }: ComparisonSpec): number {
  const option = wordColumnEm([
    ...options.flatMap(({ name, note }) => [name, note]),
    ...criteria.flatMap(({ cells }) => cells.map(({ value }) => value)),
  ]);
  const label = wordColumnEm(criteria.map((criterion) => criterion.label));
  return Math.ceil(
    Math.max(
      (options.length * option) / (1 - LABEL_COLUMN_SHARE),
      label / LABEL_COLUMN_SHARE,
    ),
  );
}

/**
 * A decision table an agent handed over: options across the top, criteria down
 * the side, and the answer with its reason underneath.
 *
 * The table is what markdown cannot hold: a per-cell verdict and the
 * recommended column. A bad verdict is the destructive text colour; the
 * recommended option's name is the success colour, the mock's `.cmp .pick`.
 * Rules are hairlines, the card carries no inner frame, and the header says
 * which option was picked.
 *
 * The columns share the card's width and the cells wrap. Where the card is too
 * narrow to hold a word whole in its column, the table keeps that width and its
 * own box scrolls sideways.
 */
export function ComparisonCard({
  comparison,
}: {
  comparison: ComparisonSpec;
}): React.JSX.Element {
  const { options, criteria, recommendation, recommendedIndex } = comparison;
  return (
    <TranscriptCard data-slot="comparison-card" className="w-full min-w-0">
      <TranscriptCardHeader
        icon={<Scale aria-hidden="true" />}
        title={comparison.title}
        meta={
          recommendation === null ? undefined : `pick: ${recommendation.option}`
        }
      />
      <div className="overflow-x-auto border-t border-border text-[12.5px]">
        <table
          className="w-full table-fixed border-collapse"
          style={{ minWidth: `${narrowestEm(comparison)}em` }}>
          <thead>
            <tr className="border-b border-border">
              <th className="w-[27%] px-[12px] py-[7px]" />
              {options.map((option, index) => (
                <th
                  key={index}
                  data-slot="comparison-option"
                  data-recommended={index === recommendedIndex}
                  scope="col"
                  className={cn(
                    'px-[12px] py-[7px] text-left align-bottom font-medium',
                    index === recommendedIndex && 'text-success',
                  )}>
                  <span className="block min-w-0 [overflow-wrap:anywhere]">
                    {option.name}
                  </span>
                  {option.note === null ? null : (
                    <span className="block text-[11px] leading-snug font-normal [overflow-wrap:anywhere] text-hint">
                      {option.note}
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {criteria.map((criterion, row) => (
              <tr key={row} className="border-b border-border last:border-b-0">
                <th
                  scope="row"
                  className="px-[12px] py-[7px] text-left align-top font-normal [overflow-wrap:anywhere] text-muted-foreground">
                  {criterion.label}
                </th>
                {criterion.cells.map((cell, column) => (
                  <td
                    key={column}
                    data-slot="comparison-cell"
                    data-verdict={cell.verdict}
                    className={cn(
                      'px-[12px] py-[7px] align-top [overflow-wrap:anywhere]',
                      cell.verdict === 'bad' && 'text-destructive',
                    )}>
                    {cell.value === '' ? (
                      <span className="text-hint">—</span>
                    ) : (
                      cell.value
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {recommendation === null ? null : (
        <p
          data-slot="comparison-recommendation"
          className="m-0 border-t border-border px-[12px] py-[8px] text-[12.5px] leading-[1.5] wrap-anywhere text-muted-foreground">
          <span className="font-medium text-success">
            Why {recommendation.option}:
          </span>{' '}
          {recommendation.reason}
        </p>
      )}
    </TranscriptCard>
  );
}
