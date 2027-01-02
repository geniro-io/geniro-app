import { useEffect, useRef, useState } from 'react';

import {
  MACHINE_ADDRESS_MAX,
  MACHINE_LINE_MAX,
  type MachineView,
  serverInstallCommand,
  serverInstallFromSource,
} from '../../shared/machines';
import { CopyCommand } from '../components/copy-command';
import { FormErrorSlot } from '../components/form-error-slot';
import { LiveInput } from '../components/live-text-fields';
import { useLiveValueFact, useOwnLiveValue } from '../components/live-value';
import { isTypedText } from '../components/typed-text';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { Label } from '../components/ui/label';
import { describeDaemonError } from '../daemon-api';

interface Failure {
  problem: string;
  fix: string | null;
  needsAddress: boolean;
}

const filled = (text: string): boolean => text.trim() !== '';

/**
 * One command for the server and one field for the line it prints. The command
 * has done its part once there is a line, so what a refusal asks for takes its
 * place, the command that helps or the server's address, and nothing moves.
 */
export function AddMachineDialog({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (machine: MachineView) => void;
}): React.JSX.Element {
  const line = useOwnLiveValue('');
  const address = useOwnLiveValue('');
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asksAddress, setAsksAddress] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const lineRef = useRef<HTMLInputElement | null>(null);
  const addressRef = useRef<HTMLInputElement | null>(null);
  const lineFilled = useLiveValueFact(line, filled);
  const addressFilled = useLiveValueFact(address, filled);
  const ready = lineFilled && (addressFilled || !asksAddress);

  useEffect(() => {
    void window.geniro
      .getStatus()
      .then((status) => setAppVersion(status.appVersion));
  }, []);
  useEffect(() => {
    if (asksAddress) {
      addressRef.current?.focus();
    }
  }, [asksAddress]);

  const close = (): void => {
    line.set('');
    address.set('');
    setAsksAddress(false);
    setFailure(null);
    onClose();
  };
  const add = async (): Promise<void> => {
    setBusy(true);
    setFailure(null);
    try {
      const added = await window.geniro.addMachine({
        line: line.get().trim(),
        address: asksAddress ? address.get().trim() : null,
      });
      if (added.ok) {
        close();
        onAdded(added.machine);
        return;
      }
      setAsksAddress(added.needsAddress);
      setFailure(added);
    } catch (error) {
      setFailure({
        problem: describeDaemonError(error),
        fix: null,
        needsAddress: false,
      });
    } finally {
      setBusy(false);
    }
  };

  const install = appVersion === null ? null : serverInstallCommand(appVersion);
  const fix = failure?.fix ?? null;
  const [toDo, command] =
    fix !== null
      ? ['Run this, then add it again', fix]
      : install === null
        ? [
            'Run this in Geniro’s source on this Mac',
            serverInstallFromSource('you@server'),
          ]
        : ['Run this on the server', install];
  return (
    <Dialog
      open={open}
      onClose={close}
      closeHeld={busy}
      holdsText={() => isTypedText(line.get()) || isTypedText(address.get())}
      initialFocus={lineRef}
      title="Add machine"
      className="max-w-[440px]">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !busy) {
            void add();
          }
        }}>
        {asksAddress ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="machine-address">How you reach this server</Label>
            <LiveInput
              className="h-[36px] max-sm:h-[36px]"
              ref={addressRef}
              id="machine-address"
              text={address}
              maxLength={MACHINE_ADDRESS_MAX}
              placeholder="you@server"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm leading-none font-medium">{toDo}</span>
            <CopyCommand command={command} />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="machine-line">Paste the line it prints</Label>
          <LiveInput
            ref={lineRef}
            id="machine-line"
            text={line}
            maxLength={MACHINE_LINE_MAX}
            placeholder="geniro://…"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            aria-describedby="machine-line-note"
          />
          <p
            id="machine-line-note"
            className="text-[12px] leading-[17px] text-muted-foreground">
            Geniro is there already? you@server works too.
          </p>
        </div>
        <FormErrorSlot>{failure?.problem ?? null}</FormErrorSlot>
        <div
          data-keyboard-actions=""
          className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            className="min-w-[104px]"
            disabled={!ready}
            busy={busy}
            busyLabel="Adding…">
            Add
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
