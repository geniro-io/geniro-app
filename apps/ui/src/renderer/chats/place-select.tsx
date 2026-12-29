import { useContext } from 'react';

import type { CliKind } from '../../shared/contracts';
import { Select } from '../components/ui/select';
import { OwnValue } from '../components/ui/value-row';
import {
  CLOUD_LOCATION,
  cloudPlaceOf,
  CloudPlacesContext,
  useCloudPlace,
} from './cloud-places';

const THIS_MAC = 'this-mac';
const INHERITED = 'inherited';

/** Whether there is a place to choose for `agent`: a cloud it can use now, or one it is already set to. */
export function useOffersPlace(
  agent: CliKind | null,
  configDir: string | null,
  location: string | null | undefined,
): boolean {
  const usable = useCloudPlace(agent, configDir)?.unavailableReason === null;
  return Boolean(location) || usable;
}

/** Where an agent works, beside the model of a surface that stores the two apart. */
export function PlaceSelect({
  agent,
  value,
  onChange,
  inherited,
  rowLabel,
  own = false,
}: {
  agent: CliKind;
  /** `RunDto.location`; undefined takes the one below, where `inherited` names it. */
  value: string | null | undefined;
  onChange: (location: string | null | undefined) => void;
  /** The row that sets nothing here, e.g. "Same as agent". */
  inherited?: string;
  /** Draws the control as a whole settings row under this label. */
  rowLabel?: string;
  own?: boolean;
}): React.JSX.Element {
  const { places } = useContext(CloudPlacesContext);
  const cloud = cloudPlaceOf(places, agent)?.label ?? 'Its cloud';
  return (
    <Select
      variant={rowLabel === undefined ? 'ghost' : 'row'}
      rowLabel={rowLabel}
      aria-label="Runs on"
      value={value === undefined ? INHERITED : (value ?? THIS_MAC)}
      {...(rowLabel === undefined
        ? {}
        : {
            triggerLabel: (
              <OwnValue own={own}>{value ? cloud : 'This Mac'}</OwnValue>
            ),
          })}
      groups={[
        ...(inherited === undefined
          ? []
          : [{ items: [{ value: INHERITED, label: inherited }] }]),
        {
          items: [
            { value: THIS_MAC, label: 'This Mac' },
            { value: CLOUD_LOCATION, label: cloud },
          ],
        },
      ]}
      onValueChange={(next) =>
        onChange(
          next === INHERITED ? undefined : next === THIS_MAC ? null : next,
        )
      }
    />
  );
}
