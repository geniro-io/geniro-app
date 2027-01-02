import { Monitor, Server } from 'lucide-react';

import { Select } from '../components/ui/select';
import { OwnValue } from '../components/ui/value-row';
import { offersPlace, placeItems, type RunsOn } from './runs-on-row';

const INHERITED = 'inherited';
const THIS_MAC = 'this-mac';

export interface PlaceSelectProps {
  runsOn: RunsOn;
  /** False while the choice below stands, where `inherited` names it. */
  picked?: boolean;
  onReset?: () => void;
  /** The row that sets nothing here, e.g. "Same as agent". */
  inherited?: string;
  /** The place was set here rather than taken from below. */
  own?: boolean;
}

/** "Runs on" where settings are rows of their own; nothing while there is no other machine to choose. */
export function PlaceSelect({
  runsOn,
  picked,
  onReset,
  inherited,
  own,
  look = 'chip',
  rowLabel,
  rowIcon,
  rowUnder,
  leadingIcon,
  className,
}: PlaceSelectProps & {
  /** `row` is a whole settings row under `rowLabel`, `field` a form's field. */
  look?: 'chip' | 'row' | 'field';
  rowLabel?: string;
  rowIcon?: React.ReactNode;
  rowUnder?: string;
  leadingIcon?: React.ReactNode;
  className?: string;
}): React.JSX.Element | null {
  if (!offersPlace(runsOn)) {
    return null;
  }
  return (
    <Select
      variant={look === 'chip' ? 'ghost' : look === 'field' ? 'default' : 'row'}
      flexible={look === 'chip'}
      rowLabel={rowLabel}
      rowIcon={rowIcon}
      rowUnder={rowUnder}
      leadingIcon={leadingIcon}
      className={className}
      aria-label="Runs on"
      value={picked === false ? INHERITED : (runsOn.location ?? THIS_MAC)}
      {...(own === undefined && look !== 'row'
        ? {}
        : {
            triggerLabel: (
              <OwnValue own={own === true} oneLine>
                {runsOn.name ?? 'This Mac'}
              </OwnValue>
            ),
          })}
      groups={[
        ...(inherited === undefined
          ? []
          : [{ items: [{ value: INHERITED, label: inherited }] }]),
        {
          items: placeItems(runsOn, (location) => location ?? THIS_MAC).map(
            ({ checked: _checked, ...item }) => item,
          ),
        },
      ]}
      onValueChange={(next) => {
        if (next === INHERITED) {
          onReset?.();
          return;
        }
        runsOn.onLocationChange(next === THIS_MAC ? null : next);
      }}
    />
  );
}

export function PlaceIcon({
  location,
  className,
}: {
  location: string | null;
  className?: string;
}): React.JSX.Element {
  const Icon = location === null ? Monitor : Server;
  return <Icon className={className} aria-hidden />;
}
