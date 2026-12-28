// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_SETTINGS,
  DEFAULT_VOICE_INPUT,
  type Settings,
  type SpeechModelState,
  type VoiceInputSettings,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { readVoiceInput } from '../dictation/voice-input';
import { formatBytes } from '../format-bytes';
import {
  microphoneOptions,
  microphonesOf,
  parseWords,
  VoiceSettings,
  wordsProblem,
} from './voice';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mount = mountIntoDocument();

const settingsWith = (patch: Partial<VoiceInputSettings>): Settings => ({
  ...DEFAULT_SETTINGS,
  voiceInput: { ...DEFAULT_VOICE_INPUT, ...patch },
});

beforeEach(() => {
  window.geniro = createPreloadStub();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      enumerateDevices: () => Promise.resolve([]),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
  });
});

describe('the microphone list', () => {
  const devices = [
    { kind: 'audioinput', deviceId: 'default', label: 'Default - Studio' },
    { kind: 'audioinput', deviceId: 's', label: 'Studio' },
    { kind: 'audiooutput', deviceId: 'o', label: 'Speakers' },
  ] as const;

  it('holds the real microphones, without the system’s aliases', () => {
    expect(microphonesOf(devices)).toEqual([{ id: 's', name: 'Studio' }]);
  });

  it('keeps a chosen microphone that is unplugged, and says so', () => {
    const chosen = {
      ...DEFAULT_VOICE_INPUT,
      microphoneId: 'h',
      microphoneName: 'Headset',
    };
    const labels = microphoneOptions(microphonesOf(devices), chosen).flatMap(
      ({ items }) => items.map(({ label }) => label),
    );
    expect(labels).toEqual([
      'System default',
      'Studio',
      'Headset (not connected)',
    ]);
  });
});

describe('the words to recognise', () => {
  it('are split at commas and lines, trimmed, each once', () => {
    expect(parseWords(' Geniro, pnpm\nGeniro,, full check ')).toEqual([
      'Geniro',
      'pnpm',
      'full check',
    ]);
  });

  it('are refused past what the daemon takes', () => {
    const list = (count: number): string =>
      Array.from({ length: count }, (_, index) => `w${index}`).join(',');
    expect(wordsProblem(list(40))).toBeNull();
    expect(wordsProblem(list(41))).toContain('41');
    expect(wordsProblem('x'.repeat(50))).toBeNull();
    expect(wordsProblem('x'.repeat(51))).not.toBeNull();
  });
});

describe('the page', () => {
  it('turns voice input off through main, which owns the switch', async () => {
    const setVoiceInputEnabled = vi.fn((enabled: boolean) =>
      Promise.resolve(settingsWith({ mode: enabled ? 'on' : 'off' })),
    );
    window.geniro = createPreloadStub({
      getSettings: () => Promise.resolve(settingsWith({ mode: 'on' })),
      setVoiceInputEnabled,
    });
    await readVoiceInput();
    const container = mount(<VoiceSettings />);
    const input = container.querySelector<HTMLButtonElement>(
      '#settings-voice-input',
    )!;
    expect(input.getAttribute('aria-checked')).toBe('true');
    await act(async () => input.click());
    expect(setVoiceInputEnabled).toHaveBeenCalledWith(false);
    expect(input.getAttribute('aria-checked')).toBe('false');
  });

  it('says how the voice typing shortcut works, and notes macOS Dictation under the card', async () => {
    window.geniro = createPreloadStub({
      getSettings: () => Promise.resolve(settingsWith({ mode: 'on' })),
    });
    await readVoiceInput();
    const container = mount(<VoiceSettings />);

    expect(
      container.querySelector('[data-setting-id="voice.shortcut"]')!
        .textContent,
    ).toContain(
      'Voice typing shortcutPress ⌘D to start and press again to stop. Or hold ⌘D while you speak.',
    );
    const note = container.querySelector('[data-slot="macos-dictation-note"]')!;
    expect(note.textContent).toBe(
      'macOS Dictation works too. Don’t press Esc to stop it — Esc stops the agent.',
    );
    expect(note.closest('[data-slot="settings-panel"]')).toBeNull();
  });

  it('keeps the two switches of dictation: names from the project on, sending after a pause off', async () => {
    const updateSettings = vi.fn((patch: Partial<Settings>) =>
      Promise.resolve({ ...settingsWith({ mode: 'on' }), ...patch }),
    );
    window.geniro = createPreloadStub({
      getSettings: () => Promise.resolve(settingsWith({ mode: 'on' })),
      updateSettings,
    });
    await readVoiceInput();
    const container = mount(<VoiceSettings />);
    const input = (name: string): HTMLButtonElement =>
      container.querySelector<HTMLButtonElement>(`#settings-voice-${name}`)!;
    expect(input('projectWords').getAttribute('aria-checked')).toBe('true');
    expect(input('sendAfterPause').getAttribute('aria-checked')).toBe('false');
    expect(container.textContent).toContain(
      'Sends without letting you check the recognised text.',
    );
    await act(async () => input('sendAfterPause').click());
    expect(updateSettings).toHaveBeenLastCalledWith({
      voiceInput: expect.objectContaining({
        projectWords: true,
        sendAfterPause: true,
      }),
    });
  });

  it('offers the new model in a row of its own, and shows its download there', async () => {
    const ready: SpeechModelState = {
      phase: 'ready',
      receivedBytes: 0,
      totalBytes: 700_000_000,
      reason: null,
      modelBytes: 600_000_000,
      leftoverBytes: 0,
      update: { phase: 'available', receivedBytes: 0, reason: null },
    };
    const updateSpeechModel = vi.fn(() =>
      Promise.resolve<SpeechModelState>({
        ...ready,
        update: {
          phase: 'downloading',
          receivedBytes: 70_000_000,
          reason: null,
        },
      }),
    );
    window.geniro = createPreloadStub({
      getSettings: () => Promise.resolve(settingsWith({ mode: 'on' })),
      getSpeechModelState: () => Promise.resolve(ready),
      updateSpeechModel,
    });
    await readVoiceInput();
    const container = mount(<VoiceSettings />);
    const press = (name: string): HTMLButtonElement | undefined =>
      [...container.querySelectorAll('button')].find(
        ({ textContent }) => textContent === name,
      );
    expect(container.textContent).toContain('A new speech model is available');
    expect(container.textContent).toContain('668 MB. Dictation works');
    expect(container.textContent).toContain('On this Mac, 572 MB');

    await act(async () => press('Update')!.click());
    expect(updateSpeechModel).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('67 MB of 668 MB');
    expect(container.textContent).toContain('On this Mac, 572 MB');
    expect(press('Cancel')).toBeDefined();
  });

  it('names the model with the figure Settings → Storage shows for its folder', async () => {
    window.geniro = createPreloadStub({
      getSettings: () => Promise.resolve(settingsWith({ mode: 'on' })),
      getSpeechModelState: () =>
        Promise.resolve<SpeechModelState>({
          phase: 'ready',
          receivedBytes: 0,
          totalBytes: 620_869_152,
          reason: null,
          modelBytes: 620_869_152,
          leftoverBytes: 0,
          update: null,
        }),
    });
    await readVoiceInput();
    const container = mount(<VoiceSettings />);
    expect(formatBytes(620_869_152)).toBe('592 MB');
    expect(container.textContent).toContain('On this Mac, 592 MB');
  });

  it('names the installed model’s size alone after a damaged update, and frees both with Delete', async () => {
    window.geniro = createPreloadStub({
      getSettings: () => Promise.resolve(settingsWith({ mode: 'on' })),
      getSpeechModelState: () =>
        Promise.resolve<SpeechModelState>({
          phase: 'ready',
          receivedBytes: 0,
          totalBytes: 621_000_000,
          reason: null,
          modelBytes: 621_000_000,
          leftoverBytes: 620_000_000,
          update: { phase: 'failed', receivedBytes: 0, reason: 'checksum' },
        }),
    });
    await readVoiceInput();
    const container = mount(<VoiceSettings />);
    expect(container.textContent).toContain('On this Mac, 592 MB');
    expect(container.textContent).not.toContain('1.2 GB');
    const remove = [...container.querySelectorAll('button')].find(
      ({ textContent }) => textContent === 'Delete',
    )!;
    await act(async () => remove.click());
    expect(document.body.textContent).toContain('frees 1.2 GB');
  });

  it('says why a download did not start, over the page', async () => {
    window.geniro = createPreloadStub({
      getSettings: () => Promise.resolve(settingsWith({ mode: 'on' })),
      getSpeechModelState: () =>
        Promise.resolve<SpeechModelState>({
          phase: 'absent',
          receivedBytes: 0,
          totalBytes: 620_869_152,
          reason: null,
          modelBytes: 0,
          leftoverBytes: 0,
          update: null,
        }),
      downloadSpeechModel: () => Promise.reject(new Error('disk is read-only')),
    });
    await readVoiceInput();
    const container = mount(<VoiceSettings />);
    const download = [...container.querySelectorAll('button')].find(
      ({ textContent }) => textContent === 'Download',
    )!;

    await act(async () => download.click());

    expect(container.textContent).toContain('disk is read-only');
    expect(container.textContent).toContain('Not on this Mac.');
  });
});
