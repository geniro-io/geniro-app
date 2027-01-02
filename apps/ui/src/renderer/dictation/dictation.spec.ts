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
  HEAR_EVERY_MS,
  HEAR_TOO_SLOW_MS,
  HOLD_MS,
} from './dictation';
import type { ReadNamesAround } from './names-around';
import {
  DICTATION_SAMPLE_RATE,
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
        heardSince: (sample) => new Int16Array([sample]),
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

type Heard = Awaited<ReturnType<DictationDeps['hear']>>;

const heard = (
  settled: string,
  tail: string,
  settledSamples = 0,
  spokenSamples: number | null = null,
): Heard => ({
  settled,
  tail,
  settledSamples,
  spokenSamples,
  missed: false,
});

const said = (
  text: string,
  missed = false,
): Awaited<ReturnType<DictationDeps['transcribe']>> => ({ text, missed });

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
  rewrite: Mock<(change: (text: string) => string) => boolean>;
  /** The draft as it is kept while its field is not on screen. */
  draft: { text: string };
} {
  const root = document.createElement('div');
  const area = document.createElement('textarea');
  area.value = text;
  root.append(area);
  document.body.append(root);
  const draft = { text };
  const rewrite = vi.fn((change: (text: string) => string) => {
    draft.text = change(draft.text);
    return true;
  });
  return {
    place: { key, rewrite },
    root: () => root,
    field: () => area,
    thread,
    area,
    rewrite,
    draft,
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
    transcribe: vi.fn(async () => said(SPOKEN)),
    hear: vi.fn(async () => heard('', '')),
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
    expect(field.rewrite).not.toHaveBeenCalled();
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

  it('writes into the draft, leaving focus alone, when the user went on to another field', async () => {
    const field = fieldFor('a');
    dictation.register(field);
    const search = document.createElement('input');
    document.body.append(search);
    await dictation.start(field.place);
    search.focus();
    dictation.finish();
    await settle();
    expect(document.activeElement).toBe(search);
    expect(field.area.value).toBe(SPOKEN);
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
    const answer = deferred<ReturnType<typeof said>>();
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
    answer.resolve(said(SPOKEN));
    await settle();
    expect(field.area.value).toBe('draft');
    expect(field.rewrite).not.toHaveBeenCalled();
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
    expect(field.draft.text).toBe(SPOKEN);
    expect(other.area.value).toBe('');
    expect(deps.onHomeless).not.toHaveBeenCalled();
  });

  it('shows the words when the draft is gone too', async () => {
    const field = fieldFor('call');
    const leave = dictation.register(field);
    field.rewrite.mockReturnValue(false);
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
      { language: 'auto', words: [] },
      expect.any(AbortSignal),
      expect.any(Function),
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

    deps.transcribe.mockReturnValueOnce(
      deferred<ReturnType<typeof said>>().promise,
    );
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
    field.rewrite.mockReturnValue(false);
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
    deps.transcribe.mockResolvedValue(said(''));
    await dictation.start(field.place);
    dictation.finish();
    await settle();
    expect(field.area.value).toBe('draft');
    expect(dictation.state.get().notices).toEqual({ a: 'no-speech' });
  });

  it('says that some speech got no words, whichever hearing found it, until the message is sent', async () => {
    const field = fieldFor('a');
    dictation.register(field);
    deps.transcribe.mockResolvedValue(said(SPOKEN, true));
    await dictation.start(field.place);
    microphone.events!.onFull();
    await settle();
    expect(field.area.value).toBe(SPOKEN);
    expect(dictation.state.get().notices).toEqual({ a: 'missed' });
    dictation.forget('a');
    expect(dictation.state.get().notices).toEqual({});

    deps.transcribe.mockResolvedValue(said(SPOKEN));
    deps.hear.mockResolvedValue({ ...heard('one', ''), missed: true });
    await dictation.start(field.place);
    microphone.events!.onLevel(0.5, 2);
    await settle();
    dictation.finish();
    await settle();
    expect(dictation.state.get().notices).toEqual({ a: 'missed' });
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
    deps.transcribe.mockResolvedValue(said(''));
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

  it('is the one of the half in use while two chats are open', () => {
    const left = fieldFor('left', '', true);
    const right = fieldFor('right', '', true);
    const half = document.createElement('section');
    half.dataset.halfActive = '';
    document.body.append(half);
    half.append(right.area);
    dictation.register(left);
    dictation.register(right);
    expect(dictation.target(document.body)?.place.key).toBe('right');
  });
});

describe('while the recording goes on', () => {
  let now = 0;
  let field: ReturnType<typeof fieldFor>;

  const start = async (
    text = '',
    caret = text.length,
    to = caret,
  ): Promise<void> => {
    field = fieldFor('a', text);
    dictation.register(field);
    field.area.focus();
    field.area.setSelectionRange(caret, to);
    await dictation.start(field.place);
  };
  const says = async (...answers: Heard[]): Promise<void> => {
    for (const answer of answers) {
      deps.hear.mockResolvedValueOnce(answer);
      now += 10_000;
      microphone.events!.onLevel(0.5, 2);
      await settle();
    }
  };
  const types = (at: number, text: string, to = at): void => {
    field.area.setRangeText(text, at, to, 'end');
  };

  beforeEach(() => {
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the words where the caret was, and the last text takes their place', async () => {
    await start('Сначала потом push', 7);
    await says(heard('', 'сделай'), heard('', 'сделай кометы'));
    expect(field.area.value).toBe('Сначала сделай кометы потом push');
    dictation.finish();
    await settle();
    expect(field.area.value).toBe('Сначала сделай commit потом push');
    expect(phase()).toBeNull();
  });

  it('hears again only what is not settled, and the last text keeps what is', async () => {
    await start();
    await says(heard('Первое. ', 'втор', 100), heard('', 'второе'));
    expect(deps.hear.mock.calls.map(([pcm]) => pcm[0])).toEqual([0, 100]);
    microphone.pcm = new Int16Array(120);
    deps.transcribe.mockResolvedValue(said('второе.'));
    dictation.finish();
    await settle();
    expect(deps.transcribe.mock.calls[0]![0]).toHaveLength(20);
    expect(field.area.value).toBe('Первое. второе.');
  });

  it('replaces the selected text with the first words, as typing does', async () => {
    await start('Левый край. МЕЖДУ Правый край!', 12, 17);
    expect(field.area.value).toBe('Левый край. МЕЖДУ Правый край!');
    await says(heard('', ''), heard('', 'сделай'));
    expect(field.area.value).toBe('Левый край. сделай Правый край!');
    expect(field.area.selectionStart).toBe('Левый край. сделай'.length);
    expect(field.area.selectionEnd).toBe('Левый край. сделай'.length);
    await says(heard('', 'сделай кометы'));
    dictation.finish();
    await settle();
    expect(field.area.value).toBe('Левый край. сделай commit Правый край!');
  });

  it('replaces the selected text on a Mac too slow to hear while it records', async () => {
    await start('one OLD two', 4, 7);
    dictation.finish();
    await settle();
    expect(field.area.value).toBe('one сделай commit two');
  });

  it('Escape brings the selected text back, selected', async () => {
    await start('one OLD two', 4, 7);
    await says(heard('new', 'words'));
    expect(field.area.value).toBe('one new words two');
    dictation.cancel();
    expect(field.area.value).toBe('one OLD two');
    expect(field.area.selectionStart).toBe(4);
    expect(field.area.selectionEnd).toBe(7);
  });

  it('leaves the selected text alone when nobody spoke', async () => {
    await start('one OLD two', 4, 7);
    await says(heard('', 'uh'), heard('', ''));
    deps.transcribe.mockResolvedValue(said(''));
    dictation.finish();
    await settle();
    expect(field.area.value).toBe('one OLD two');
    expect(dictation.state.get().notices).toEqual({ a: 'no-speech' });
  });

  it('Escape gives the draft back exactly', async () => {
    await start('a  b', 2);
    await says(heard('one', 'two'));
    expect(field.area.value).toBe('a one two b');
    dictation.cancel();
    expect(field.area.value).toBe('a  b');
  });

  it('Escape leaves what the user typed among the words', async () => {
    await start('draft');
    await says(heard('one two', ''));
    types(field.area.value.indexOf(' two'), ' MINE');
    await says(heard('three', ''));
    types(0, 'NEW ');
    dictation.cancel();
    expect(field.area.value).toBe('NEW draft MINE');
  });

  it('leaves words the user corrected alone and goes on after them', async () => {
    await start();
    await says(heard('', 'сделай кометы'));
    types(7, 'commit', 13);
    await says(heard('', 'сделай кометы и push'));
    expect(field.area.value).toBe('сделай commit и push');
    deps.transcribe.mockResolvedValue(said('Сделай кометы и пуш.'));
    dictation.finish();
    await settle();
    expect(field.area.value).toBe('сделай commit и пуш.');
  });

  it('goes on after what the user typed at the end of the words', async () => {
    await start();
    await says(heard('one', ''));
    types(3, ' typed');
    await says(heard('two', ''));
    expect(field.area.value).toBe('one typed two');
  });

  it('takes the caret along to the end of the words, also before a space', async () => {
    await start('Сначала  потом push', 8);
    await says(heard('', 'сделай'), heard('', 'сделай кометы и'));
    expect(field.area.selectionStart).toBe('Сначала сделай кометы и'.length);
    dictation.finish();
    await settle();
    expect(field.area.value).toBe('Сначала сделай commit потом push');
    expect(field.area.selectionStart).toBe('Сначала сделай commit'.length);
  });

  it('keeps the caret where the user put it', async () => {
    await start('draft text', 0);
    await says(heard('one', ''));
    field.area.setSelectionRange(8, 8);
    await says(heard('two', ''));
    expect(field.area.value).toBe('one two draft text');
    expect(field.area.selectionStart).toBe(12);
  });

  it('hears one stretch at a time and skips what a busy Mac cannot keep up with', async () => {
    await start();
    const slow = deferred<Heard>();
    deps.hear.mockReturnValueOnce(slow.promise);
    microphone.events!.onLevel(0.5, 2);
    now = 2_000;
    microphone.events!.onLevel(0.5, 4);
    expect(deps.hear).toHaveBeenCalledTimes(1);
    slow.resolve(heard('', 'one'));
    await settle();
    microphone.events!.onLevel(0.5, 4);
    expect(deps.hear).toHaveBeenCalledTimes(1);
    now = 4_000 + HEAR_EVERY_MS;
    microphone.events!.onLevel(0.5, 5);
    expect(deps.hear).toHaveBeenCalledTimes(2);
  });

  it('goes on hearing when it was the settled speech that took long', async () => {
    await start();
    deps.hear.mockImplementation(async () => {
      now += HEAR_TOO_SLOW_MS + 1;
      return heard('one', '');
    });
    for (let i = 0; i < 4; i += 1) {
      now += 20_000;
      microphone.events!.onLevel(0.5, 2);
      await settle();
    }
    expect(deps.hear).toHaveBeenCalledTimes(4);
    expect(dictation.state.get().active?.textAtEnd).toBeUndefined();
  });

  it.each([
    [
      'too slow',
      async () => {
        now += HEAR_TOO_SLOW_MS + 1;
        return heard('', '');
      },
      2,
    ],
    [
      'refused',
      async () => {
        throw new Error('busy');
      },
      1,
    ],
  ] as const)(
    'writes at the end only once hearing is %s',
    async (_why, answer, times) => {
      await start();
      deps.hear.mockImplementation(answer);
      for (let i = 0; i < 4; i += 1) {
        now += 20_000;
        microphone.events!.onLevel(0.5, 2);
        await settle();
      }
      expect(deps.hear).toHaveBeenCalledTimes(times);
      dictation.finish();
      await settle();
      expect(field.area.value).toBe(SPOKEN);
    },
  );

  it('a Retry writes over the words already there, not after them', async () => {
    await start('draft');
    await says(heard('one', 'too', 1));
    deps.transcribe.mockRejectedValueOnce(new Error('daemon gone'));
    dictation.finish();
    await settle();
    expect(field.area.value).toBe('draft one too');
    deps.transcribe.mockResolvedValue(said('two.'));
    dictation.retry('a');
    await settle();
    expect(field.area.value).toBe('draft one two.');
  });

  it('a field that leaves the screen gets the last text over the first in its draft', async () => {
    field = fieldFor('a', 'draft');
    const leave = dictation.register(field);
    await dictation.start(field.place);
    await says(heard('one', 'too', 1));
    field.draft.text = field.area.value;
    leave();
    deps.transcribe.mockResolvedValue(said('two.'));
    microphone.events!.onLevel(0.5, 3);
    await settle();
    expect(field.draft.text).toBe('draft one two.');
  });

  /** jsdom has neither state: `:focus-visible` tells a focus of the keyboard from one of the mouse, `:active` a key held down. */
  const controlBeside = (
    ...states: (':focus-visible' | ':active')[]
  ): HTMLButtonElement => {
    const control = document.createElement('button');
    vi.spyOn(control, 'matches').mockImplementation((selector) =>
      states.some((state) => state === selector),
    );
    field.root()!.append(control);
    return control;
  };

  it('goes on writing beside a control the user tabbed to, with undo, and leaves the focus on it', async () => {
    await start();
    const cancel = controlBeside(':focus-visible');
    cancel.focus();
    const moved = vi.fn();
    document.addEventListener('focusin', moved);
    await says(heard('one', ''));
    await says(heard('two', ''));
    document.removeEventListener('focusin', moved);
    expect(field.area.value).toBe('one two');
    expect(document.execCommand).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(cancel);
    expect(moved).not.toHaveBeenCalled();

    dictation.finish();
    await settle();
    expect(field.area.value).toBe(`one two ${SPOKEN}`);
    expect(document.activeElement).toBe(field.area);
  });

  it('never moves the focus from a control held down, which would lose the press', async () => {
    await start();
    const held = controlBeside(':focus-visible', ':active');
    held.focus();
    await says(heard('one', ''));
    expect(field.area.value).toBe('');
    expect(document.activeElement).toBe(held);

    vi.mocked(held.matches).mockImplementation(
      (selector) => selector === ':focus-visible',
    );
    await says(heard('two', ''));
    expect(field.area.value).toBe('one two');
  });

  it('a control pressed with the mouse gives the focus back with the next words', async () => {
    await start();
    controlBeside().focus();
    await says(heard('one', ''));
    expect(document.activeElement).toBe(field.area);
    expect(field.area.value).toBe('one');
  });

  it('writes nothing while an input method is in the middle of a word', async () => {
    await start();
    dictation.composing = true;
    await says(heard('one', ''));
    expect(field.area.value).toBe('');
    dictation.composing = false;
    await says(heard('two', ''));
    expect(field.area.value).toBe('one two');
  });
});

describe('the words a recording is heard with', () => {
  const named = (names: ReadNamesAround): DictationField => {
    const field = fieldFor('a');
    return { ...field, place: { ...field.place, names } };
  };
  const around: ReadNamesAround = () => ({
    project: 'Geniro',
    files: ['src/transcriber.ts'],
  });
  const given = async (field: DictationField): Promise<string[][]> => {
    dictation.register(field);
    await dictation.start(field.place);
    await settle();
    microphone.events!.onLevel(0.5, 2);
    await settle();
    dictation.finish();
    await settle();
    return [deps.hear, deps.transcribe].map((hearing) =>
      hearing.mock.calls[0]![1].words.slice(),
    );
  };

  it('are the user’s own and the names around the field, while it goes on and at the end', async () => {
    deps.settings.mockReturnValue({ ...DEFAULT_VOICE_INPUT, words: ['pnpm'] });
    const words = ['pnpm', 'Geniro', 'transcriber.ts'];
    expect(await given(named(around))).toEqual([words, words]);
  });

  it('are the user’s own alone once the names are switched off', async () => {
    deps.settings.mockReturnValue({
      ...DEFAULT_VOICE_INPUT,
      words: ['pnpm'],
      projectWords: false,
    });
    expect(await given(named(around))).toEqual([['pnpm'], ['pnpm']]);
  });

  it('are there when the names cannot be read', async () => {
    deps.settings.mockReturnValue({ ...DEFAULT_VOICE_INPUT, words: ['pnpm'] });
    const field = named(() => Promise.reject(new Error('no git')));
    expect(await given(field)).toEqual([['pnpm'], ['pnpm']]);
  });
});

describe('sending after a pause', () => {
  const RATE = DICTATION_SAMPLE_RATE;
  let now = 0;
  let field: ReturnType<typeof fieldFor>;
  let send: Mock<() => void>;
  /** What the field held as it was sent. */
  let sent: string[];

  beforeEach(() => {
    now = 0;
    sent = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    microphone.start.mockImplementation(async (_microphoneId, events) => {
      microphone.events = events;
      return {
        heardSince: (sample) => new Int16Array(seconds * RATE - sample),
        finish: async () => new Int16Array(seconds * RATE),
        discard: () => undefined,
      };
    });
    deps.settings.mockReturnValue({
      ...DEFAULT_VOICE_INPUT,
      sendAfterPause: true,
    });
    deps.transcribe.mockResolvedValue(said(''));
    send = vi.fn(() => {
      sent.push(field.area.value);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  let seconds = 0;
  const record = async (sends = true, typedIn?: HTMLElement): Promise<void> => {
    seconds = 0;
    field = fieldFor('a');
    dictation.register(sends ? { ...field, send } : field);
    (typedIn ?? field.area).focus();
    dictation.press(field.place, 0);
    await settle();
    dictation.release(HOLD_MS - 1);
  };
  /** The recording is this long by now, and heard. */
  const at = async (length: number, answer: Heard): Promise<void> => {
    seconds = length;
    now += 20_000;
    deps.hear.mockResolvedValueOnce(answer);
    microphone.events!.onLevel(0.5, length);
    await settle();
  };
  /** Two seconds of speech, settled; the silence after it is heard from the first second on. */
  const speaks = (): Promise<void> =>
    at(3, heard('сделай commit', '', 1 * RATE, 2 * RATE));
  /** The next hearing begins a second in, so its sound is a second shorter than the recording. */
  const silentUntil = (length: number): Promise<void> =>
    at(length, heard('', ''));

  it('sends the recognised message once, three seconds after the last word and no sooner', async () => {
    await record();
    expect(dictation.state.get().active?.sends).toBe(true);
    await speaks();
    await silentUntil(4.9);
    expect(phase()).toBe('recording');
    expect(sent).toEqual([]);
    await silentUntil(5);
    expect(sent).toEqual(['сделай commit']);
    expect(phase()).toBeNull();
    expect(dictation.state.get().notices).toEqual({});
  });

  const pauses = async (): Promise<void> => {
    await silentUntil(6);
    await silentUntil(20);
  };

  it.each<[why: string, story: () => Promise<void>]>([
    [
      'the setting is off',
      async () => {
        deps.settings.mockReturnValue(DEFAULT_VOICE_INPUT);
        await record();
        await speaks();
        await pauses();
      },
    ],
    [
      'the field is not a message',
      async () => {
        await record(false);
        await speaks();
        await pauses();
      },
    ],
    [
      'nobody has spoken',
      async () => {
        await record();
        await pauses();
      },
    ],
    [
      'the detector heard a sound that gave no words',
      async () => {
        await record();
        await at(3, heard('', '', RATE, 2 * RATE));
        await pauses();
      },
    ],
    [
      'the key is held',
      async () => {
        await record();
        dictation.cancel();
        dictation.press(field.place, 0);
        await settle();
        await speaks();
        await pauses();
      },
    ],
    [
      'some speech got no words',
      async () => {
        await record();
        await at(3, {
          ...heard('сделай commit', '', RATE, 2 * RATE),
          missed: true,
        });
        await pauses();
      },
    ],
    [
      'the user typed while speaking',
      async () => {
        await record();
        await speaks();
        field.area.setRangeText('!', 13, 13, 'end');
        await pauses();
      },
    ],
    [
      'the user went on to another field',
      async () => {
        await record();
        const other = fieldFor('b');
        dictation.register({ ...other, send });
        other.area.focus();
        await speaks();
        await pauses();
      },
    ],
    [
      'the user was typing in another field when it began, and left it since',
      async () => {
        const comment = document.createElement('textarea');
        document.body.append(comment);
        await record(true, comment);
        comment.remove();
        field.area.focus();
        await speaks();
        await pauses();
      },
    ],
    [
      'hearing while it goes on has failed',
      async () => {
        await record();
        await speaks();
        now += 20_000;
        deps.hear.mockRejectedValueOnce(new Error('busy'));
        microphone.events!.onLevel(0.5, 4);
        await settle();
        await pauses();
      },
    ],
  ])('goes on recording and sends nothing when %s', async (_why, story) => {
    await story();
    expect(phase()).toBe('recording');
    expect(dictation.state.get().active?.sends ?? false).toBe(
      _why === 'nobody has spoken' || _why.startsWith('the detector'),
    );
    dictation.finish();
    await settle();
    expect(send).not.toHaveBeenCalled();
  });

  it.each<[why: string, end: () => void]>([
    ['the check mark or Enter was pressed', () => dictation.finish()],
    ['the microphone went away', () => microphone.events!.onLost()],
    ['the time limit was reached', () => microphone.events!.onFull()],
  ])('writes the words and sends nothing when %s', async (_why, end) => {
    await record();
    await speaks();
    end();
    await settle();
    expect(field.area.value).toBe('сделай commit');
    expect(send).not.toHaveBeenCalled();
  });

  /** The pause has ended the recording and its last text is on the way. */
  const ending = async (): Promise<
    ReturnType<typeof deferred<ReturnType<typeof said>>>
  > => {
    const last = deferred<ReturnType<typeof said>>();
    deps.transcribe.mockReturnValue(last.promise);
    await record();
    await speaks();
    await silentUntil(6);
    expect(phase()).toBe('transcribing');
    return last;
  };

  it.each<[why: string, meanwhile: () => void, written: string]>([
    ['cancelled', () => dictation.cancel(), ''],
    ['finished by a press', () => dictation.finish(), 'сделай commit'],
    [
      'typed into',
      () => field.area.setRangeText('Now ', 0, 0, 'end'),
      'Now сделай commit',
    ],
    [
      'left for another field',
      () => {
        const other = fieldFor('b');
        dictation.register({ ...other, send });
        other.area.focus();
      },
      'сделай commit',
    ],
  ])(
    'sends nothing when it is %s while the last text is on its way',
    async (_why, meanwhile, written) => {
      const last = await ending();
      meanwhile();
      last.resolve(said(''));
      await settle();
      expect(field.area.value).toBe(written);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('writes words that came after the pause and sends nothing', async () => {
    const last = await ending();
    last.resolve(said('и push'));
    await settle();
    expect(field.area.value).toBe('сделай commit и push');
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing when the last text fails, nor by its Retry', async () => {
    const last = await ending();
    last.reject(new Error('daemon gone'));
    await settle();
    expect(dictation.state.get().notices).toEqual({ a: 'failed' });
    deps.transcribe.mockResolvedValue(said(''));
    dictation.retry('a');
    await settle();
    expect(field.area.value).toBe('сделай commit');
    expect(send).not.toHaveBeenCalled();
  });

  it('writes into the draft of a field that left the screen, and sends nothing', async () => {
    seconds = 0;
    field = fieldFor('a');
    const leave = dictation.register({ ...field, send });
    field.area.focus();
    dictation.press(field.place, 0);
    await settle();
    dictation.release(1);
    const last = deferred<ReturnType<typeof said>>();
    deps.transcribe.mockReturnValue(last.promise);
    await speaks();
    await silentUntil(6);
    field.draft.text = field.area.value;
    leave();
    last.resolve(said(''));
    await settle();
    expect(field.draft.text).toBe('сделай commit');
    expect(send).not.toHaveBeenCalled();
  });
});
