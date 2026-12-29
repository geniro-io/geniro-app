import { Select } from '../components/ui/select';
import { OwnValue } from '../components/ui/value-row';
import { offersPlace, placeItems, type RunsOn } from './runs-on-row';

const INHERITED = 'inherited';
const THIS_MAC = 'this-mac';

/** "Runs on" where settings are rows of their own; nothing while there is no other machine to choose. */
export function PlaceSelect({
  runsOn,
  picked,
  onReset,
  inherited,
  rowLabel,
  own = false,
}: {
  runsOn: RunsOn;
  /** False while the choice below stands, where `inherited` names it. */
  picked?: boolean;
  onReset?: () => void;
  /** The row that sets nothing here, e.g. "Same as agent". */
  inherited?: string;
  /** Draws the control as a whole settings row under this label. */
  rowLabel?: string;
  own?: boolean;
}): React.JSX.Element | null {
  if (!offersPlace(runsOn)) {
    return null;
  }
  const name = runsOn.name ?? 'This Mac';
  return (
    <Select
      variant={rowLabel === undefined ? 'ghost' : 'row'}
      rowLabel={rowLabel}
      aria-label="Runs on"
      value={picked === false ? INHERITED : (runsOn.location ?? THIS_MAC)}
      {...(rowLabel === undefined
        ? {}
        : { triggerLabel: <OwnValue own={own}>{name}</OwnValue> })}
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
