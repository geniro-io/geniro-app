import { Scale } from 'lucide-react';

import {
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardHeader,
} from '../components/transcript-card';
import { cn } from '../components/ui/utils';
import type { ComparisonSpec } from './comparison-payload';

/**
 * A decision table an agent handed over: options across the top, criteria down
 * the side, and the answer underneath.
 *
 * The table is what markdown cannot hold: a per-cell verdict and the
 * recommended column. A bad verdict is the destructive text colour; the
 * recommended option's name is the success colour, the mock's `.cmp .pick`.
 * Rules are hairlines, the card carries no inner frame, and the header says
 * which option was picked.
 *
 * The table scrolls horizontally inside its own container, the repo rule for
 * wide content.
 */
export function ComparisonCard({
  comparison,
}: {
  comparison: ComparisonSpec;
}): React.JSX.Element {
  const { options, criteria, recommendation, recommendedIndex } = comparison;
  return (
    <TranscriptCard data-slot="comparison-card" className="min-w-0">
      <TranscriptCardHeader
        icon={<Scale aria-hidden="true" />}
        title={comparison.title}
        meta={
          recommendation === null ? undefined : `pick: ${recommendation.option}`
        }
      />
      <div className="overflow-x-auto border-t border-border text-[12.5px]">
        <table className="w-full min-w-max border-collapse">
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
                    'min-w-[7rem] px-[12px] py-[7px] text-left align-bottom font-medium',
                    index === recommendedIndex && 'text-success',
                  )}>
                  <span className="block min-w-0 break-words">
                    {option.name}
                  </span>
                  {option.note === null ? null : (
                    <span className="block text-[11px] leading-snug font-normal break-words text-hint">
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
                  className="px-[12px] py-[7px] text-left align-top font-normal break-words text-muted-foreground">
                  {criterion.label}
                </th>
                {criterion.cells.map((cell, column) => (
                  <td
                    key={column}
                    data-slot="comparison-cell"
                    data-verdict={cell.verdict}
                    className={cn(
                      'px-[12px] py-[7px] align-top break-words',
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
        <TranscriptCardBody
          data-slot="comparison-recommendation"
          className="pt-[8px] text-[12px] leading-snug text-muted-foreground">
          <span className="font-medium text-foreground">
            {recommendation.option}
          </span>
          {' — '}
          {recommendation.reason}
        </TranscriptCardBody>
      )}
    </TranscriptCard>
  );
}
