import { ShieldAlert } from 'lucide-react';
import { memo } from 'react';

import { Chip } from '../components/ui/chip';
import { cn } from '../components/ui/utils';
import { RUNS_UNASKED_LABEL } from '../teams/member-schema';
import { type changeLineCounts, LineCounts } from './team-change-list';
import type { ChangeKind, PhrasedChange } from './team-proposal-changes';

const DOT: Record<ChangeKind, string> = {
  added: 'bg-success',
  changed: 'bg-info',
  removed: 'bg-destructive',
};

const SIGN: Record<ChangeKind, string> = {
  added: '+ ',
  changed: '',
  removed: '− ',
};

const KIND_WORD: Record<ChangeKind, string> = {
  added: 'new',
  changed: 'changed',
  removed: 'removed',
};

/** A change as its chip names it: "+ Reviewer", "stage Ship", "Description". */
/** Member fields a chip sums up as one "technical settings". */
const TECHNICAL_FIELDS = new Set([
  'mcpDisabled',
  'mcpAllowed',
  'mcpRegistryDisabled',
  'mcpByAccount',
  'modelParameters',
  'configDir',
  'contextWindow',
  'autoCompactPercent',
]);

/**
 * A change as its chip names it: "+ Tess", "stage Build", "− instruction
 * block “Style”", "Kenji runs without asking" and, `detailed`, what a changed
 * member's change touches ("Yuki — model").
 */
export function chipText(change: PhrasedChange, detailed = false): string {
  const sign = SIGN[change.kind];
  if (change.scope === 'block') {
    return `${sign}instruction block “${change.name}”`;
  }
  if (change.scope === 'stage') {
    return `${sign}stage ${change.name}`;
  }
  if (change.scope === 'member' && change.kind === 'changed') {
    if (change.lines.some((line) => line.toAuto && line.field === 'approval')) {
      return `${change.name} runs without asking`;
    }
    const touched = [
      ...new Set(
        change.lines.map((line) =>
          TECHNICAL_FIELDS.has(line.field)
            ? 'technical settings'
            : line.label.toLowerCase(),
        ),
      ),
    ];
    return detailed && touched.length > 0
      ? `${change.name} — ${touched.join(', ')}`
      : change.name;
  }
  return `${sign}${change.name}`;
}

function ChipCountsOf({
  counts,
}: {
  counts: ReturnType<typeof changeLineCounts>;
}): React.JSX.Element | null {
  return counts === null ? null : <LineCounts counts={counts} />;
}

/**
 * "What changes": one short chip per member, stage, block or team field a
 * change touches, those that make an agent run unasked first with a shield,
 * and, given `lineCounts`, the lines each adds and removes. Pressing a chip
 * asks the card to bring its row into view.
 */
export const TeamChangeChips = memo(function TeamChangeChips({
  changes,
  onJump,
  detailed = false,
  lineCounts,
}: {
  /** In display order. */
  changes: readonly PhrasedChange[];
  onJump: (change: PhrasedChange) => void;
  /** Name what each changed member's change touches. */
  detailed?: boolean;
  /** The lines a change adds and removes, drawn on its chip; absent, no counts. */
  lineCounts?: (change: PhrasedChange) => ReturnType<typeof changeLineCounts>;
}): React.JSX.Element {
  return (
    <section
      data-slot="team-change-chips"
      className="flex min-w-0 flex-col gap-[6px]">
      <h4 className="m-0 text-[12.5px] font-medium text-foreground">
        What changes
      </h4>
      {changes.length === 0 ? (
        <p className="m-0 text-[12.5px] text-muted-foreground">
          Identical to the saved team
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-[6px] p-0">
          {changes.map((change) => (
            <li key={change.key} className="flex max-w-full min-w-0">
              <Chip
                asChild
                interactive
                look="h"
                tone="active"
                className="h-auto min-h-control max-w-full gap-[5px] rounded-md py-[3px] text-[12px] whitespace-normal is-hover:bg-secondary">
                <button
                  type="button"
                  data-change={change.key}
                  data-to-auto={change.toAuto || undefined}
                  className="text-[12px]"
                  onClick={() => onJump(change)}>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-[6px] shrink-0 rounded-full',
                      change.toAuto ? 'bg-attention' : DOT[change.kind],
                    )}
                  />
                  <span className="min-w-0 text-left break-words">
                    {chipText(change, detailed)}
                  </span>
                  <span className="sr-only">
                    {' '}
                    — {KIND_WORD[change.kind]}
                    {change.toAuto
                      ? `, ${RUNS_UNASKED_LABEL.toLowerCase()}`
                      : ''}
                  </span>
                  {lineCounts === undefined ? null : (
                    <ChipCountsOf counts={lineCounts(change)} />
                  )}
                  {change.toAuto ? (
                    <ShieldAlert
                      aria-hidden="true"
                      className="size-[12px] text-warning"
                    />
                  ) : null}
                </button>
              </Chip>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});
