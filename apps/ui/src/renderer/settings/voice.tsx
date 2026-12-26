import { useEffect, useState } from 'react';

import type {
  SpeechModelUpdate,
  VoiceInputSettings,
} from '../../shared/contracts';
import {
  DICTATION_WORD_MAX_CHARS,
  DICTATION_WORDS_MAX,
  SPEECH_MODEL_FAILURE_SENTENCES,
  type VoiceInputLanguage,
} from '../../shared/dictation';
import { primaryKeys } from '../../shared/shortcuts';
import { AttentionBar } from '../components/attention-bar';
import { ConfirmActionButton } from '../components/confirm-action-button';
import { ErrorText } from '../components/error-text';
import { LoadFailed, LoadingState } from '../components/load-state';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import { SettingsPanel, SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { Kbd } from '../components/ui/kbd';
import { ProgressBar } from '../components/ui/progress-bar';
import { Select, type SelectGroup } from '../components/ui/select';
import { Switch } from '../components/ui/switch';
import { Textarea } from '../components/ui/textarea';
import { useDebouncedPersist } from '../components/use-debounced-persist';
import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError } from '../daemon-api';
import {
  cancelSpeechModelDownload,
  deleteSpeechModel,
  downloadSpeechModel,
  readVoiceInput,
  saveVoiceInput,
  setVoiceInputOn,
  updateSpeechModel,
  useVoiceInput,
} from '../dictation/voice-input';
import { formatBytes } from '../format-bytes';
import { isRemoteRuntime } from '../remote/remote-session';
import { VOICE_SETTINGS } from './catalog/voice';
import { settingRow } from './settings-catalog';
import { useSettingsSave } from './settings-save';
import { forgetStorageReading } from './storage';

const SYSTEM_MICROPHONE = 'system';

const LANGUAGE_OPTIONS: SelectGroup[] = [
  {
    items: [
      { value: 'auto', label: 'Auto' },
      { value: 'ru', label: 'Russian' },
      { value: 'en', label: 'English' },
    ],
  },
];

export interface MicrophoneChoice {
  id: string;
  name: string;
}

/** Chromium lists the system's own choice as two more devices beside the real ones. */
const SYSTEM_ALIASES = new Set(['default', 'communications', '']);

export function microphonesOf(
  devices: readonly Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'label'>[],
): MicrophoneChoice[] {
  return devices
    .filter(
      ({ kind, deviceId }) =>
        kind === 'audioinput' && !SYSTEM_ALIASES.has(deviceId),
    )
    .map(({ deviceId, label }, index) => ({
      id: deviceId,
      name: label === '' ? `Microphone ${index + 1}` : label,
    }));
}

function useMicrophones(): MicrophoneChoice[] | null {
  const [found, setFound] = useState<MicrophoneChoice[] | null>(null);
  useEffect(() => {
    let mounted = true;
    const { mediaDevices } = navigator;
    const read = (): void => {
      mediaDevices.enumerateDevices().then(
        (devices) => {
          if (mounted) {
            setFound(microphonesOf(devices));
          }
        },
        () => undefined,
      );
    };
    read();
    mediaDevices.addEventListener('devicechange', read);
    return () => {
      mounted = false;
      mediaDevices.removeEventListener('devicechange', read);
    };
  }, []);
  return found;
}

export function microphoneOptions(
  found: readonly MicrophoneChoice[] | null,
  { microphoneId, microphoneName }: VoiceInputSettings,
): SelectGroup[] {
  const missing =
    microphoneId !== null &&
    found !== null &&
    !found.some(({ id }) => id === microphoneId);
  return [
    { items: [{ value: SYSTEM_MICROPHONE, label: 'System default' }] },
    {
      items: [
        ...(found ?? []).map(({ id, name }) => ({ value: id, label: name })),
        ...(microphoneId !== null && (missing || found === null)
          ? [
              {
                value: microphoneId,
                label: `${microphoneName ?? 'Microphone'}${
                  missing ? ' (not connected)' : ''
                }`,
              },
            ]
          : []),
      ],
    },
  ].filter(({ items }) => items.length > 0);
}

export function parseWords(typed: string): string[] {
  return [
    ...new Set(
      typed
        .split(/[,\n]/)
        .map((word) => word.trim())
        .filter((word) => word !== ''),
    ),
  ];
}

export function wordsProblem(typed: string): string | null {
  const words = parseWords(typed);
  if (words.length > DICTATION_WORDS_MAX) {
    return `At most ${DICTATION_WORDS_MAX} words: ${words.length} are listed. The list is not saved until some are removed.`;
  }
  const long = words.find((word) => word.length > DICTATION_WORD_MAX_CHARS);
  return long === undefined
    ? null
    : `“${long.slice(0, 20)}…” is longer than ${DICTATION_WORD_MAX_CHARS} characters, so the list is not saved.`;
}

function DownloadProgress({
  receivedBytes,
  totalBytes,
  checking,
}: {
  receivedBytes: number;
  totalBytes: number;
  checking: boolean;
}): React.JSX.Element {
  return (
    <span className="inline-flex min-w-0 items-center gap-[8px] tabular-nums">
      <span>
        {checking
          ? 'Checking the download…'
          : `${formatBytes(receivedBytes)} of ${formatBytes(totalBytes)}`}
      </span>
      <ProgressBar
        className="w-[72px] shrink-0"
        label="Downloading the speech model"
        fraction={checking ? null : receivedBytes / totalBytes}
      />
    </span>
  );
}

/**
 * The model this build pins, while dictation still runs on an older one. One
 * line in every state, so the rows below stay where they are.
 */
function ModelUpdateRow({
  update,
  totalBytes,
  onAct,
}: {
  update: SpeechModelUpdate;
  totalBytes: number;
  onAct: (action: () => Promise<void>) => void;
}): React.JSX.Element {
  if (update.phase === 'downloading' || update.phase === 'checking') {
    return (
      <SettingsPanelRow
        label="Downloading the new model"
        description={
          <DownloadProgress
            receivedBytes={update.receivedBytes}
            totalBytes={totalBytes}
            checking={update.phase === 'checking'}
          />
        }>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          title="Stop the download and keep the current model"
          onClick={() => onAct(cancelSpeechModelDownload)}>
          Cancel
        </Button>
      </SettingsPanelRow>
    );
  }
  return (
    <div className="relative">
      <AttentionBar />
      <SettingsPanelRow
        label={
          update.reason === null
            ? 'A new speech model is available'
            : 'The speech model update failed'
        }
        description={
          update.reason === null ? (
            `${formatBytes(totalBytes)}. Dictation works meanwhile.`
          ) : (
            <span className="text-destructive">
              {SPEECH_MODEL_FAILURE_SENTENCES[update.reason]}
            </span>
          )
        }>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => onAct(updateSpeechModel)}>
          {update.phase === 'failed' ? 'Try again' : 'Update'}
        </Button>
      </SettingsPanelRow>
    </div>
  );
}

/** What a paired phone reads here: its browser gives no page a microphone over the local network. */
function PhoneVoice(): React.JSX.Element {
  return (
    <SettingsGroups>
      <SettingsGroup title="Dictating on this device">
        <SettingsPanel>
          <SettingsPanelRow
            label="Your keyboard’s microphone"
            description="Use the microphone on your keyboard to dictate. Return sends the message.">
            {null}
          </SettingsPanelRow>
        </SettingsPanel>
      </SettingsGroup>
    </SettingsGroups>
  );
}

export function VoiceSettings(): React.JSX.Element {
  return isRemoteRuntime() ? <PhoneVoice /> : <DesktopVoice />;
}

function DesktopVoice(): React.JSX.Element {
  const { settings, model, readError } = useVoiceInput();
  const microphones = useMicrophones();
  const save = useSettingsSave();
  const [actionError, setActionError] = useState<string | null>(null);
  const [wordsTyped, setWordsTyped] = useState<string | null>(null);

  const act = (action: () => Promise<void>): void => {
    setActionError(null);
    action().catch((err: unknown) => setActionError(describeDaemonError(err)));
  };
  const write = useLatestCallback(
    async (patch: Partial<Omit<VoiceInputSettings, 'mode'>>): Promise<void> => {
      setActionError(null);
      try {
        await save.track(
          Object.keys(patch).map((field) => `voiceInput:${field}`),
          () => saveVoiceInput(patch),
          () => void write(patch).catch(() => undefined),
        );
      } catch (err) {
        setActionError(describeDaemonError(err));
        throw err;
      }
    },
    [save],
  );
  const words = useDebouncedPersist(
    (typed: string) => write({ words: parseWords(typed) }),
    (typed) => wordsProblem(typed) === null,
  );

  if (model === null) {
    return readError === null ? (
      <LoadingState className="h-auto">Loading voice settings…</LoadingState>
    ) : (
      <LoadFailed
        className="h-auto items-start p-0 text-left"
        what="the voice settings"
        message={readError}
        onRetry={() => void readVoiceInput()}
      />
    );
  }

  const on = settings.mode !== 'off';
  const moving = model.phase === 'downloading' || model.phase === 'checking';
  const size = formatBytes(model.totalBytes);
  const wordsText = wordsTyped ?? settings.words.join(', ');
  const problem = wordsTyped === null ? null : wordsProblem(wordsTyped);

  return (
    <SettingsGroups>
      <SettingsGroup title="Dictation">
        <SettingsPanel>
          <SettingsPanelRow
            {...settingRow(VOICE_SETTINGS.voiceInput)}
            htmlFor="settings-voice-input"
            description={VOICE_SETTINGS.voiceInput.description}>
            <Switch
              id="settings-voice-input"
              checked={on}
              onCheckedChange={(next) => act(() => setVoiceInputOn(next))}
            />
          </SettingsPanelRow>
          <SettingsPanelRow
            {...settingRow(VOICE_SETTINGS.model)}
            description={
              model.phase === 'ready' ? (
                `On this Mac, ${formatBytes(model.modelBytes)}`
              ) : model.phase === 'failed' && model.reason !== null ? (
                <span className="text-destructive">
                  {SPEECH_MODEL_FAILURE_SENTENCES[model.reason]}
                </span>
              ) : moving ? (
                <DownloadProgress
                  receivedBytes={model.receivedBytes}
                  totalBytes={model.totalBytes}
                  checking={model.phase === 'checking'}
                />
              ) : (
                `Not on this Mac. ${size} to download.`
              )
            }>
            {model.phase === 'ready' ? (
              <ConfirmActionButton
                variant="destructive"
                size="sm"
                title="Delete the speech model from this Mac"
                question="Delete the speech model?"
                description={`The model is removed from this Mac and frees ${formatBytes(model.modelBytes + model.leftoverBytes)}. Dictation needs it, and offers to download it again.`}
                confirmLabel="Delete"
                busyLabel="Deleting…"
                onConfirm={async () => {
                  await deleteSpeechModel();
                  forgetStorageReading();
                }}>
                Delete…
              </ConfirmActionButton>
            ) : moving ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => act(cancelSpeechModelDownload)}>
                Cancel
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => act(downloadSpeechModel)}>
                {model.phase === 'failed' ? 'Try again' : 'Download'}
              </Button>
            )}
          </SettingsPanelRow>
          {model.update === null ? null : (
            <ModelUpdateRow
              update={model.update}
              totalBytes={model.totalBytes}
              onAct={act}
            />
          )}
          <SettingsPanelRow
            {...settingRow(VOICE_SETTINGS.microphone)}
            htmlFor="settings-voice-microphone">
            <Select
              id="settings-voice-microphone"
              aria-label="Microphone"
              className="w-[240px] max-w-full"
              groups={microphoneOptions(microphones, settings)}
              value={settings.microphoneId ?? SYSTEM_MICROPHONE}
              disabled={!on}
              onValueChange={(id) => {
                const picked = microphones?.find((mic) => mic.id === id);
                if (id !== SYSTEM_MICROPHONE && picked === undefined) {
                  return;
                }
                void write({
                  microphoneId: picked?.id ?? null,
                  microphoneName: picked?.name ?? null,
                }).catch(() => undefined);
              }}
            />
          </SettingsPanelRow>
          <SettingsPanelRow
            {...settingRow(VOICE_SETTINGS.access)}
            layout="choice"
            description={VOICE_SETTINGS.access.description}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => act(() => window.geniro.openMicrophoneSettings())}>
              Open System Settings
            </Button>
          </SettingsPanelRow>
          <SettingsPanelRow
            {...settingRow(VOICE_SETTINGS.language)}
            htmlFor="settings-voice-language">
            <Select
              id="settings-voice-language"
              aria-label="Language"
              className="w-[120px]"
              groups={LANGUAGE_OPTIONS}
              value={settings.language}
              disabled={!on}
              onValueChange={(language) =>
                void write({ language: language as VoiceInputLanguage }).catch(
                  () => undefined,
                )
              }
            />
          </SettingsPanelRow>
          <SettingsPanelRow
            {...settingRow(VOICE_SETTINGS.words)}
            layout="block"
            htmlFor="settings-voice-words"
            description={VOICE_SETTINGS.words.description}
            error={problem ?? undefined}>
            <Textarea
              id="settings-voice-words"
              rows={2}
              className="field-sizing-content max-h-[120px] min-h-[52px]"
              value={wordsText}
              placeholder="Geniro, daemon, pnpm"
              disabled={!on}
              spellCheck={false}
              aria-invalid={problem === null ? undefined : true}
              onChange={(event) => {
                setWordsTyped(event.target.value);
                words.schedule(event.target.value);
              }}
            />
          </SettingsPanelRow>
          {(['projectWords', 'sendAfterPause'] as const).map((field) => (
            <SettingsPanelRow
              key={field}
              {...settingRow(VOICE_SETTINGS[field])}
              htmlFor={`settings-voice-${field}`}
              description={VOICE_SETTINGS[field].description}>
              <Switch
                id={`settings-voice-${field}`}
                checked={settings[field]}
                disabled={!on}
                onCheckedChange={(next) =>
                  void write({ [field]: next }).catch(() => undefined)
                }
              />
            </SettingsPanelRow>
          ))}
        </SettingsPanel>
        {actionError === null ? null : <ErrorText>{actionError}</ErrorText>}
      </SettingsGroup>
      <SettingsGroup title="Keys">
        <SettingsPanel>
          <SettingsPanelRow
            {...settingRow(VOICE_SETTINGS.shortcut)}
            description={VOICE_SETTINGS.shortcut.description}>
            <Kbd variant="tone">{primaryKeys('dictate')}</Kbd>
          </SettingsPanelRow>
          <SettingsPanelRow
            {...settingRow(VOICE_SETTINGS.otherDictation)}
            description={VOICE_SETTINGS.otherDictation.description}>
            {null}
          </SettingsPanelRow>
        </SettingsPanel>
      </SettingsGroup>
    </SettingsGroups>
  );
}
