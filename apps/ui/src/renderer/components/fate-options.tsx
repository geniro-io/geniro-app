import { OptionList } from './ui/option-list';
import { Select } from './ui/select';
import { cn } from './ui/utils';

/** One thing a delete may do with what is filed under the deleted place. */
export interface FateOption<T extends string> {
  fate: T;
  label: string;
  detail: string;
}

/** The choice a delete dialog offers about what a deleted place holds. */
export function FateOptions<T extends string>({
  label,
  fates,
  value,
  onChange,
}: {
  /** What the list decides about. */
  label: string;
  fates: readonly FateOption<T>[];
  value: T;
  onChange: (fate: T) => void;
}): React.JSX.Element {
  const picked = fates.find((entry) => entry.fate === value) ?? fates[0];
  return (
    <OptionList
      arity="one"
      label={label}
      options={fates.map((entry) => entry.label)}
      details={fates.map((entry) => entry.detail)}
      selected={picked ? [picked.label] : []}
      onPick={(option) => {
        const chosen = fates.find((entry) => entry.label === option);
        if (chosen) {
          onChange(chosen.fate);
        }
      }}
    />
  );
}

/**
 * The same choice as one row of a delete dialog: how much there is, the chosen
 * fate as a menu, and under them what that fate means. The line under keeps the
 * room of the longest one, so picking another fate moves no row.
 */
export function FateRow<T extends string>({
  what,
  names,
  label,
  fates,
  value,
  onChange,
}: {
  /** "2 documents". */
  what: string;
  /** What they are called, when naming them helps. */
  names?: readonly string[];
  /** What the menu decides about. */
  label: string;
  fates: readonly FateOption<T>[];
  value: T;
  onChange: (fate: T) => void;
}): React.JSX.Element {
  return (
    <div
      data-slot="fate-row"
      className="flex min-w-0 flex-col gap-[2px] border-t border-border pt-[8px] pb-[10px]">
      <div className="flex min-h-control min-w-0 items-center justify-between gap-[12px] max-sm:min-h-touch">
        <span className="shrink-0 text-[13px] font-medium text-foreground tabular-nums max-sm:text-[15px]">
          {what}
        </span>
        <Select
          variant="ghost"
          flexible
          align="end"
          aria-label={label}
          className="max-sm:h-touch max-sm:text-[15px]"
          value={value}
          groups={[
            {
              items: fates.map((entry) => ({
                value: entry.fate,
                label: entry.label,
                subLabel: entry.detail,
              })),
            },
          ]}
          onValueChange={(next) => onChange(next as T)}
        />
      </div>
      {names === undefined ? null : (
        <p className="m-0 text-[12.5px] leading-[18px] wrap-anywhere text-foreground max-sm:text-[13px]">
          {names.join(', ')}
        </p>
      )}
      <div className="grid text-[12.5px] leading-[18px] max-sm:text-[13px]">
        {fates.map((entry) => (
          <p
            key={entry.fate}
            aria-hidden={entry.fate === value ? undefined : true}
            className={cn(
              'col-start-1 row-start-1 m-0',
              entry.fate !== value && 'invisible',
            )}>
            {entry.detail}
          </p>
        ))}
      </div>
    </div>
  );
}
