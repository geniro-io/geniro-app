import * as React from 'react';

import { PAIRING_CODE_LENGTH, type RemoteDevice } from '../../shared/remote';
import { serverName } from '../remote/host-name';
import { type PairingProof, submitPairing } from '../remote/remote-session';
import {
  type LiveValue,
  useLiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from './live-value';
import { PairingPage } from './pairing-page';
import { distinctDevices } from './same-device';
import { SameDeviceScreen } from './same-device-screen';
import { Button } from './ui/button';
import { FieldError } from './ui/input';
import { Spinner } from './ui/spinner';
import { cn } from './ui/utils';

export interface PairingScreenProps {
  /** Fires once this device is let in and the question about it is over — the caller re-renders into the app. */
  onPaired: () => void;
  /** The one-time key of a scanned QR code, tried at once in place of the number. */
  scannedKey?: string | null;
}

/**
 * Keeps only digits, and never more of them than the code carries. What is
 * typed or pasted after a full number starts the next one, so a refused number
 * needs no deleting.
 */
function nextCode(held: string, raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const rest =
    held.length === PAIRING_CODE_LENGTH &&
    digits.length > held.length &&
    digits.startsWith(held)
      ? digits.slice(held.length)
      : digits;
  return rest.slice(0, PAIRING_CODE_LENGTH);
}

/** A lockout's `retryAfterMs`, in whole minutes rounded up — the reader is deciding when to come back, not counting seconds. */
function formatRetryAfter(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  return minutes <= 1 ? '1 minute' : `${minutes} minutes`;
}

/**
 * The gate a phone's browser sees before anything else in the app — there is
 * no preload bridge to have already let it in, so it has to ask for the number
 * Settings → Phone access is showing on the Mac.
 *
 * The state lives here; what it looks like lives in `PairingView`, so every
 * state of the screen can be shown without a gateway to answer.
 */
export function PairingScreen({
  onPaired,
  scannedKey = null,
}: PairingScreenProps): React.JSX.Element {
  const code = useOwnLiveValue('');
  const [submitting, setSubmitting] = React.useState(false);
  const [scanned, setScanned] = React.useState(scannedKey !== null);
  const [similar, setSimilar] = React.useState<readonly RemoteDevice[]>([]);
  const [timeZone, setTimeZone] = React.useState<string>();
  const [error, setError] = React.useState<string | null>(null);
  const [lockedForMs, setLockedForMs] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (lockedForMs === null) {
      return;
    }
    const timer = window.setTimeout(() => {
      setLockedForMs(null);
      setError(null);
    }, lockedForMs);
    return () => window.clearTimeout(timer);
  }, [lockedForMs]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (
      code.get().length !== PAIRING_CODE_LENGTH ||
      submitting ||
      lockedForMs !== null
    ) {
      return;
    }
    submit({ code: code.get() });
  }

  const shown = React.useRef(false);
  React.useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  function submit(proof: PairingProof): void {
    setSubmitting(true);
    setError(null);
    setLockedForMs(null);
    void submitPairing(proof).then((result) => {
      if (!shown.current) {
        return;
      }
      setSubmitting(false);
      if (result.ok) {
        const choices = distinctDevices(result.similar, result.timeZone);
        if (choices.length === 0) {
          onPaired();
          return;
        }
        setSimilar(choices);
        setTimeZone(result.timeZone);
        return;
      }
      setScanned(false);
      // The server's own wording for a wrong code or a lockout — never
      // rewritten here, since only the gateway knows which refusal this is
      // and how many attempts remain. `retryAfterMs` is set only on a
      // lockout, so the screen can say WHEN to try again instead of leaving
      // that invisible.
      setError(
        result.retryAfterMs === undefined
          ? result.message
          : `${result.message} Try again in ${formatRetryAfter(result.retryAfterMs)}.`,
      );
      setLockedForMs(result.retryAfterMs ?? null);
    });
  }

  const triedKey = React.useRef(false);
  React.useEffect(() => {
    if (scannedKey !== null && !triedKey.current) {
      triedKey.current = true;
      submit({ key: scannedKey });
    }
  });

  if (similar.length > 0) {
    return (
      <SameDeviceScreen
        devices={similar}
        timeZone={timeZone}
        onDone={onPaired}
      />
    );
  }
  if (scanned) {
    return <ScannedView />;
  }
  return (
    <PairingView
      code={code}
      submitting={submitting}
      error={error}
      locked={lockedForMs !== null}
      onCodeChange={(value) => {
        code.set(nextCode(code.get(), value));
        setError(null);
        setLockedForMs(null);
      }}
      onSubmit={handleSubmit}
    />
  );
}

/** While the key of a scanned code is on its way: there is nothing to type. */
export function ScannedView(): React.JSX.Element {
  return (
    <PairingPage title="Connect to your Mac" lead="Signing this device in…">
      <Spinner className="mt-[22px] size-[20px] self-center text-muted-foreground" />
    </PairingPage>
  );
}

/** The boxes stand in two groups of three, the way the Mac writes the number. */
const GROUP = PAIRING_CODE_LENGTH / 2;

/**
 * Six boxes drawn over one real input, which takes every key, paste and the
 * phone's own autofill. The boxes are a picture: they take no press.
 */
function CodeField({
  code,
  readOnly,
  invalid,
  onCodeChange,
}: {
  code: LiveValue<string>;
  readOnly: boolean;
  invalid: boolean;
  onCodeChange: (value: string) => void;
}): React.JSX.Element {
  const value = useLiveValue(code);
  const wrong = invalid && value !== '';
  const [focused, setFocused] = React.useState(false);
  const next = Math.min(value.length, PAIRING_CODE_LENGTH - 1);
  return (
    <div className="relative h-[56px]">
      <input
        id="pairing-code"
        value={value}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        readOnly={readOnly}
        aria-invalid={wrong || undefined}
        aria-describedby="pairing-error"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSelect={(event) => {
          const field = event.currentTarget;
          const end = field.value.length;
          if (
            field.selectionStart === field.selectionEnd &&
            field.selectionEnd !== end
          ) {
            field.setSelectionRange(end, end);
          }
        }}
        onChange={(event) => onCodeChange(event.target.value)}
        className="absolute inset-0 size-full border-0 bg-transparent text-center font-mono text-[16px] text-transparent caret-transparent outline-none selection:bg-transparent [-webkit-text-fill-color:transparent] autofill:shadow-[inset_0_0_0_100px_var(--background)]"
      />
      <div
        aria-hidden="true"
        data-slot="pairing-boxes"
        className="pointer-events-none absolute inset-0 flex gap-[8px]">
        {Array.from({ length: PAIRING_CODE_LENGTH }, (_, index) => (
          <span
            key={index}
            className={cn(
              'flex h-[56px] min-w-0 flex-1 items-center justify-center rounded-xl bg-card text-[24px] font-semibold tabular-nums shadow-[inset_0_0_0_1px_var(--border)] transition-shadow duration-fast ease-standard',
              index === GROUP && 'ml-[8px]',
              wrong && 'shadow-[inset_0_0_0_1.5px_var(--destructive)]',
              focused &&
                !wrong &&
                index === next &&
                'shadow-[inset_0_0_0_1.5px_var(--muted-foreground)]',
            )}>
            {value[index] ??
              (focused && index === next ? (
                <span className="h-[26px] w-[1.5px] animate-pulse bg-foreground motion-reduce:animate-none" />
              ) : null)}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * The pairing page as drawn: the logo, what to do on the Mac, the number and
 * Connect right under it. Nothing moves when a refusal appears: its line is
 * there from the first frame. The page starts at the top and is drawn closer
 * together where the keyboard leaves little room, so the number and Connect
 * both stay in view.
 */
export function PairingView({
  code,
  submitting,
  error,
  locked = false,
  onCodeChange,
  onSubmit,
}: {
  code: LiveValue<string>;
  submitting: boolean;
  /** The refusal to show under the number; null while there is none. */
  error: string | null;
  /** A lockout is standing: the button waits until it runs out or the number is edited. */
  locked?: boolean;
  onCodeChange: (value: string) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}): React.JSX.Element {
  const complete = useLiveValueFact(
    code,
    (text) => text.length === PAIRING_CODE_LENGTH,
  );
  const formRef = React.useRef<HTMLFormElement>(null);

  React.useEffect(() => {
    const viewport = window.visualViewport;
    if (viewport === null || viewport === undefined) {
      return;
    }
    const showForm = (): void =>
      formRef.current?.scrollIntoView?.({ block: 'nearest' });
    viewport.addEventListener('resize', showForm);
    return () => viewport.removeEventListener('resize', showForm);
  }, []);

  return (
    <PairingPage
      title="Connect to your Mac"
      lead={
        serverName() === null ? (
          'On the Mac open Settings, then Phone access. Scan the code there, or type the number.'
        ) : (
          <>
            Run <code>geniro pair</code> there and type the number it prints.
          </>
        )
      }>
      <form
        ref={formRef}
        className="mt-[22px] flex flex-col [@media(max-height:480px)]:mt-[14px]"
        onSubmit={onSubmit}>
        <label htmlFor="pairing-code" className="sr-only">
          Number from your Mac
        </label>
        <CodeField
          code={code}
          readOnly={submitting}
          invalid={error !== null}
          onCodeChange={onCodeChange}
        />
        <FieldError
          id="pairing-error"
          className="mt-[8px] min-h-[20px] text-[13px] leading-[20px]">
          {error}
        </FieldError>
        <Button
          type="submit"
          size="touch"
          disabled={!complete || submitting || locked}
          busy={submitting}
          busyLabel="Connecting…"
          className="mt-[10px]">
          Connect
        </Button>
      </form>
    </PairingPage>
  );
}
