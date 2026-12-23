// @vitest-environment jsdom
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import { DEFAULT_VOICE_INPUT } from '../../shared/contracts';
import {
  Dictation,
  type DictationDeps,
  type DictationField,
  HOLD_MS,
  joinSpoken,
} from './dictation';
import {
  type Recorder,
  type RecorderEvents,
  RecorderStartError,
} from './recorder';

const SPOKEN = 'сделай commit';

class FakeMicrophone {
  events: RecorderEvents | null = null;
  discarded = 0;
  pcm = new Int16Array([1, 2, 3]);

  start = vi.fn(
    async (
      _microphoneId: string | null,
      events: RecorderEvents,
    ): Promise<Recorder> => {
      this.events = events;
      return {
        finish: async () => this.pcm,
        discard: () => {
          this.discarded += 1;
        },
      };
    },
  );
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
} {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

let microphone: FakeMicrophone;
let deps: {
  [K in keyof DictationDeps]: Mock<DictationDeps[K]>;
};
let dictation: Dictation;

function fieldFor(
  key: string,
  text = '',
  thread = false,
): DictationField & {
  area: HTMLTextAreaElement;
  append: ReturnType<typeof vi.fn>;
} {
  const root = document.createElement('div');
  const area = document.createElement('textarea');
  area.value = text;
  root.append(area);
  document.body.append(root);
  const append = vi.fn(() => true);
  return {
    place: { key, append },
    root: () => root,
    field: () => area,
    thread,
    area,
    append,
  };
}

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) {
    await Promise.resolve();
  }
};

const phase = (): string | null => dictation.state.get().active?.phase ?? null;

beforeEach(() => {
  microphone = new FakeMicrophone();
  deps = {
    startRecorder: microphone.start,
    transcribe: vi.fn(async () => SPOKEN),
    prepare: vi.fn(async () => undefined),
    askAccess: vi.fn(async () => 'granted' as const),
    settings: vi.fn(() => DEFAULT_VOICE_INPUT),
    onHomeless: vi.fn(),
    onUnseenFailure: vi.fn(),
  };
  dictation = new Dictation(deps);
  document.execCommand = vi.fn(
    (_command: string, _ui?: boolean, words?: string) => {
      const area = document.activeElement as HTMLTextAreaElement;
      area.setRangeText(
        words ?? '',
        area.selectionStart,
        area.selectionEnd,
        'end',
      );
      return true;
    },
  ) as typeof document.execCommand;
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('a dictation', () => {
  it('writes the words at the caret, spaced from what is around it, and ends idle', async () => {
    const field = fieldFor('a', 'Сначала потом push');
    dictation.register(field);
    field.area.focus();
    field.area.setSelectionRange(7, 7);

    dictation.press(field.place, 0);
    expect(phase()).toBe('asking');
    await settle();
    expect(phase()).toBe('recording');
    dictation.finish();
    expect(phase()).toBe('transcribing');
    await settle();

    expect(field.area.value).toBe('Сначала сделай commit потом push');
    expect(field.append).not.toHaveBeenCalled();
    expect(phase()).toBeNull();
    expect(dictation.state.get().notices).toEqual({});
  });

  it('separates the words from a letter right after the caret', async () => {
    const field = fieldFor('a', 'push');
    dictation.register(field);
    field.area.focus();
    field.area.setSelectionRange(0, 0);
    await dictation.start(field.place);
    dictation.finish();
    await settle();
    expect(field.area.value).toBe('сделай commit push');
  });

  it('adds to the draft, leaving focus alone, when the user went on to another field', async () => {
    const field = fieldFor('a');
    dictation.register(field);
    const search = document.createElement('input');
    document.body.append(search);
    await dictation.start(field.place);
    search.focus();
    dictation.finish();
    await settle();
    expect(document.activeElement).toBe(search);
    expect(field.append).toHaveBeenCalledWith(SPOKEN);
  });

  it('makes one recording at a time: a second press ends the first and starts none', async () => {
    const first = fieldFor('a');
    const second = fieldFor('b');
    dictation.register(first);
    dictation.register(second);
    await dictation.start(first.place);
    dictation.press(second.place, 0);
    await settle();
    expect(microphone.start).toHaveBeenCalledTimes(1);
    expect(first.area.value).toBe(SPOKEN);
    expect(second.area.value).toBe('');
  });

  it('cancels without writing, stops the microphone and aborts the transcription', async () => {
    const field = fieldFor('a', 'draft');
    dictation.register(field);
    const answer = deferred<string>();
    deps.transcribe.mockReturnValue(answer.promise);

    await dictation.start(field.place);
    dictation.cancel();
    expect(microphone.discarded).toBe(1);
    expect(deps.transcribe).not.toHaveBeenCalled();

    await dictation.start(field.place);
    dictation.finish();
    await settle();
    const cancelled = deps.transcribe.mock.calls[0]![2];
    dictation.cancel();
    expect(cancelled.aborted).toBe(true);
    answer.resolve(SPOKEN);
    await settle();
    expect(field.area.value).toBe('draft');
    expect(field.append).not.toHaveBeenCalled();
    expect(phase()).toBeNull();
  });

  it('turns the microphone off when it starts after the user cancelled', async () => {
    const field = fieldFor('a');
    dictation.register(field);
    const access = deferred<'granted'>();
    deps.askAccess.mockReturnValue(access.promise);
    const started = dictation.start(field.place);
    dictation.cancel();
    access.resolve('granted');
    await started;
    expect(microphone.start).not.toHaveBeenCalled();
    expect(phase()).toBeNull();
  });
});

describe('holding to talk', () => {
  it('goes on recording after a short press and ends with a held one', async () => {
    const field = fieldFor('a');
    dictation.register(field);

    dictation.press(field.place, 0);
    await settle();
    dictation.release(HOLD_MS - 1);
    expect(phase()).toBe('recording');
    dictation.press(field.place, 5_000);
    await settle();
    expect(field.area.value).toBe(SPOKEN);

    dictation.press(field.place, 10_000);
    await settle();
    dictation.release(10_000 + HOLD_MS);
    expect(phase()).toBe('transcribing');
  });
});

describe('where the words go when the field left the screen', () => {
  it('ends the recording and writes into the draft it began in', async () => {
    const field = fieldFor('thread-1');
    const leave = dictation.register(field);
    const other = fieldFor('thread-2');
    await dictation.start(field.place);
    leave();
    dictation.register(other);
    microphone.events!.onLevel(0.5, 1);
    await settle();
    expect(field.append).toHaveBeenCalledWith(SPOKEN);
    expect(other.area.value).toBe('');
    expect(deps.onHomeless).not.toHaveBeenCalled();
  });

  it('shows the words when the draft is gone too', async () => {
    const field = fieldFor('call');
    const leave = dictation.register(field);
    field.append.mockReturnValue(false);
    await dictation.start(field.place);
    dictation.finish();
    leave();
    await settle();
    expect(deps.onHomeless).toHaveBeenCalledWith(SPOKEN);
  });
});

describe('what goes wrong', () => {
  it('keeps the recording of a failed transcription until Retry writes it', async () => {
    const field = fieldFor('a');
    dictation.register(field);
    deps.transcribe.mockRejectedValueOnce(new Error('daemon gone'));
    await dictation.start(field.place);
    dictation.finish();
    await settle();
    expect(dictation.state.get().notices).toEqual({ a: 'failed' });
    expect(deps.onUnseenFailure).not.toHaveBeenCalled();

    await dictation.start(field.place);
    expect(microphone.start).toHaveBeenCalledTimes(1);

    dictation.retry('a');
    await settle();
    expect(deps.transcribe).toHaveBeenLastCalledWith(
      microphone.pcm,
      DEFAULT_VOICE_INPUT,
      expect.any(AbortSignal),
    );
    expect(field.area.value).toBe(SPOKEN);
    expect(dictation.state.get().notices).toEqual({});
  });

  it('keeps the recording when a Retry is cancelled, and says so', async () => {
    const field = fieldFor('a');
    dictation.register(field);
    deps.transcribe.mockRejectedValueOnce(new Error('daemon gone'));
    await dictation.start(field.place);
    dictation.finish();
    await settle();

    deps.transcribe.mockReturnValueOnce(deferred<string>().promise);
    dictation.retry('a');
    dictation.cancel();
    expect(dictation.state.get()).toMatchObject({
      active: null,
      notices: { a: 'failed' },
    });

    dictation.retry('a');
    await settle();
    expect(field.area.value).toBe(SPOKEN);
  });

  it('writes a retried recording into its field drawn again since', async () => {
    const field = fieldFor('a');
    const leave = dictation.register(field);
    field.append.mockReturnValue(false);
    deps.transcribe.mockRejectedValueOnce(new Error('daemon gone'));
    await dictation.start(field.place);
    dictation.finish();
    await settle();
    leave();
    const again = fieldFor('a');
    dictation.register(again);
    dictation.retry('a');
    await settle();
    expect(again.area.value).toBe(SPOKEN);
    expect(deps.onHomeless).not.toHaveBeenCalled();
  });

  it('lets a discarded recording go, and the field dictates again', async () => {
    const field = fieldFor('a');
    dictation.register(field);
    deps.transcribe.mockRejectedValueOnce(new Error('daemon gone'));
    await dictation.start(field.place);
    dictation.finish();
    await settle();
    dictation.dismiss('a');
    dictation.retry('a');
    expect(phase()).toBeNull();
    await dictation.start(field.place);
    expect(phase()).toBe('recording');
  });

  it('says so elsewhere when it fails with its field off screen', async () => {
    const field = fieldFor('a');
    const leave = dictation.register(field);
    deps.transcribe.mockRejectedValueOnce(new Error('daemon gone'));
    await dictation.start(field.place);
    dictation.finish();
    leave();
    await settle();
    expect(deps.onUnseenFailure).toHaveBeenCalledWith('a');
  });

  it('writes nothing for silence', async () => {
    const field = fieldFor('a', 'draft');
    dictation.register(field);
    deps.transcribe.mockResolvedValue(null);
    await dictation.start(field.place);
    dictation.finish();
    await settle();
    expect(field.area.value).toBe('draft');
    expect(dictation.state.get().notices).toEqual({ a: 'no-speech' });
  });

  it('writes what was said before the microphone went away, and says it did', async () => {
    const field = fieldFor('a');
    dictation.register(field);
    await dictation.start(field.place);
    microphone.events!.onLost();
    await settle();
    expect(field.area.value).toBe(SPOKEN);
    expect(dictation.state.get().notices).toEqual({ a: 'lost' });
    dictation.forget('a');
    expect(dictation.state.get().notices).toEqual({});
  });

  it('reads a microphone that went away before a word as no microphone', async () => {
    const field = fieldFor('a');
    dictation.register(field);
    deps.transcribe.mockResolvedValue(null);
    await dictation.start(field.place);
    microphone.events!.onLost();
    await settle();
    expect(dictation.state.get().notices).toEqual({ a: 'no-microphone' });
  });

  it('never opens the microphone macOS denied', async () => {
    const field = fieldFor('a');
    dictation.register(field);
    deps.askAccess.mockResolvedValue('denied');
    await dictation.start(field.place);
    expect(microphone.start).not.toHaveBeenCalled();
    expect(dictation.state.get().notices).toEqual({ a: 'denied' });
  });

  it.each(['no-microphone', 'not-started'] as const)(
    'names a microphone that is %s',
    async (failure) => {
      const field = fieldFor('a');
      dictation.register(field);
      microphone.start.mockRejectedValue(new RecorderStartError(failure));
      await dictation.start(field.place);
      expect(dictation.state.get().notices).toEqual({ a: failure });
      expect(phase()).toBeNull();
    },
  );
});

describe('the offer of the model', () => {
  const focused = (yes: boolean): void => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(yes);
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('goes with the last field of its draft', () => {
    const leave = dictation.register(fieldFor('a'));
    const leaveTwin = dictation.register(fieldFor('a'));
    dictation.offer('a');
    leave();
    expect(dictation.state.get().offer).toBe('a');
    leaveTwin();
    expect(dictation.state.get().offer).toBeNull();
  });

  it('records when the model arrives with its field on screen', async () => {
    focused(true);
    const field = fieldFor('a');
    dictation.register(field);
    dictation.offer('a');
    dictation.startOffered(field.place);
    await settle();
    expect(phase()).toBe('recording');
    expect(dictation.state.get().offer).toBeNull();
  });

  it('never opens the microphone once the user is in another app', async () => {
    focused(false);
    const field = fieldFor('a');
    dictation.register(field);
    dictation.offer('a');
    dictation.startOffered(field.place);
    await settle();
    expect(microphone.start).not.toHaveBeenCalled();
    expect(dictation.state.get().offer).toBeNull();
  });
});

describe('the field the shortcut writes into', () => {
  it('is the focused one, else the open thread’s, never a disabled one', () => {
    const thread = fieldFor('thread', '', true);
    const card = fieldFor('card');
    dictation.register(card);
    dictation.register(thread);
    expect(dictation.target(card.area)?.place.key).toBe('card');
    expect(dictation.target(document.body)?.place.key).toBe('thread');
    thread.area.disabled = true;
    expect(dictation.target(document.body)).toBeNull();
  });
});

describe('joinSpoken', () => {
  it.each([
    ['', 'a', 'a'],
    ['x', 'a', 'x a'],
    ['x ', 'a', 'x a'],
    ['x\n', 'a', 'x\na'],
  ])('%j + %j', (text, spoken, joined) => {
    expect(joinSpoken(text, spoken)).toBe(joined);
  });
});
