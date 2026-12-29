import { Check, Mic, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  AGENTS_MICROPHONE_NOTICE,
  DICTATION_MAX_SECONDS,
  SPEECH_MODEL_FAILURE_SENTENCES,
} from '../../shared/dictation';
import { primaryKeys } from '../../shared/shortcuts';
import { useComposerPressClass } from '../chats/send-button';
import { ErrorBanner } from '../components/error-banner';
import { useLiveValue } from '../components/live-value';
import { Button } from '../components/ui/button';
import { swallowHeldKey } from '../components/ui/held-key';
import { Popover } from '../components/ui/popover';
import { ProgressBar } from '../components/ui/progress-bar';
import { Spinner } from '../components/ui/spinner';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { usePrefersReducedMotion } from '../components/use-prefers-reduced-motion';
import { describeDaemonError } from '../daemon-api';
import { formatBytes } from '../format-bytes';
import type { ComposerDictationView } from './composer-dictation';
import {
  type DictationNotice,
  type DictationPhase,
  type DictationProgress,
  LEVEL_BARS,
} from './dictation';
import { pressDictation } from './dictation-host';
import {
  downloadSpeechModel,
  isVoiceInputReady,
  useVoiceInput,
  voiceInputReady,
} from './voice-input';
import { dictation, openVoiceSettings } from './window-dictation';

/** How long the microphone may take to start before the row says it is waiting for it. */
const ASKING_SAID_AFTER_MS = 600;
/** From here on the time says how much of it there is. */
const LIMIT_SAID_FROM_SECONDS = DICTATION_MAX_SECONDS - 30;

const BAR_FLOOR_PX = 4;
const BAR_TRAVEL_PX = 16;

const ROUND_CLASS =
  'size-[28px] shrink-0 rounded-full p-0 text-muted-foreground';

/** Keeps the caret in the field: a pressed button would take focus from it. */
const keepFocus = (event: React.MouseEvent): void => event.preventDefault();

/** A click made with a key: its repeats would press or send in the field that takes focus next. */
const pressedByKey = (event: React.MouseEvent): boolean => {
  const byKey = event.detail === 0;
  if (byKey) {
    swallowHeldKey();
  }
  return byKey;
};

function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function DictationOffer({
  view,
  triggerRef,
}: {
  view: ComposerDictationView;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}): React.JSX.Element {
  const voice = useVoiceInput();
  const [error, setError] = useState<string | null>(null);
  const { model } = voice;
  const { place, offered } = view;
  const ready = voiceInputReady(voice);
  const close = (): void => dictation.offer(null);
  // Said yes here and still waiting here: the model's arrival is the go-ahead.
  useEffect(() => {
    if (offered && ready) {
      dictation.startOffered(place);
    }
  }, [offered, ready, place]);
  const busy = model?.phase === 'downloading' || model?.phase === 'checking';
  const here = model?.phase === 'ready';
  const failure =
    error ??
    (model?.phase === 'failed' && model.reason !== null
      ? `The download failed. ${SPEECH_MODEL_FAILURE_SENTENCES[model.reason]}`
      : null);
  const accept = (): void => {
    setError(null);
    downloadSpeechModel().catch((err: unknown) =>
      setError(describeDaemonError(err)),
    );
  };
  return (
    <Popover
      open={offered}
      onClose={close}
      triggerRef={triggerRef}
      anchor="viewport"
      align="end"
      focusInside
      label="Dictate messages"
      className="w-[300px] max-w-[calc(100vw-16px)] p-[14px]">
      <div
        data-slot="dictation-offer"
        className="flex flex-col gap-[8px] text-[13px]/[19px]">
        <p className="m-0 font-semibold">Dictate messages</p>
        <p className="m-0 text-muted-foreground">
          Speech is turned into text on this Mac. The sound never leaves it and
          is not saved.
        </p>
        <p className="m-0 text-muted-foreground">{AGENTS_MICROPHONE_NOTICE}</p>
        {failure === null || busy ? null : (
          <p role="alert" className="m-0 text-destructive">
            {failure}
          </p>
        )}
        {model !== null && busy ? (
          <div role="status" className="flex flex-col gap-[8px] pt-[2px]">
            <ProgressBar
              label="Downloading the speech model"
              fraction={
                model.phase === 'checking'
                  ? null
                  : model.receivedBytes / model.totalBytes
              }
            />
            <p className="m-0 text-muted-foreground tabular-nums">
              {model.phase === 'checking'
                ? 'Checking the speech model…'
                : `Downloading the model, ${formatBytes(model.receivedBytes)} of ${formatBytes(model.totalBytes)}`}
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap gap-[8px] pt-[2px]">
            <Button
              type="button"
              size="sm"
              disabled={model === null}
              onClick={accept}>
              {here
                ? 'Turn on'
                : failure === null
                  ? model === null
                    ? 'Download'
                    : `Download ${formatBytes(model.totalBytes)}`
                  : 'Try again'}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={close}>
              Not now
            </Button>
          </div>
        )}
      </div>
    </Popover>
  );
}

/** The composer's microphone: a short press starts recording, a held one records while it is held. */
export function DictationButton({
  view,
  disabled,
  atInsert = false,
}: {
  view: ComposerDictationView;
  disabled: boolean;
  /** It stands where the check mark stood, so a second press of that one must not record again. */
  atInsert?: boolean;
}): React.JSX.Element {
  const ref = useRef<HTMLButtonElement>(null);
  const { place, elsewhere, notice, focusField } = view;
  const isSecondPress = (): boolean =>
    atInsert && dictation.hasJustLanded(place.key);
  const title = elsewhere
    ? 'Dictating into another field'
    : notice === 'failed'
      ? 'Retry or discard the last recording first'
      : `Dictate (${primaryKeys('dictate')})`;
  return (
    <>
      <Button
        ref={ref}
        type="button"
        variant="ghost"
        size="icon"
        data-slot="dictation-button"
        className={cn(
          ROUND_CLASS,
          atInsert ? PHONE_TOUCH_REACH_CLASS : '-mr-[4px]',
        )}
        aria-label={title}
        title={title}
        disabled={disabled || elsewhere || notice === 'failed'}
        onMouseDown={keepFocus}
        onPointerDown={(event) => {
          if (event.button === 0 && isVoiceInputReady()) {
            // This button leaves on the way down: the rest of the press would take the focus to whatever comes under the pointer.
            event.preventDefault();
            focusField();
            if (!isSecondPress()) {
              pressDictation(place, event.timeStamp);
            }
          }
        }}
        onClick={(event) => {
          // A pointer already started it on the way down; this is the keyboard, or the offer.
          if (
            (pressedByKey(event) || !isVoiceInputReady()) &&
            !isSecondPress()
          ) {
            pressDictation(place, event.timeStamp);
            dictation.release(event.timeStamp);
          }
        }}>
        <Mic aria-hidden="true" className="size-4 shrink-0" />
      </Button>
      <DictationOffer view={view} triggerRef={ref} />
    </>
  );
}

function LevelBars({ live }: { live: boolean }): React.JSX.Element {
  const { levels } = useLiveValue(dictation.meter);
  const still = usePrefersReducedMotion();
  const newest = levels[levels.length - 1] ?? 0;
  return (
    <span
      aria-hidden="true"
      data-slot="dictation-level"
      className="flex h-[20px] min-w-[40px] shrink basis-[163px] items-center justify-end gap-[2px] overflow-hidden">
      {levels.map((level, index) => (
        <i
          key={index}
          className={cn(
            'w-[3px] shrink-0 rounded-[2px]',
            live && (!still || index < newest * LEVEL_BARS)
              ? 'bg-info'
              : 'bg-border',
          )}
          style={{
            height: still
              ? BAR_FLOOR_PX * 2
              : BAR_FLOOR_PX + Math.round(level * BAR_TRAVEL_PX),
          }}
        />
      ))}
    </span>
  );
}

function RecordedTime(): React.JSX.Element {
  const { seconds } = useLiveValue(dictation.meter);
  return (
    <span
      data-slot="dictation-time"
      className="shrink-0 px-[8px] text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
      {clock(seconds)}
      {seconds >= LIMIT_SAID_FROM_SECONDS
        ? ` of ${clock(DICTATION_MAX_SECONDS)}`
        : null}
    </span>
  );
}

function Working({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <>
      <Spinner className="ml-[8px] size-[14px]" />
      <span className="min-w-0 truncate pl-[2px] text-[13px] text-muted-foreground">
        {children}
      </span>
    </>
  );
}

const STEP_SAID: Record<DictationProgress['step'], string> = {
  reading: 'Transcribing…',
  checking: 'Checking the words…',
};

/** A long wait says what is being done, and how much of the recording it has behind it. */
function Transcribing(): React.JSX.Element {
  const progress = useLiveValue(dictation.progress);
  return (
    <Working>
      {progress === null ? (
        STEP_SAID.reading
      ) : (
        <span data-slot="dictation-progress" className="tabular-nums">
          {`${STEP_SAID[progress.step]} ${clock(progress.seconds)} of ${clock(progress.of)}`}
        </span>
      )}
    </Working>
  );
}

function Asking(): React.JSX.Element {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaiting(true), ASKING_SAID_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return waiting ? (
    <Working>Waiting for the microphone…</Working>
  ) : (
    <LevelBars live={false} />
  );
}

const SENDS_AFTER_PAUSE = 'Sends after a pause';

/** What stands in for the field's bottom row while it is dictated into. */
export function DictationRow({
  phase,
  sends = false,
  className,
}: {
  phase: DictationPhase;
  /** A pause sends the message, which the row says. */
  sends?: boolean;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      role="group"
      aria-label="Dictation"
      data-slot="dictation-row"
      data-phase={phase}
      className={cn(
        'flex h-[30px] min-w-0 flex-1 items-center gap-[2px]',
        className,
      )}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={ROUND_CLASS}
        aria-label="Cancel dictation (Esc)"
        title="Cancel dictation (Esc)"
        onMouseDown={keepFocus}
        onClick={(event) => {
          pressedByKey(event);
          dictation.cancel();
        }}>
        <X aria-hidden="true" className="size-4 shrink-0" />
      </Button>
      {phase === 'asking' ? (
        <Asking />
      ) : phase === 'recording' ? (
        <>
          <LevelBars live />
          <RecordedTime />
          {sends ? (
            <span
              aria-hidden="true"
              data-slot="dictation-sends"
              className="shrink-0 text-[13px] whitespace-nowrap text-foreground">
              {SENDS_AFTER_PAUSE}
            </span>
          ) : null}
        </>
      ) : (
        <Transcribing />
      )}
    </div>
  );
}

/** Ends the recording and leaves its words in the field; it never sends. */
export function DictationInsertButton({
  phase,
  className,
}: {
  phase: DictationPhase;
  className?: string;
}): React.JSX.Element {
  const press = useComposerPressClass();
  const waits = phase !== 'recording';
  return (
    <Button
      type="button"
      size="icon"
      data-slot="dictation-insert"
      className={cn(
        press,
        'text-primary-foreground aria-disabled:bg-accent aria-disabled:text-hint aria-disabled:opacity-100',
        className,
      )}
      aria-label="Finish dictation (Enter)"
      title="Finish dictation (Enter)"
      aria-disabled={waits}
      onMouseDown={keepFocus}
      onClick={(event) => {
        pressedByKey(event);
        if (!waits) {
          dictation.finish();
        }
      }}>
      <Check aria-hidden="true" className="size-4 shrink-0" />
    </Button>
  );
}

const PHASE_SAID: Record<DictationPhase, string> = {
  asking: '',
  recording: 'Recording',
  transcribing: 'Transcribing',
};

const TEXT_AT_END = 'New words appear when you stop';

/** What a screen reader hears of the recording. */
export function DictationAnnouncer({
  view: { phase, textAtEnd, sends },
}: {
  view: ComposerDictationView;
}): React.JSX.Element {
  return (
    <span className="sr-only" aria-live="polite">
      {phase === null ? '' : PHASE_SAID[phase]}
      {sends ? <span>. {SENDS_AFTER_PAUSE}</span> : null}
      {textAtEnd ? <span>. {TEXT_AT_END}</span> : null}
    </span>
  );
}

/** Under the field once the words stop coming while the recording goes on. */
export function DictationAtEndNote({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <p
      aria-hidden="true"
      data-slot="dictation-at-end"
      className={cn('m-0 text-xs text-muted-foreground', className)}>
      {TEXT_AT_END}
    </p>
  );
}

const NOTICE_SENTENCES: Record<DictationNotice, string> = {
  denied:
    'Geniro can’t use the microphone. Allow it in System Settings → Privacy & Security.',
  'no-microphone': 'No microphone found. Connect one and try again.',
  'not-started':
    'The microphone couldn’t be started. Try another one in Settings.',
  'no-speech': 'No speech heard. Check the microphone and try again.',
  failed:
    'Couldn’t finish the text. The recording is kept; discarding it leaves the message as it is.',
  lost: 'The microphone disconnected. What you said before that is in the message.',
  full: `A recording ends after ${DICTATION_MAX_SECONDS / 60} minutes. What you said is in the message.`,
  missed:
    'Some of what you said couldn’t be turned into text. Read the message before you send it.',
};

/** Why nothing, or not everything, was written, and the way on from it. */
export function DictationAlert({
  view: { place, notice },
}: {
  view: ComposerDictationView;
}): React.JSX.Element | null {
  if (notice === null) {
    return null;
  }
  const { key } = place;
  const again = (label: string): [string, () => void] => [
    label,
    () => void dictation.start(place),
  ];
  const actions: Record<DictationNotice, [string, () => void][]> = {
    denied: [
      [
        'Open System Settings',
        () => void window.geniro.openMicrophoneSettings(),
      ],
    ],
    'no-microphone': [again('Try again')],
    'not-started': [again('Try again'), ['Open Settings', openVoiceSettings]],
    'no-speech': [again('Try again')],
    failed: [
      ['Retry', () => dictation.retry(key)],
      ['Discard recording', () => dictation.dismiss(key)],
    ],
    lost: [again('Dictate again')],
    full: [again('Dictate again')],
    missed: [],
  };
  return (
    <ErrorBanner
      data-slot="dictation-alert"
      tone="warning"
      size="sm"
      announce="status"
      message={NOTICE_SENTENCES[notice]}
      action={
        <span className="flex items-center gap-[12px]">
          {actions[notice].map(([label, onPress]) => (
            <Button
              key={label}
              type="button"
              variant="link"
              size="sm"
              className="h-[24px] p-0 text-xs"
              onClick={onPress}>
              {label}
            </Button>
          ))}
        </span>
      }
      onDismiss={notice === 'failed' ? undefined : () => dictation.dismiss(key)}
    />
  );
}
