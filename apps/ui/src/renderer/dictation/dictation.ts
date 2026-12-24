import type {
  MicrophoneAccess,
  VoiceInputSettings,
} from '../../shared/contracts';
import { createLiveValue, type LiveValue } from '../components/live-value';
import { FieldWriter } from './field-writer';
import { LiveDraft } from './live-draft';
import { type HeardLive, LiveWords, wordsOf } from './live-words';
import {
  DICTATION_SAMPLE_RATE,
  type Recorder,
  type RecorderFailure,
  RecorderStartError,
  type StartRecorder,
} from './recorder';

/** A press held this long is held to talk, and ends when it is let go. */
export const HOLD_MS = 300;

export const LEVEL_BARS = 33;

/** Speech is heard while it goes on at most this often, and never for more than half of the time. */
export const HEAR_EVERY_MS = 600;
const HEAR_FROM_SECONDS = 1;
/** A Mac that takes this long twice in a row for the open words alone is too slow: the text comes when the recording ends. */
export const HEAR_TOO_SLOW_MS = 3_000;

/** This long after the last text landed in the field, a press to send is taken for one more press to finish. */
export const LANDED_MS = 1_000;

/** A field dictation can write into, and the draft behind it. */
export interface DictationPlace {
  /** Names the draft, so a recording comes back to where it began. */
  key: string;
  /** Changes the draft while its field is not on screen; false when the draft is gone. */
  rewrite: (change: (text: string) => string) => boolean;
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
  RecorderFailure | 'no-speech' | 'failed' | 'lost' | 'full' | 'missed';

export interface DictationState {
  active: { key: string; phase: DictationPhase } | null;
  notices: Readonly<Record<string, DictationNotice>>;
  /** The draft whose last text landed less than {@link LANDED_MS} ago: nothing sends it yet. */
  landed: string | null;
  /** The draft whose field shows the offer to download the model. */
  offer: string | null;
}

export interface DictationMeter {
  levels: readonly number[];
  seconds: number;
}

/** How far the text of a finished recording is, in seconds of its sound. */
export interface DictationReading {
  read: number;
  of: number;
}

export interface DictationDeps {
  startRecorder: StartRecorder;
  /** The words, empty when nobody spoke; `missed` when some speech got none. */
  transcribe: (
    pcm: Int16Array,
    settings: VoiceInputSettings,
    cancelled: AbortSignal,
    onRead: (seconds: number) => void,
  ) => Promise<{ text: string; missed: boolean }>;
  /** The words so far, and how many samples the next hearing leaves out. */
  hear: (
    pcm: Int16Array,
    settings: VoiceInputSettings,
    cancelled: AbortSignal,
  ) => Promise<HeardLive & { settledSamples: number; missed: boolean }>;
  prepare: () => Promise<void>;
  askAccess: () => Promise<MicrophoneAccess>;
  settings: () => VoiceInputSettings;
  /** The draft is gone: the words have to be shown somewhere else. */
  onHomeless: (spoken: string) => void;
  /** Failed while its field was off screen, where nobody sees the notice. */
  onUnseenFailure: (key: string) => void;
}

/** What a recording wrote into its draft so far. */
interface Written {
  draft: LiveDraft;
  writer: FieldWriter;
  /** How many fixed words lie before the piece still being written. */
  closed: number;
}

interface Hearing {
  /** Not before this, on `performance.now()`'s clock. */
  next: number;
  slow: number;
  running: AbortController | null;
}

/** What the hearings of a recording settled, and what they showed. */
interface Heard {
  /** The sample the next hearing starts at. */
  from: number;
  /** The speech before it, each stretch heard whole. */
  settled: string[];
  /** Some of that speech got no words. */
  missed: boolean;
  words: LiveWords;
}

interface Run {
  place: DictationPlace;
  controller: AbortController;
  recorder: Recorder | null;
  /** Null when speech is not heard while it goes on: the text comes at the end. */
  hearing: Hearing | null;
  heard: Heard;
  written: Written | null;
  retried: boolean;
}

interface KeptRecording {
  place: DictationPlace;
  heard: Heard;
  written: Written | null;
  /** What no hearing settled. */
  pcm: Int16Array;
  after: 'lost' | 'full' | null;
}

const SILENT: DictationMeter = {
  levels: Array.from({ length: LEVEL_BARS }, () => 0),
  seconds: 0,
};

/** The field to write into, focused unless the user is somewhere else on the screen. */
function writable(target: DictationField | null): HTMLTextAreaElement | null {
  const field = target?.field() ?? null;
  if (field === null || field.disabled) {
    return null;
  }
  const focused = document.activeElement;
  if (
    focused === null ||
    focused === document.body ||
    (focused !== field && target?.root()?.contains(focused) === true)
  ) {
    field.focus();
  }
  return field;
}

function writtenInto(text: string, start: number, end = start): Written {
  return {
    draft: new LiveDraft(text, start, end),
    writer: new FieldWriter(text, { start, end }),
    closed: 0,
  };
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
    landed: null,
    offer: null,
  });
  readonly meter: LiveValue<DictationMeter> = createLiveValue(SILENT);
  /** Null until the daemon first says how far it is. */
  readonly reading: LiveValue<DictationReading | null> =
    createLiveValue<DictationReading | null>(null);

  private run: Run | null = null;
  /** An input method is in the middle of a word, which a write would cut off. */
  composing = false;
  private pressedAt: number | null = null;
  private landedTimer: ReturnType<typeof setTimeout> | undefined;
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

  /**
   * Whether the text of this draft has only just come. Until then a press
   * finishes the dictation and never sends, and a person who pressed once more
   * has not read the words yet.
   */
  hasJustLanded(key: string): boolean {
    return this.state.get().landed === key;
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
      hearing: null,
      heard: { from: 0, settled: [], missed: false, words: new LiveWords() },
      written: null,
      retried: false,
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
      const field = this.shownAt(place)?.field() ?? null;
      if (field !== null) {
        run.written = writtenInto(
          field.value,
          field.selectionStart,
          field.selectionEnd,
        );
      }
      run.hearing = { next: 0, slow: 0, running: null };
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
      this.land(run.place.key);
      return;
    }
    this.show(run, 'transcribing', null);
    run.hearing?.running?.abort();
    void run.recorder
      .finish()
      .then((pcm) => this.transcribe(run, pcm.subarray(run.heard.from), after));
  }

  cancel(): void {
    const { run } = this;
    this.pressedAt = null;
    if (run !== null) {
      run.controller.abort();
      run.hearing?.running?.abort();
      run.recorder?.discard();
      if (!run.retried) {
        this.takeBack(run);
      }
      this.end(run, this.kept.has(run.place.key) ? 'failed' : null);
    }
    this.land(null);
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
      hearing: null,
      heard: kept.heard,
      written: kept.written,
      retried: true,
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
    if (notice === 'lost' || notice === 'full' || notice === 'missed') {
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
    let last = { text: '', missed: false };
    const before = run.heard.from / DICTATION_SAMPLE_RATE;
    const of = before + pcm.length / DICTATION_SAMPLE_RATE;
    this.reading.set(null);
    try {
      last =
        pcm.length === 0
          ? last
          : await this.deps.transcribe(
              pcm,
              this.deps.settings(),
              run.controller.signal,
              (seconds) => {
                if (this.run === run) {
                  this.reading.set({ read: before + seconds, of });
                }
              },
            );
    } catch {
      if (this.run === run) {
        const { heard, written } = run;
        this.kept.set(place.key, { place, heard, written, pcm, after });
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
    const spoken = [...run.heard.settled, last.text].join(' ').trim();
    if (spoken === '') {
      this.takeBack(run);
      this.end(run, after === 'lost' ? 'no-microphone' : 'no-speech');
      return;
    }
    const written = this.writeLast(run, spoken);
    const missed = run.heard.missed || last.missed ? 'missed' : null;
    this.end(run, written ? (missed ?? after) : null);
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
      return;
    }
    this.follow(run);
    const { hearing } = run;
    if (
      hearing !== null &&
      hearing.running === null &&
      seconds >= HEAR_FROM_SECONDS &&
      performance.now() >= hearing.next
    ) {
      void this.hear(run, hearing);
    }
  }

  /** Hears the speech since the last pause once more, and writes what it is now. One at a time: a slow Mac hears less often. */
  private async hear(run: Run, hearing: Hearing): Promise<void> {
    const running = new AbortController();
    const startedAt = performance.now();
    hearing.running = running;
    try {
      const heard = await this.deps.hear(
        run.recorder!.heardSince(run.heard.from),
        this.deps.settings(),
        running.signal,
      );
      if (running.signal.aborted || this.run !== run) {
        return;
      }
      const now = performance.now();
      run.heard.from += heard.settledSamples;
      run.heard.settled.push(heard.settled);
      run.heard.missed ||= heard.missed;
      run.heard.words.hear(heard);
      hearing.next = Math.max(startedAt + HEAR_EVERY_MS, 2 * now - startedAt);
      if (now - startedAt <= HEAR_TOO_SLOW_MS) {
        hearing.slow = 0;
      } else if (heard.settled === '') {
        hearing.slow += 1;
      }
      if (hearing.slow > 1) {
        run.hearing = null;
      }
      this.writePartial(run);
    } catch {
      run.hearing = null;
    } finally {
      hearing.running = null;
    }
  }

  private writePartial(run: Run): void {
    const { words } = run.heard;
    const field = writable(this.shownAt(run.place));
    const { written } = run;
    if (field === null || written === null || this.composing) {
      return;
    }
    this.follow(run);
    const { draft } = written;
    const spoken = (): string[] =>
      [...words.fixedWords, ...words.looseWords].slice(written.closed);
    const { from, to } = draft.changeFor(spoken());
    const { selectionStart, selectionEnd } = field;
    if (draft.selected === null && selectionStart < to && selectionEnd > from) {
      draft.close();
      written.closed = words.fixedWords.length;
    }
    draft.write(spoken());
    written.writer.write(field, draft);
  }

  /** Takes over what the user did to the draft since the last write. */
  private follow(run: Run): void {
    const field = this.shownAt(run.place)?.field() ?? null;
    if (field !== null) {
      this.sync(run, field.value, field.selectionEnd);
    }
  }

  private sync(
    { written, heard: { words } }: Run,
    text: string,
    caret?: number,
  ): void {
    if (written?.draft.sync(text, caret) === true) {
      words.fix();
      written.closed = words.fixedWords.length;
    }
  }

  /** The final text takes the place of every partial the user left alone. */
  private writeLast(run: Run, spoken: string): boolean {
    return this.settle(run, (written) => {
      const { draft } = written;
      const closed = run.retried && draft.empty ? 0 : written.closed;
      draft.write(
        closed === 0 ? wordsOf(spoken) : run.heard.words.after(closed, spoken),
      );
    });
  }

  /** Takes every dictated word out of the draft; what the user typed stays. */
  private takeBack(run: Run): void {
    if (run.written?.draft.empty === false) {
      this.settle(run, ({ draft }) => draft.clear());
    }
  }

  private settle(run: Run, change: (written: Written) => void): boolean {
    const target = this.shownAt(run.place);
    const field = writable(target);
    if (field !== null) {
      run.written ??= writtenInto(field.value, field.selectionEnd);
      this.follow(run);
      change(run.written);
      const { draft, writer } = run.written;
      writer.finish(field, draft);
      return true;
    }
    return (target?.place ?? run.place).rewrite((text) => {
      run.written ??= writtenInto(text, text.length);
      this.sync(run, text);
      change(run.written);
      return run.written.draft.text;
    });
  }

  /** The field of this draft on screen: the very one the place came from when it is still there, else one drawn again since. */
  private shownAt({ key, rewrite }: DictationPlace): DictationField | null {
    const shown = [...this.fields].filter(
      (field) => field.place.key === key && this.isShown(field),
    );
    return (
      shown.find((field) => field.place.rewrite === rewrite) ?? shown[0] ?? null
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
    this.land(run.place.key);
    this.state.set((state) => ({
      ...state,
      active: null,
      notices: withNotice(state.notices, run.place.key, notice),
    }));
  }

  private land(key: string | null): void {
    clearTimeout(this.landedTimer);
    if (key !== null) {
      this.landedTimer = setTimeout(() => this.land(null), LANDED_MS);
    }
    this.state.set((state) => ({ ...state, landed: key }));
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
