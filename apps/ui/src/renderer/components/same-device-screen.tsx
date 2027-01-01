import * as React from 'react';

import { deviceName } from '../../shared/device-name';
import type { RemoteDevice } from '../../shared/remote';
import { answerSameDevice } from '../remote/remote-session';
import { PairingPage } from './pairing-page';
import { deviceLines } from './same-device';
import { Button } from './ui/button';
import { FieldError } from './ui/input';

/**
 * Asked once, right after a device paired: is it one the Mac already lists?
 * A browser cannot say so itself, since every new link is a new site to it.
 * Closing the page is an answer too: the device stays listed as a new one.
 */
export function SameDeviceScreen({
  devices,
  timeZone,
  onDone,
}: {
  /** The listed devices of the same kind, at least one. */
  devices: readonly RemoteDevice[];
  /** The Mac's. */
  timeZone?: string;
  onDone: () => void;
}): React.JSX.Element {
  const [picked, setPicked] = React.useState<string | null>(null);
  const [failure, setFailure] = React.useState<{
    message: string;
    final: boolean;
  } | null>(null);

  function pick(deviceId: string): void {
    setPicked(deviceId);
    setFailure(null);
    void answerSameDevice(deviceId).then((answer) => {
      setPicked(null);
      if (answer.ok) {
        onDone();
        return;
      }
      setFailure(answer);
    });
  }

  return (
    <SameDeviceView
      devices={devices}
      timeZone={timeZone}
      picked={picked}
      failure={failure}
      onPick={pick}
      onNew={() => {
        if (failure?.final !== true) {
          void answerSameDevice(null);
        }
        onDone();
      }}
    />
  );
}

/**
 * The question as drawn, so each of its states can be shown without a gateway
 * to answer. It asks about the device used last; the others wait behind a press.
 */
export function SameDeviceView({
  devices,
  timeZone,
  picked,
  failure,
  onPick,
  onNew,
}: {
  devices: readonly RemoteDevice[];
  timeZone?: string;
  /** The device whose answer is on its way. */
  picked: string | null;
  failure: { message: string; final: boolean } | null;
  onPick: (deviceId: string) => void;
  onNew: () => void;
}): React.JSX.Element {
  const [all, setAll] = React.useState(false);
  const kind = deviceName(devices[0]?.label ?? '');
  const closed = failure?.final === true;
  const shown = all ? devices : devices.slice(0, 1);
  return (
    <PairingPage
      title={`Is this your ${kind}?`}
      lead="Tap it below, and your Mac keeps one entry for it. Not sure? Say it is a new device.">
      <ul className="m-0 mt-[22px] flex list-none flex-col gap-[8px] p-0">
        {shown.map((device) => {
          const { used, paired } = deviceLines(device, timeZone);
          return (
            <li key={device.id}>
              <Button
                type="button"
                variant="secondary"
                size="touch"
                className="h-[60px]"
                busy={picked === device.id}
                disabled={closed || (picked !== null && picked !== device.id)}
                onClick={() => onPick(device.id)}>
                <span className="flex min-w-0 flex-col gap-[6px]">
                  <span className="truncate">{used}</span>
                  <span className="truncate text-[13px] font-normal text-muted-foreground">
                    {paired}
                  </span>
                </span>
              </Button>
            </li>
          );
        })}
      </ul>
      <FieldError className="mt-[8px] min-h-[20px] text-[13px] leading-[20px]">
        {failure?.message}
      </FieldError>
      <div className="mt-[10px] flex flex-col gap-[8px]">
        {shown.length === devices.length ? null : (
          <Button
            type="button"
            variant="ghost"
            size="touch"
            disabled={closed || picked !== null}
            onClick={() => setAll(true)}>
            {`Another ${kind}`}
          </Button>
        )}
        <Button
          type="button"
          variant={closed ? 'default' : 'ghost'}
          size="touch"
          disabled={picked !== null}
          onClick={onNew}>
          {closed ? 'Continue' : 'No, it is a new device'}
        </Button>
      </div>
    </PairingPage>
  );
}
