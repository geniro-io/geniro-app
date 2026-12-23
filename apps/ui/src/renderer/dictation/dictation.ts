import type {
  MicrophoneAccess,
  VoiceInputSettings,
} from '../../shared/contracts';
import { createLiveValue, type LiveValue } from '../components/live-value';
import {
  type Recorder,
  type RecorderFailure,
  RecorderStartError,
  type StartRecorder,
} from './recorder';

/** A press held this long is held to talk, and ends when it is let go. */
export const HOLD_MS = 300;

export const LEVEL_BARS = 33;

/** A field dictation can write into, and the draft behind it. */
export interface DictationPlace {
  /** Names the draft, so a recording comes back to where it began. */
  key: string;
  /** Adds the words to the draft while its field is not on screen; false when the draft is gone. */
  append: (spoken: string) => boolean;
}

export interface DictationField {
  place: DictationPlace;
  root: () => HTMLElement | null;
  field: () => HTMLTextAreaElement | null;
  /** The open thread's own field, which the shortcut falls back to. */
  thread: boolean;
}

export type DictationPhase = 'asking' | 'recording' | 'transcribing';

export type DictationNotice =
  RecorderFailure | 'no-speech' | 'failed' | 'lost' | 'full';

export interface DictationState {
  active: { key: string; phase: DictationPhase } | null;
  notices: Readonly<Record<string, DictationNotice>>;
  /** The draft whose field shows the offer to download the model. */
  offer: string | null;
}

export interface DictationMeter {
  levels: readonly number[];
  seconds: number;
}

export interface DictationDeps {
  startRecorder: StartRecorder;
  /** The words, or null when nobody spoke. */
  transcribe: (
    pcm: Int16Array,
    settings: VoiceInputSettings,
    cancelled: AbortSignal,
  ) => Promise<string | null>;
  prepare: () => Promise<void>;
  askAccess: () => Promise<MicrophoneAccess>;
  settings: () => VoiceInputSettings;
  /** The draft is gone: the words have to be shown somewhere else. */
  onHomeless: (spoken: string) => void;
  /** Failed while its field was off screen, where nobody sees the notice. */
  onUnseenFailure: (key: string) => void;
}

interface Run {
  place: DictationPlace;
  controller: AbortController;
  recorder: Recorder | null;
}

interface KeptRecording {
  place: DictationPlace;
  pcm: Int16Array;
  after: 'lost' | 'full' | null;
}

const SILENT: DictationMeter = {
  levels: Array.from({ length: LEVEL_BARS }, () => 0),
  seconds: 0,
};

/** Spoken words after what is there already, with one space between. */
export function joinSpoken(text: string, spoken: string): string {
  return text === '' || /\s$/.test(text)
    ? `${text}${spoken}`
    : `${text} ${spoken}`;
}

function typeAtCaret(target: DictationField, spoken: string): boolean {
  const field = target.field();
  if (field === null || field.disabled) {
    return false;
  }
  const focused = document.activeElement;
  if (focused !== field) {
    if (
      focused !== null &&
      focused !== document.body &&
      target.root()?.contains(focused) !== true
    ) {
      return false;
    }
    field.focus();
  }
  const before = field.value.slice(0, field.selectionStart);
  const after = field.value.slice(field.selectionEnd);
  const words = `${joinSpoken(before, spoken).slice(before.length)}${
    after === '' || /^\s/.test(after) ? '' : ' '
  }`;
  return document.execCommand('insertText', false, words);
}

/**
 * The window's one dictation. It lives outside the components, so a recording
 * outlasts the field it began in and its words go to that field's draft. The
 * sound is held only here: until its words are written, it is cancelled, or the
 * window closes.
 */
export class Dictation {
  readonly state: LiveValue<DictationState> = createLiveValue<DictationState>({
    active: null,
    notices: {},
    offer: null,
  });
  readonly meter: LiveValue<DictationMeter> = createLiveValue(SILENT);

  private run: Run | null = null;
  private pressedAt: number | null = null;
  private readonly fields = new Set<DictationField>();
  private readonly kept = new Map<string, KeptRecording>();

  constructor(private readonly deps: DictationDeps) {}

  register(field: DictationField): () => void {
    const { key } = field.place;
    this.fields.add(field);
    return () => {
      this.fields.delete(field);
      if (
        this.state.get().offer === key &&
        ![...this.fields].some((other) => other.place.key === key)
      ) {
        this.offer(null);
      }
    };
  }

  /** The field the shortcut writes into: the focused one, else the open thread's. */
  target(focused: EventTarget | null): DictationField | null {
    const shown = [...this.fields].filter(
      (field) => this.isShown(field) && field.field()?.disabled === false,
    );
    return (
      shown.find((field) => field.field() === focused) ??
      shown.find((field) => field.thread) ??
      null
    );
  }

  /** A press of the button or the key: starts, or ends what is being recorded. `at` is the event's own time, so a busy window never reads a tap as a hold. */
  press(place: DictationPlace, at: number): void {
    if (this.run !== null) {
      this.finish();
      return;
    }
    this.pressedAt = at;
    void this.start(place);
  }

  /** The press was let go: a held one ends here, a short one goes on recording. */
  release(at: number): void {
    const { pressedAt } = this;
    this.pressedAt = null;
    if (pressedAt !== null && at - pressedAt >= HOLD_MS) {
      this.finish();
    }
  }

  async start(place: DictationPlace): Promise<void> {
    if (this.run !== null || this.kept.has(place.key)) {
      return;
    }
    const run: Run = {
      place,
      controller: new AbortController(),
      recorder: null,
    };
    this.run = run;
    this.meter.set(SILENT);
    this.show(run, 'asking', null);
    try {
      if ((await this.deps.askAccess()) !== 'granted') {
        throw new RecorderStartError('denied');
      }
      if (this.run !== run) {
        return;
      }
      this.deps.prepare().catch(() => undefined);
      const recorder = await this.deps.startRecorder(
        this.deps.settings().microphoneId,
        {
          onLevel: (level, seconds) => this.heard(run, level, seconds),
          onLost: () => this.finish('lost'),
          onFull: () => this.finish('full'),
        },
      );
      if (this.run !== run || this.shownAt(place) === null) {
        recorder.discard();
        this.end(run, null);
        return;
      }
      run.recorder = recorder;
      this.show(run, 'recording', null);
    } catch (err) {
      this.end(
        run,
        err instanceof RecorderStartError ? err.failure : 'not-started',
      );
    }
  }

  /** Ends the recording and writes its words. Before the microphone is on there is nothing to write. */
  finish(after: KeptRecording['after'] = null): void {
    const { run } = this;
    this.pressedAt = null;
    if (run === null || this.state.get().active?.phase === 'transcribing') {
      return;
    }
    if (run.recorder === null) {
      this.cancel();
      return;
    }
    this.show(run, 'transcribing', null);
    void run.recorder.finish().then((pcm) => this.transcribe(run, pcm, after));
  }

  cancel(): void {
    const { run } = this;
    this.pressedAt = null;
    if (run !== null) {
      run.controller.abort();
      run.recorder?.discard();
      this.end(run, this.kept.has(run.place.key) ? 'failed' : null);
    }
  }

  retry(key: string): void {
    const kept = this.kept.get(key);
    if (kept === undefined || this.run !== null) {
      return;
    }
    const run: Run = {
      place: this.shownAt(kept.place)?.place ?? kept.place,
      controller: new AbortController(),
      recorder: null,
    };
    this.run = run;
    this.show(run, 'transcribing', null);
    void this.transcribe(run, kept.pcm, kept.after);
  }

  /** Takes the notice away, and the recording it kept. */
  dismiss(key: string): void {
    this.kept.delete(key);
    this.state.set((state) => ({
      ...state,
      notices: withNotice(state.notices, key, null),
    }));
  }

  /** The message was sent: a notice about it goes, a kept recording stays. */
  forget(key: string): void {
    const notice = this.state.get().notices[key];
    if (notice === 'lost' || notice === 'full') {
      this.dismiss(key);
    }
  }

  offer(key: string | null): void {
    this.state.set((state) => ({ ...state, offer: key }));
  }

  /** The offered model arrived: records at once, unless the user has turned to something else meanwhile. */
  startOffered(place: DictationPlace): void {
    this.offer(null);
    if (document.hasFocus() && this.shownAt(place) !== null) {
      void this.start(place);
    }
  }

  private async transcribe(
    run: Run,
    pcm: Int16Array,
    after: KeptRecording['after'],
  ): Promise<void> {
    const { place } = run;
    let spoken: string | null;
    try {
      spoken =
        pcm.length === 0
          ? null
          : await this.deps.transcribe(
              pcm,
              this.deps.settings(),
              run.controller.signal,
            );
    } catch {
      if (this.run === run) {
        this.kept.set(place.key, { place, pcm, after });
        this.end(run, 'failed');
        if (this.shownAt(place) === null) {
          this.deps.onUnseenFailure(place.key);
        }
      }
      return;
    }
    if (this.run !== run) {
      return;
    }
    this.kept.delete(place.key);
    if (spoken === null) {
      this.end(run, after === 'lost' ? 'no-microphone' : 'no-speech');
      return;
    }
    const field = this.shownAt(place);
    const written =
      (field !== null && typeAtCaret(field, spoken)) ||
      (field?.place ?? place).append(spoken);
    this.end(run, written ? after : null);
    if (!written) {
      this.deps.onHomeless(spoken);
    }
  }

  private heard(run: Run, level: number, seconds: number): void {
    if (this.run !== run) {
      return;
    }
    this.meter.set(({ levels }) => ({
      levels: [...levels.slice(1), level],
      seconds,
    }));
    if (this.shownAt(run.place) === null) {
      this.finish();
    }
  }

  /** The field of this draft on screen: the very one the place came from when it is still there, else one drawn again since. */
  private shownAt({ key, append }: DictationPlace): DictationField | null {
    const shown = [...this.fields].filter(
      (field) => field.place.key === key && this.isShown(field),
    );
    return (
      shown.find((field) => field.place.append === append) ?? shown[0] ?? null
    );
  }

  private isShown(field: DictationField): boolean {
    const root = field.root();
    return root !== null && root.checkVisibility?.() !== false;
  }

  private show(
    run: Run,
    phase: DictationPhase,
    notice: DictationNotice | null,
  ): void {
    this.state.set((state) => ({
      ...state,
      active: { key: run.place.key, phase },
      notices: withNotice(state.notices, run.place.key, notice),
    }));
  }

  private end(run: Run, notice: DictationNotice | null): void {
    if (this.run !== run) {
      return;
    }
    this.run = null;
    this.state.set((state) => ({
      ...state,
      active: null,
      notices: withNotice(state.notices, run.place.key, notice),
    }));
  }
}

function withNotice(
  notices: DictationState['notices'],
  key: string,
  notice: DictationNotice | null,
): DictationState['notices'] {
  const { [key]: _gone, ...rest } = notices;
  return notice === null ? rest : { ...rest, [key]: notice };
}
