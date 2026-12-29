// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_SETTINGS,
  DEFAULT_VOICE_INPUT,
  type SpeechModelState,
  type VoiceInputSettings,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { runtime } from '../__tests__/remote-runtime';
import { isComposerSendKey, isComposerStopKey } from '../chats/composer-keys';
import { MessageComposer } from '../chats/message-composer';
import { QueueButton, SendButton } from '../chats/send-button';
import { SecretField } from '../components/secret-field';
import {
  type DictationProgress,
  HEAR_TOO_SLOW_MS,
  HOLD_MS,
  LANDED_MS,
} from './dictation';
import { DictationHost } from './dictation-host';
import type * as recorderModule from './recorder';
import type { RecorderEvents } from './recorder';
import { readVoiceInput } from './voice-input';
import { dictation } from './window-dictation';

const fakes = vi.hoisted(() => ({
  events: null as RecorderEvents | null,
  start: vi.fn(),
  transcribe: vi.fn(),
  hear: vi.fn(),
}));

vi.mock('../remote/remote-session', async (importOriginal) =>
  (await import('../__tests__/remote-runtime')).remoteSessionAsRuntime(
    importOriginal,
  ),
);
vi.mock('./recorder', async (importOriginal) => ({
  ...(await importOriginal<typeof recorderModule>()),
  startRecorder: fakes.start,
}));
vi.mock('./transcribe', () => ({
  prepareSpeech: () => Promise.resolve(),
  transcribeRecording: fakes.transcribe,
  hearRecording: fakes.hear,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mount = mountIntoDocument();
const send = vi.fn();
const stopAgent = vi.fn();
const close = vi.fn();
let container: HTMLElement;

function Field({
  id,
  thread = false,
  working = false,
}: {
  id: string;
  thread?: boolean;
  working?: boolean;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const [dictated] = useState(() => ({
    key: id,
    rewrite: (change: (now: string) => string) => {
      setText(change);
      return true;
    },
    thread,
  }));
  return (
    <MessageComposer
      attachments={[]}
      onRemoveAttachment={() => {}}
      onAttachFiles={() => {}}
      onPasteImages={() => false}
      dictation={dictated}
      textareaProps={{
        'aria-label': id,
        value: text,
        onChange: (event) => setText(event.target.value),
        onKeyDown: (event) => {
          if (isComposerSendKey(event)) {
            send();
          } else if (isComposerStopKey(event)) {
            stopAgent();
          }
        },
      }}
      actions={
        <>
          <button type="button" onClick={close}>
            Close
          </button>
          {working ? (
            <QueueButton
              value="queue"
              menuLabel="More ways to send"
              groups={[{ items: [{ value: 'now', label: 'Send now' }] }]}
              onClick={send}
              onSelect={send}>
              Queue
            </QueueButton>
          ) : (
            <SendButton
              label="Send"
              title="Send"
              disabled={text === ''}
              busy={false}
              onClick={send}
            />
          )}
        </>
      }
      stop={
        <button type="button" onClick={stopAgent}>
          Stop
        </button>
      }>
      {null}
    </MessageComposer>
  );
}

const field = (id: string): HTMLTextAreaElement =>
  container.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${id}"]`)!;
const button = (name: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll('button')].find(
    (one) =>
      one.getAttribute('aria-label') === name || one.textContent === name,
  );
const flush = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
const press = async (
  target: EventTarget,
  init: KeyboardEventInit,
  type = 'keydown',
): Promise<void> => {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }),
    );
  });
  await flush();
};
const COMMAND_D = { key: 'd', code: 'KeyD', metaKey: true };
/** Never 0, which React reads as an event without a time. */
let eventTime = 1;
const holdOn = (): void => {
  eventTime += HOLD_MS;
};

/** A mouse press as the browser makes it: what is under the pointer by then takes the focus, unless the press was kept from it. */
const clickWithMouse = async (pressed: HTMLElement): Promise<void> => {
  const under: Element[] = [];
  for (let at: Element | null = pressed; at !== null; at = at.parentElement) {
    under.push(at);
  }
  const there = (): Element => under.find((one) => one.isConnected)!;
  const mouse = (type: string): boolean => {
    let goesOn = true;
    act(() => {
      goesOn = there().dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 }),
      );
    });
    return goesOn;
  };
  if (mouse('pointerdown') && mouse('mousedown')) {
    const takes = there().closest<HTMLElement>('button, textarea, [tabindex]');
    act(() => {
      if (takes === null) {
        (document.activeElement as HTMLElement).blur();
      } else {
        takes.focus();
      }
    });
  }
  mouse('pointerup');
  mouse('click');
  await flush();
};

function onThisMac(
  mode: 'offer' | 'on' | 'off',
  phase: SpeechModelState['phase'] = 'ready',
  over: Partial<VoiceInputSettings> = {},
): ReturnType<typeof vi.fn> {
  const model: SpeechModelState = {
    phase,
    receivedBytes: 0,
    totalBytes: 620_869_152,
    reason: null,
    modelBytes: 0,
    leftoverBytes: 0,
    update: null,
  };
  const download = vi.fn(() => Promise.resolve(model));
  window.geniro = createPreloadStub({
    getSettings: () =>
      Promise.resolve({
        ...DEFAULT_SETTINGS,
        voiceInput: { ...DEFAULT_VOICE_INPUT, ...over, mode },
      }),
    getSpeechModelState: () => Promise.resolve(model),
    downloadSpeechModel: download,
  });
  return download;
}

async function show(...fields: React.JSX.Element[]): Promise<void> {
  await readVoiceInput();
  container = mount(
    <>
      <DictationHost onOpenVoiceSettings={() => {}} />
      {fields}
    </>,
  );
  await flush();
}

beforeEach(() => {
  vi.spyOn(Event.prototype, 'timeStamp', 'get').mockImplementation(
    () => eventTime,
  );
  runtime.remote = false;
  dictation.cancel();
  dictation.offer(null);
  send.mockReset();
  stopAgent.mockReset();
  close.mockReset();
  fakes.start.mockReset();
  fakes.start.mockImplementation(
    async (_microphoneId: string | null, events: RecorderEvents) => {
      fakes.events = events;
      return {
        heardSince: () => new Int16Array([1]),
        finish: async () => new Int16Array([1]),
        discard: () => undefined,
      };
    },
  );
  fakes.transcribe.mockReset();
  fakes.transcribe.mockResolvedValue({ text: 'сделай commit', missed: false });
  fakes.hear.mockReset();
  fakes.hear.mockRejectedValue(new Error('not in this test'));
  document.execCommand = vi.fn(() => false);
  onThisMac('on');
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('dictating into a message field', () => {
  it('Enter puts the words into the field and sends nothing', async () => {
    await show(<Field key="a" id="a" />);
    field('a').focus();
    await press(field('a'), COMMAND_D);
    await press(field('a'), { key: 'd', code: 'KeyD' }, 'keyup');
    expect(button('Send')).toBeUndefined();
    expect(button('Stop')).toBeDefined();

    await press(field('a'), { key: 'Enter', code: 'Enter' });
    expect(field('a').value).toBe('сделай commit');
    expect(send).not.toHaveBeenCalled();
    expect(button('Send')).toBeDefined();
  });

  it('Escape cancels the recording and leaves the agent and the draft alone', async () => {
    await show(<Field key="a" id="a" />);
    field('a').focus();
    await press(field('a'), COMMAND_D);
    await press(field('a'), { key: 'Escape', code: 'Escape' });
    expect(fakes.transcribe).not.toHaveBeenCalled();
    expect(stopAgent).not.toHaveBeenCalled();
    expect(field('a').value).toBe('');

    await press(field('a'), { key: 'Escape', code: 'Escape' });
    expect(stopAgent).toHaveBeenCalledTimes(1);
  });

  it('⌘D records into the focused field, else into the open thread’s', async () => {
    await show(
      <Field key="card" id="card" />,
      <Field key="thread" id="thread" thread />,
    );
    field('card').focus();
    await press(field('card'), COMMAND_D);
    expect(dictation.state.get().active?.key).toBe('card');
    await press(field('card'), { key: 'Escape', code: 'Escape' });

    field('card').blur();
    await press(document.body, COMMAND_D);
    expect(dictation.state.get().active?.key).toBe('thread');
    expect(fakes.start).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['masked', <input key="secret" type="password" aria-label="secret" />],
    ['shown', <SecretField key="secret" aria-label="secret" />],
  ])(
    '⌘D in a field for a secret, %s, records nowhere and only ends what is recorded',
    async (state, secretField) => {
      await show(secretField, <Field key="thread" id="thread" thread />);
      const secret = container.querySelector<HTMLInputElement>(
        '[aria-label="secret"]',
      )!;
      if (state === 'shown') {
        act(() => button('Show secret')!.click());
        expect(secret.type).toBe('text');
      }
      secret.focus();
      await press(secret, COMMAND_D);
      expect(fakes.start).not.toHaveBeenCalled();
      expect(dictation.state.get().active).toBeNull();

      await press(field('thread'), COMMAND_D);
      expect(dictation.state.get().active?.phase).toBe('recording');
      await press(secret, COMMAND_D);
      expect(dictation.state.get().active).toBeNull();
      expect(fakes.start).toHaveBeenCalledTimes(1);
    },
  );

  it('a click on the microphone starts one recording and goes on after it', async () => {
    await show(<Field key="a" id="a" />);
    const microphone = button('Dictate (⌘D)')!;
    act(() => {
      microphone.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0 }),
      );
    });
    await flush();
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      if (microphone.isConnected) {
        microphone.dispatchEvent(
          new MouseEvent('click', { bubbles: true, detail: 1 }),
        );
      }
    });
    await flush();
    expect(dictation.state.get().active?.phase).toBe('recording');
    expect(fakes.start).toHaveBeenCalledTimes(1);
  });

  describe('in a region that takes the focus of a press inside it', () => {
    const region = (): HTMLElement =>
      container.querySelector<HTMLElement>('[role="region"]')!;
    const showInRegion = (): Promise<void> =>
      show(
        <div key="cards" role="region" aria-label="Cards" tabIndex={-1}>
          <Field id="a" />
        </div>,
      );

    it('a click on the microphone keeps the focus in the field until the words are there', async () => {
      await showInRegion();
      field('a').focus();
      await clickWithMouse(button('Dictate (⌘D)')!);
      expect(dictation.state.get().active?.phase).toBe('recording');
      expect(document.activeElement).toBe(field('a'));

      await press(document.activeElement!, { key: 'Enter', code: 'Enter' });
      expect(field('a').value).toBe('сделай commit');
      expect(document.activeElement).toBe(field('a'));
      expect(send).not.toHaveBeenCalled();
    });

    it('a click on the microphone brings the focus into the field from the region', async () => {
      await showInRegion();
      region().focus();
      await clickWithMouse(button('Dictate (⌘D)')!);
      expect(document.activeElement).toBe(field('a'));
    });

    it('a click on the check mark or on Cancel leaves the focus in the field', async () => {
      await showInRegion();
      for (const name of [
        'Finish dictation (Enter)',
        'Cancel dictation (Esc)',
      ]) {
        field('a').focus();
        await press(field('a'), COMMAND_D);
        await press(field('a'), { key: 'd', code: 'KeyD' }, 'keyup');
        await clickWithMouse(button(name)!);
        expect(dictation.state.get().active).toBeNull();
        expect(document.activeElement).toBe(field('a'));
      }
    });
  });

  it('the microphone pressed with the keyboard goes on recording through a later click elsewhere', async () => {
    await show(<Field key="a" id="a" />);
    act(() => button('Dictate (⌘D)')!.click());
    await flush();
    holdOn();
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    });
    expect(dictation.state.get().active?.phase).toBe('recording');
  });

  it('a held ⌘D ends when ⌘ is let go, since macOS holds back the letter’s keyup', async () => {
    await show(<Field key="a" id="a" />);
    field('a').focus();
    await press(field('a'), COMMAND_D);
    holdOn();
    await press(field('a'), { key: 'Meta', code: 'MetaLeft' }, 'keyup');
    expect(field('a').value).toBe('сделай commit');
  });

  it('Enter and Escape held on neither send the words nor stop the agent', async () => {
    await show(<Field key="a" id="a" />);
    field('a').focus();
    for (const key of ['Enter', 'Escape']) {
      await press(field('a'), COMMAND_D);
      await press(field('a'), { key, code: key });
      expect(dictation.state.get().active).toBeNull();
      await press(field('a'), { key, code: key, repeat: true });
      await press(field('a'), { key, code: key }, 'keyup');
    }
    expect(send).not.toHaveBeenCalled();
    expect(stopAgent).not.toHaveBeenCalled();
  });

  describe('one more press to finish', () => {
    const click = (name: string, detail = 1): void =>
      act(() => {
        button(name)!.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, detail }),
        );
      });
    const ENTER = { key: 'Enter', code: 'Enter' };
    const pass = (ms: number): void =>
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    const isUnavailable = (name: string): boolean =>
      button(name)!.getAttribute('aria-disabled') === 'true';
    beforeEach(() => {
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
        shouldAdvanceTime: true,
      });
    });
    const slowAnswer = (): ((text: string) => Promise<void>) => {
      let answer: (value: { text: string; missed: boolean }) => void = () =>
        undefined;
      fakes.transcribe.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      return async (text) => {
        answer({ text, missed: false });
        await flush();
      };
    };

    it('never sends while the last text is on its way, however long that takes', async () => {
      const land = slowAnswer();
      await show(<Field key="a" id="a" />);
      field('a').focus();
      await press(field('a'), COMMAND_D);
      await press(field('a'), ENTER);
      for (const wait of [100, 750, 1_050, 2_400, 20_000]) {
        pass(wait);
        await press(field('a'), ENTER);
        click('Finish dictation (Enter)');
      }
      expect(dictation.state.get().active?.phase).toBe('transcribing');
      await land('сделай commit');
      expect(field('a').value).toBe('сделай commit');
      expect(send).not.toHaveBeenCalled();
    });

    it.each([
      ['Enter', () => press(field('a'), ENTER)],
      ['Send', async () => click('Send')],
      ['a second click', async () => click('Send', 2)],
    ])(
      '%s sends from a second after the text has landed, and not before',
      async (_name, again) => {
        const land = slowAnswer();
        await show(<Field key="a" id="a" />);
        field('a').focus();
        await press(field('a'), COMMAND_D);
        click('Finish dictation (Enter)');
        pass(5_000);
        await land('сделай commit');

        await again();
        pass(LANDED_MS - 200);
        await again();
        expect(send).not.toHaveBeenCalled();
        pass(200);
        await again();
        expect(send).toHaveBeenCalledTimes(1);
      },
    );

    it('takes a key held on through that second for the press it began as', async () => {
      await show(<Field key="a" id="a" />);
      field('a').focus();
      await press(field('a'), COMMAND_D);
      await press(field('a'), ENTER);
      await press(field('a'), ENTER);
      pass(LANDED_MS);
      await press(field('a'), { ...ENTER, repeat: true });
      await press(field('a'), { ...ENTER, repeat: true });
      expect(send).not.toHaveBeenCalled();
      await press(field('a'), ENTER, 'keyup');
      await press(field('a'), ENTER);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['Send', false, ['Send']],
      ['Queue and its menu', true, ['Queue', 'More ways to send']],
    ])(
      '%s says it is unavailable for as long as it is, and keeps the focus',
      async (_name, working, names) => {
        await show(<Field key="a" id="a" working={working} />);
        field('a').focus();
        await press(field('a'), COMMAND_D);
        await press(field('a'), ENTER);
        expect(names.map(isUnavailable)).toEqual(names.map(() => true));
        expect(document.activeElement).toBe(field('a'));
        button(names[0]!)!.focus();
        expect(document.activeElement).toBe(button(names[0]!));
        for (const name of names) {
          click(name);
        }
        await press(button(names[0]!)!, ENTER);
        expect(send).not.toHaveBeenCalled();
        expect(document.querySelector('[role="option"]')).toBeNull();

        pass(LANDED_MS);
        expect(names.map(isUnavailable)).toEqual(names.map(() => false));
        expect(document.activeElement).toBe(button(names[0]!));
        click(names[0]!);
        expect(send).toHaveBeenCalledTimes(1);
      },
    );

    it('never holds Stop, nor a button that sends nothing', async () => {
      await show(<Field key="a" id="a" working />);
      field('a').focus();
      await press(field('a'), COMMAND_D);
      click('Stop');
      expect(stopAgent).toHaveBeenCalledTimes(1);
      expect(dictation.state.get().active?.phase).toBe('recording');
      await press(field('a'), ENTER);
      expect(isUnavailable('Queue')).toBe(true);
      expect(isUnavailable('Stop')).toBe(false);
      click('Stop');
      expect(stopAgent).toHaveBeenCalledTimes(2);
      click('Close');
      expect(close).toHaveBeenCalledTimes(1);
    });

    it('covers a held ⌘D let go, and leaves Stop and the other fields alone', async () => {
      await show(<Field key="a" id="a" />, <Field key="b" id="b" />);
      field('a').focus();
      await press(field('a'), COMMAND_D);
      dictation.finish();
      await flush();
      await press(field('a'), ENTER);
      expect(send).not.toHaveBeenCalled();
      await press(field('a'), { key: 'Escape', code: 'Escape' });
      expect(stopAgent).toHaveBeenCalledTimes(1);
      await press(field('b'), ENTER);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('is an ordinary Enter right after Escape', async () => {
      await show(<Field key="a" id="a" />);
      field('a').focus();
      await press(field('a'), COMMAND_D);
      await press(field('a'), { key: 'Escape', code: 'Escape' });
      await press(field('a'), ENTER);
      expect(send).toHaveBeenCalledTimes(1);
    });
  });

  it('says how far a long recording is, and Escape still ends the wait', async () => {
    let tell: (progress: DictationProgress) => void = () => undefined;
    fakes.transcribe.mockImplementation(
      (_pcm, _settings, _cancelled, onProgress: typeof tell) => {
        tell = onProgress;
        return new Promise(() => {});
      },
    );
    const long = {
      heardSince: () => new Int16Array(1),
      finish: async () => new Int16Array(132 * 16_000),
      discard: () => undefined,
    };
    fakes.start.mockResolvedValue(long);
    await show(<Field key="a" id="a" />);
    field('a').focus();
    await press(field('a'), COMMAND_D);
    await press(field('a'), { key: 'Enter', code: 'Enter' });
    const row = (): string =>
      container.querySelector('[data-slot="dictation-row"]')?.textContent ?? '';
    expect(row()).toBe('Transcribing…');
    const at = (step: DictationProgress['step'], seconds: number): void =>
      act(() => tell({ step, seconds, of: 0 }));
    at('reading', 48.2);
    expect(row()).toBe('Transcribing… 0:48 of 2:12');
    at('checking', 11);
    expect(row()).toBe('Checking the words… 0:11 of 2:12');

    await press(field('a'), { key: 'Escape', code: 'Escape' });
    expect(row()).toBe('');
    expect(field('a').value).toBe('');
    at('checking', 60);
    await press(field('a'), COMMAND_D);
    await press(field('a'), { key: 'Enter', code: 'Enter' });
    expect(row()).toBe('Transcribing…');
  });

  it('a denied microphone says where to allow it', async () => {
    window.geniro.askMicrophoneAccess = () => Promise.resolve('denied');
    const openSettings = vi.fn(() => Promise.resolve());
    window.geniro.openMicrophoneSettings = openSettings;
    await show(<Field key="a" id="a" />);
    field('a').focus();
    await press(field('a'), COMMAND_D);
    expect(container.textContent).toContain('can’t use the microphone');
    act(() => button('Open System Settings')!.click());
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(fakes.start).not.toHaveBeenCalled();
  });

  it('a kept recording is written by Retry', async () => {
    fakes.transcribe.mockRejectedValueOnce(new Error('daemon gone'));
    await show(<Field key="a" id="a" />);
    field('a').focus();
    await press(field('a'), COMMAND_D);
    await press(field('a'), { key: 'Enter', code: 'Enter' });
    act(() => button('Retry')!.click());
    await flush();
    expect(field('a').value).toBe('сделай commit');
  });
});

describe('with sending after a pause on', () => {
  const speakThenPause = async (): Promise<void> => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const rate = 16_000;
    let length = 0;
    fakes.start.mockImplementation(
      async (_microphoneId: string | null, events: RecorderEvents) => {
        fakes.events = events;
        return {
          heardSince: (sample: number) => new Int16Array(length - sample),
          finish: async () => new Int16Array(length),
          discard: () => undefined,
        };
      },
    );
    fakes.transcribe.mockResolvedValue({ text: '', missed: false });
    field('a').focus();
    await press(field('a'), COMMAND_D);
    await press(field('a'), { key: 'd', code: 'KeyD' }, 'keyup');
    for (const [seconds, answer] of [
      [
        3,
        {
          settled: 'сделай commit',
          settledSamples: rate,
          spokenSamples: 2 * rate,
        },
      ],
      [6, { settled: '', settledSamples: 0, spokenSamples: null }],
    ] as const) {
      length = seconds * rate;
      now += 20_000;
      fakes.hear.mockResolvedValueOnce({ ...answer, tail: '', missed: false });
      act(() => fakes.events!.onLevel(0.5, seconds));
      await flush();
    }
  };

  it.each([
    ['sends the message', false],
    ['queues it while the agent works', true],
  ])('a pause does what Enter does there, once: %s', async (_what, working) => {
    onThisMac('on', 'ready', { sendAfterPause: true });
    await show(<Field key="a" id="a" working={working} />);
    let text = '';
    send.mockImplementation(() => {
      text = field('a').value;
    });
    await speakThenPause();
    expect(send).toHaveBeenCalledTimes(1);
    expect(text).toBe('сделай commit');
  });

  it('says while recording that a pause sends, and says nothing of it once the user has typed', async () => {
    onThisMac('on', 'ready', { sendAfterPause: true });
    await show(<Field key="a" id="a" />);
    const says = (): boolean =>
      container.querySelector('[data-slot="dictation-sends"]') !== null;
    field('a').focus();
    await press(field('a'), COMMAND_D);
    expect(says()).toBe(false);
    await press(field('a'), { key: 'd', code: 'KeyD' }, 'keyup');
    expect(says()).toBe(true);
    act(() => {
      field('a').setRangeText('typed', 0, 0, 'end');
      field('a').dispatchEvent(new Event('input', { bubbles: true }));
      fakes.events!.onLevel(0.5, 0.5);
    });
    expect(says()).toBe(false);
  });
});

describe('when the words stop coming while you speak', () => {
  const AT_END = 'New words appear when you stop';
  const note = (): string | null =>
    container.querySelector('[data-slot="dictation-at-end"]')?.textContent ??
    null;

  /** A recogniser that answers `ms` late by the clock the dictation reads. */
  const slowRecogniser = (ms: number): ((seconds: number) => Promise<void>) => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    fakes.hear.mockImplementation(async () => {
      now += ms;
      return {
        settled: '',
        tail: 'one',
        settledSamples: 0,
        spokenSamples: null,
        missed: false,
      };
    });
    return async (seconds) => {
      now += 20_000;
      act(() => fakes.events!.onLevel(0.5, seconds));
      await flush();
    };
  };

  const record = async (): Promise<void> => {
    await show(<Field key="a" id="a" />);
    field('a').focus();
    await press(field('a'), COMMAND_D);
    await press(field('a'), { key: 'd', code: 'KeyD' }, 'keyup');
  };

  it('a Mac too slow twice in a row says the words come at the end, and no longer once stopped', async () => {
    const speaks = slowRecogniser(HEAR_TOO_SLOW_MS + 1);
    await record();

    await speaks(2);
    expect(note()).toBeNull();
    await speaks(3);
    expect(note()).toBe(AT_END);
    expect(container.textContent).toContain(AT_END);

    await press(field('a'), { key: 'Enter', code: 'Enter' });
    expect(note()).toBeNull();
    expect(field('a').value).toBe('сделай commit');
  });

  it('a Mac that keeps up says nothing', async () => {
    const speaks = slowRecogniser(HEAR_TOO_SLOW_MS);
    await record();
    await speaks(2);
    await speaks(3);
    await speaks(4);
    expect(note()).toBeNull();
  });

  it('a hearing that fails says it at once', async () => {
    const speaks = slowRecogniser(0);
    fakes.hear.mockRejectedValue(new Error('busy'));
    await record();
    await speaks(2);
    expect(note()).toBe(AT_END);
  });

  it('a screen reader hears it too', async () => {
    const speaks = slowRecogniser(0);
    fakes.hear.mockRejectedValue(new Error('busy'));
    await record();
    await speaks(2);
    expect(
      container.querySelector('[aria-live="polite"]')?.textContent,
    ).toContain(AT_END);
  });
});

describe('before the model is here', () => {
  it('the first press offers it, naming the agents’ commands, and touches no microphone', async () => {
    const download = onThisMac('offer', 'absent');
    await show(<Field key="a" id="a" />);
    act(() => button('Dictate (⌘D)')!.click());
    await flush();
    const offer = document.querySelector('[data-slot="dictation-offer"]')!;
    expect(offer.textContent).toContain('commands your agents run');
    expect(download).not.toHaveBeenCalled();
    act(() => button('Download 592 MB')!.click());
    await flush();
    expect(download).toHaveBeenCalledTimes(1);
    expect(fakes.start).not.toHaveBeenCalled();
  });
});

describe('where there is no dictation', () => {
  it('a paired phone has no microphone button', async () => {
    runtime.remote = true;
    await show(<Field key="a" id="a" />);
    expect(button('Dictate (⌘D)')).toBeUndefined();
    expect(button('Send')).toBeDefined();
  });

  it('voice input switched off leaves neither the button nor the key', async () => {
    onThisMac('off');
    await show(<Field key="a" id="a" />);
    expect(button('Dictate (⌘D)')).toBeUndefined();
    field('a').focus();
    await press(field('a'), COMMAND_D);
    expect(fakes.start).not.toHaveBeenCalled();
    expect(dictation.state.get().offer).toBeNull();
  });
});
