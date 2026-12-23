// @vitest-environment jsdom
import { act, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_SETTINGS,
  DEFAULT_VOICE_INPUT,
  type SpeechModelState,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { runtime } from '../__tests__/remote-runtime';
import { isComposerSendKey, isComposerStopKey } from '../chats/composer-keys';
import { MessageComposer } from '../chats/message-composer';
import { SECOND_PRESS_MS } from './composer-dictation';
import { HOLD_MS } from './dictation';
import { DictationHost } from './dictation-host';
import type * as recorderModule from './recorder';
import type { RecorderEvents } from './recorder';
import { readVoiceInput } from './voice-input';
import { dictation } from './window-dictation';

const fakes = vi.hoisted(() => ({
  events: null as RecorderEvents | null,
  start: vi.fn(),
  transcribe: vi.fn(),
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
  hearRecording: () => Promise.reject(new Error('not in this spec')),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mount = mountIntoDocument();
const send = vi.fn();
const stopAgent = vi.fn();
let container: HTMLElement;

function Field({
  id,
  thread = false,
}: {
  id: string;
  thread?: boolean;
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
        <button type="button" onClick={send}>
          Send
        </button>
      }
      stop={<button type="button">Stop</button>}>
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

function onThisMac(
  mode: 'offer' | 'on' | 'off',
  phase: SpeechModelState['phase'] = 'ready',
): ReturnType<typeof vi.fn> {
  const model: SpeechModelState = {
    phase,
    receivedBytes: 0,
    totalBytes: 620_869_152,
    reason: null,
    modelBytes: 0,
    update: null,
  };
  const download = vi.fn(() => Promise.resolve(model));
  window.geniro = createPreloadStub({
    getSettings: () =>
      Promise.resolve({
        ...DEFAULT_SETTINGS,
        voiceInput: { ...DEFAULT_VOICE_INPUT, mode },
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
  runtime.remote = false;
  dictation.cancel();
  dictation.offer(null);
  send.mockReset();
  stopAgent.mockReset();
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
  fakes.transcribe.mockResolvedValue('сделай commit');
  document.execCommand = vi.fn(() => false);
  onThisMac('on');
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

  it('the microphone pressed with the keyboard goes on recording through a later click elsewhere', async () => {
    await show(<Field key="a" id="a" />);
    act(() => button('Dictate (⌘D)')!.click());
    await flush();
    await new Promise((resolve) => {
      setTimeout(resolve, HOLD_MS + 50);
    });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    });
    expect(dictation.state.get().active?.phase).toBe('recording');
  });

  it('a held ⌘D ends when ⌘ is let go, since macOS holds back the letter’s keyup', async () => {
    await show(<Field key="a" id="a" />);
    field('a').focus();
    await press(field('a'), COMMAND_D);
    await new Promise((resolve) => {
      setTimeout(resolve, HOLD_MS + 50);
    });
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

  it('the second press of a double one never sends; a later one does', async () => {
    await show(<Field key="a" id="a" />);
    field('a').focus();
    const click = (name: string, detail: number): void =>
      act(() => {
        button(name)!.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, detail }),
        );
      });

    await press(field('a'), COMMAND_D);
    click('Finish dictation (Enter)', 1);
    await flush();
    expect(field('a').value).toBe('сделай commit');
    click('Send', 2);
    await press(field('a'), { key: 'Enter', code: 'Enter' });
    expect(send).not.toHaveBeenCalled();

    await new Promise((resolve) => {
      setTimeout(resolve, SECOND_PRESS_MS);
    });
    click('Send', 1);
    await press(field('a'), { key: 'Enter', code: 'Enter' });
    expect(send).toHaveBeenCalledTimes(2);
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

describe('before the model is here', () => {
  it('the first press offers it, naming the agents’ commands, and touches no microphone', async () => {
    const download = onThisMac('offer', 'absent');
    await show(<Field key="a" id="a" />);
    act(() => button('Dictate (⌘D)')!.click());
    await flush();
    const offer = document.querySelector('[data-slot="dictation-offer"]')!;
    expect(offer.textContent).toContain('commands your agents run');
    expect(download).not.toHaveBeenCalled();
    act(() => button('Download 621 MB')!.click());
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
