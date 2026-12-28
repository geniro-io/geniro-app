import * as React from 'react';

import { PAIRING_CODE_LENGTH } from '../../shared/remote';
import { serverName } from '../remote/host-name';
import { submitPairingCode } from '../remote/remote-session';
import { LiveInput } from './live-text-fields';
import {
  type LiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from './live-value';
import { Logo } from './logo';
import { Button } from './ui/button';
import { FieldError } from './ui/input';
import { Label } from './ui/label';

export interface PairingScreenProps {
  /** Fires once the gateway accepts the code — the caller re-renders into the app. */
  onPaired: () => void;
}

/** Keeps only digits, and never more of them than the code carries. */
function sanitizeCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, PAIRING_CODE_LENGTH);
}

/** A lockout's `retryAfterMs`, in whole minutes rounded up — the reader is deciding when to come back, not counting seconds. */
function formatRetryAfter(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  return minutes <= 1 ? '1 minute' : `${minutes} minutes`;
}

/**
 * The gate a phone's browser sees before anything else in the app — there is
 * no preload bridge to have already let it in, so it has to ask for the code
 * Settings is showing on the Mac.
 *
 * The state lives here; what it looks like lives in `PairingView`, so every
 * state of the screen can be shown without a gateway to answer.
 */
export function PairingScreen({
  onPaired,
}: PairingScreenProps): React.JSX.Element {
  const code = useOwnLiveValue('');
  const [submitting, setSubmitting] = React.useState(false);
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
    setSubmitting(true);
    setError(null);
    setLockedForMs(null);
    void submitPairingCode(code.get()).then((result) => {
      setSubmitting(false);
      if (result.ok) {
        onPaired();
        return;
      }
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

  return (
    <PairingView
      code={code}
      submitting={submitting}
      error={error}
      locked={lockedForMs !== null}
      onCodeChange={(value) => {
        code.set(sanitizeCode(value));
        setError(null);
        setLockedForMs(null);
      }}
      onSubmit={handleSubmit}
    />
  );
}

/**
 * The pairing card as drawn: the logo, the heading, one code field with its
 * error line reserved beneath it, and a full-width button. Nothing moves when
 * an error appears: the line is there from the first frame, and the button
 * keeps its place.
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
  /** The refusal to show under the field; null while there is none. */
  error: string | null;
  /** A lockout is standing: the button waits until it runs out or the code is edited. */
  locked?: boolean;
  onCodeChange: (value: string) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}): React.JSX.Element {
  const complete = useLiveValueFact(
    code,
    (text) => text.length === PAIRING_CODE_LENGTH,
  );

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background px-[24px] py-[40px]">
      <div className="flex w-full max-w-[380px] flex-col gap-[16px]">
        <Logo size="nav" className="h-[30px] self-start" />
        <div className="flex flex-col gap-[8px]">
          <h1 className="type-phone-title">Pair this device</h1>
          <p className="text-[14px] leading-normal text-muted-foreground">
            {serverName() === null ? (
              <>
                Enter the {PAIRING_CODE_LENGTH}-digit code shown in
                Geniro&rsquo;s Settings on your Mac.
              </>
            ) : (
              <>
                Run <code>geniro pair</code> on {serverName()} and enter the{' '}
                {PAIRING_CODE_LENGTH}-digit code it prints.
              </>
            )}
          </p>
        </div>
        <form className="flex flex-col gap-[8px]" onSubmit={onSubmit}>
          <Label htmlFor="pairing-code">Pairing code</Label>
          <LiveInput
            id="pairing-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            placeholder={'•'.repeat(PAIRING_CODE_LENGTH)}
            text={code}
            disabled={submitting}
            aria-invalid={error === null ? undefined : true}
            onChange={(event) => onCodeChange(event.target.value)}
            className="h-[56px] rounded-xl pl-[0.42em] text-center font-mono text-[26px] font-semibold tracking-[0.42em] max-sm:h-[56px] max-sm:text-[26px]"
          />
          <FieldError id="pairing-error" className="min-h-[34px]">
            {error}
          </FieldError>
          <Button
            type="submit"
            size="touch"
            disabled={!complete || submitting || locked}
            busy={submitting}
            busyLabel="Pairing…"
            className="mt-[8px]">
            Pair this device
          </Button>
        </form>
      </div>
    </div>
  );
}
