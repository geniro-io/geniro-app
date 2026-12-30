import { Select } from '../components/ui/select';
import { AGENTS_SETTINGS } from './catalog/agents';

const NO_LIMIT = '';

/** How many called agents of one chat work at the same time, whichever team runs it. */
export function AgentsAtOnceSelect({
  value,
  ceiling,
  onChange,
}: {
  value: number | null;
  /** The most this Mac runs at once; null until it is read. */
  ceiling: number | null;
  onChange: (limit: number | null) => void;
}): React.JSX.Element {
  const offered = ceiling ?? 0;
  return (
    <Select
      className="w-auto"
      aria-label={AGENTS_SETTINGS.agentsAtOnce.label}
      value={value === null ? NO_LIMIT : String(value)}
      groups={[
        {
          items: [
            {
              value: NO_LIMIT,
              label: 'No limit',
              subLabel:
                ceiling === null
                  ? 'As many as this Mac runs'
                  : `Up to ${ceiling}, the most this Mac runs`,
            },
            ...Array.from({ length: offered }, (_, index) => ({
              value: String(index + 1),
              label: String(index + 1),
            })),
            ...(value !== null && value > offered
              ? [
                  {
                    value: String(value),
                    label: String(value),
                    ...(ceiling === null
                      ? {}
                      : { hint: `This Mac runs ${ceiling}` }),
                  },
                ]
              : []),
          ],
        },
      ]}
      onValueChange={(next) =>
        onChange(next === NO_LIMIT ? null : Number(next))
      }
    />
  );
}
