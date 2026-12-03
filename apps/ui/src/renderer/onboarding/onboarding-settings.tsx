import { Settings as SettingsIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import {
  applySettingsDeepPatch,
  hasControlCharacters,
  isReplyLanguage,
  MAX_KEPT_SESSION_IDLE_MINUTES,
  MIN_KEPT_SESSION_IDLE_MINUTES,
  REPLY_LANGUAGE_MAX_LENGTH,
  type SearchModelState,
  type Settings,
  type SettingsDeepPatch,
} from '../../shared/contracts';
import { SEARCH_MODEL_FAILURE_SENTENCES } from '../../shared/search-model';
import { ExpandableTextarea } from '../components/expandable-textarea';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import { SettingsPanel, SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { Expand } from '../components/ui/expand';
import { Input } from '../components/ui/input';
import { ProgressBar } from '../components/ui/progress-bar';
import { SegmentedControl } from '../components/ui/segmented-control';
import { Select } from '../components/ui/select';
import { Skeleton } from '../components/ui/skeleton';
import { Stepper } from '../components/ui/stepper';
import { Switch } from '../components/ui/switch';
import { AGENTS_SETTINGS } from '../settings/catalog/agents';
import { GENERAL_SETTINGS } from '../settings/catalog/general';
import { INSTRUCTIONS_SETTINGS } from '../settings/catalog/instructions';
import { KNOWLEDGE_SETTINGS } from '../settings/catalog/knowledge';
import { MEMORY_SETTINGS } from '../settings/catalog/memory';
import { REMOTE_ACCESS_SETTINGS } from '../settings/catalog/remote-access';
import { SEARCH_SETTINGS } from '../settings/catalog/search';
import { SHARING_SETTINGS } from '../settings/catalog/sharing';
import {
  megabytes,
  messageOf,
  switchReadsOn,
  useSearchModelState,
} from '../settings/search-model-state';
import {
  ARCHIVE_RETENTION_OPTIONS,
  archiveRetentionDaysOf,
  archiveRetentionValue,
  MEMORY_AGENT_WRITES,
  REFLECTION_MODES,
} from '../settings/setting-choices';
import type { CatalogEntry } from '../settings/settings-catalog';
import { saveThemePreference, THEME_OPTIONS } from '../theme/theme-choice';

/** Runs one write after the ones before it, so two never race in main. */
export type SettingsWriteQueue = (
  write: () => Promise<Settings>,
) => Promise<Settings>;

/** A setting's row: its catalog label and line, and "Why?" opening the catalog hint. */
function StepRow({
  entry,
  htmlFor,
  note,
  error,
  layout,
  disabled = false,
  children,
}: {
  entry: CatalogEntry;
  htmlFor?: string;
  /** A second line under the description: a download, a default, a warning. */
  note?: React.ReactNode;
  error?: React.ReactNode;
  layout?: 'inline' | 'choice' | 'block';
  disabled?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const [why, setWhy] = useState(false);
  const whyId = useId();
  return (
    <div
      data-slot="onboarding-setting"
      data-setting-id={entry.id}
      className={disabled ? 'opacity-45' : undefined}>
      <SettingsPanelRow
        label={entry.label}
        htmlFor={htmlFor}
        layout={layout}
        error={error}
        description={
          <>
            {entry.description}
            {note === undefined || note === null ? null : (
              <span className="block">{note}</span>
            )}
            <span className="block">
              <Button
                variant="link"
                size="sm"
                aria-expanded={why}
                aria-controls={whyId}
                className="h-auto w-fit p-0 text-[12px] font-normal text-hint underline decoration-dotted underline-offset-2"
                onClick={() => setWhy((open) => !open)}>
                Why?
              </Button>
            </span>
          </>
        }>
        {children}
      </SettingsPanelRow>
      <Expand open={why} id={whyId}>
        <div className="flex flex-col gap-[6px] px-[14px] pb-[10px] text-[12.5px] leading-[1.45] text-muted-foreground">
          {entry.hint.split('\n\n').map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </Expand>
    </div>
  );
}

function searchNote(state: SearchModelState | null): React.ReactNode {
  if (state === null) {
    return null;
  }
  const total = `${megabytes(state.totalBytes)} MB`;
  switch (state.phase) {
    case 'unsupported':
      return `Needs macOS 14 or later. This Mac runs macOS ${state.systemVersion ?? ''} — search keeps matching words.`;
    case 'off':
      return (
        <span className="text-attention-foreground">
          Downloads a search model once (about {total}) and runs it only on this
          Mac.
        </span>
      );
    case 'downloading':
      return (
        <span className="inline-flex min-w-0 items-center gap-[8px]">
          <span>
            Downloading the search model · {megabytes(state.receivedBytes)} of{' '}
            {total}
          </span>
          <ProgressBar
            fraction={
              state.totalBytes > 0
                ? state.receivedBytes / state.totalBytes
                : null
            }
            label="Downloading the search model"
            className="w-[72px] shrink-0"
          />
        </span>
      );
    case 'checking':
      return 'Checking the download…';
    case 'failed':
      return state.reason === null
        ? 'The download did not finish. Search keeps matching words.'
        : `${SEARCH_MODEL_FAILURE_SENTENCES[state.reason]} Search keeps matching words.`;
    default:
      return null;
  }
}

/**
 * Onboarding's Settings step: the 17 settings that shape how agents work, each
 * with its catalog line and, behind "Why?", the same explanation Settings
 * gives. Every change is written at once, through `enqueue`.
 */
export function OnboardingSettings({
  enqueue,
  onError,
}: {
  enqueue: SettingsWriteQueue;
  onError: (message: string) => void;
}): React.JSX.Element {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [replyLanguage, setReplyLanguage] = useState('');
  const [instructions, setInstructions] = useState('');
  const [remoteReason, setRemoteReason] = useState<string | null>(null);
  const lastWrite = useRef(0);
  const search = useSearchModelState();

  const readRemoteReason = (): void => {
    window.geniro.getRemoteAccess().then(
      (state) =>
        setRemoteReason(
          state.enabled && !state.listening ? state.unavailableReason : null,
        ),
      () => setRemoteReason(null),
    );
  };

  useEffect(() => {
    let mounted = true;
    window.geniro.getSettings().then(
      (loaded) => {
        if (mounted) {
          setSettings(loaded);
          setReplyLanguage(loaded.replyLanguage ?? '');
          setInstructions(loaded.customInstructions ?? '');
        }
      },
      (err: unknown) => onError(messageOf(err)),
    );
    readRemoteReason();
    return () => {
      mounted = false;
    };
  }, []);

  if (settings === null) {
    return <Skeleton className="h-[420px] w-full rounded-card" />;
  }

  const write = (
    patch: SettingsDeepPatch,
    send: () => Promise<Settings> = () => window.geniro.patchSettings(patch),
  ): Promise<void> => {
    const seq = ++lastWrite.current;
    setSettings((prev) => prev && applySettingsDeepPatch(prev, patch));
    return enqueue(send).then(
      (saved) => {
        if (seq === lastWrite.current) {
          setSettings(saved);
        }
      },
      (err: unknown) => {
        onError(messageOf(err));
        return window.geniro.getSettings().then(setSettings, () => undefined);
      },
    );
  };

  const memoryOn = settings.memory.enabled;
  const meaningOn = search.state !== null && switchReadsOn(search.state.phase);
  const languageValid = isReplyLanguage(replyLanguage);
  const language = replyLanguage.trim();

  return (
    <div className="flex flex-col gap-[12px]">
      <SettingsGroups>
        <SettingsGroup title="Memory and learning">
          <SettingsPanel>
            <StepRow
              entry={MEMORY_SETTINGS.sharedMemory}
              htmlFor="onboarding-memory-enabled">
              <Switch
                id="onboarding-memory-enabled"
                checked={memoryOn}
                onCheckedChange={(on) =>
                  void write({ memory: { enabled: on } })
                }
              />
            </StepRow>
            <StepRow
              entry={MEMORY_SETTINGS.agentNotes}
              layout="choice"
              disabled={!memoryOn}>
              <SegmentedControl
                ariaLabel={MEMORY_SETTINGS.agentNotes.label}
                options={MEMORY_AGENT_WRITES}
                value={settings.memory.agentWrites}
                disabled={!memoryOn}
                onSelect={(agentWrites) =>
                  void write({ memory: { agentWrites } })
                }
              />
            </StepRow>
            <StepRow
              entry={MEMORY_SETTINGS.nativeMemoryOff}
              htmlFor="onboarding-memory-native-off"
              disabled={!memoryOn}>
              <Switch
                id="onboarding-memory-native-off"
                checked={settings.memory.nativeMemoryOff}
                disabled={!memoryOn}
                onCheckedChange={(on) =>
                  void write({ memory: { nativeMemoryOff: on } })
                }
              />
            </StepRow>
            <StepRow
              entry={KNOWLEDGE_SETTINGS.agentKnowledge}
              htmlFor="onboarding-knowledge-enabled">
              <Switch
                id="onboarding-knowledge-enabled"
                checked={settings.knowledge.enabled}
                onCheckedChange={(on) =>
                  void write({ knowledge: { enabled: on } })
                }
              />
            </StepRow>
            <StepRow
              entry={MEMORY_SETTINGS.reflections}
              htmlFor="onboarding-reflections">
              <Select
                id="onboarding-reflections"
                aria-label={MEMORY_SETTINGS.reflections.label}
                className="w-[286px] max-w-full"
                groups={[{ items: REFLECTION_MODES }]}
                value={settings.lessons.mode}
                onValueChange={(mode) =>
                  mode === 'auto' || mode === 'off'
                    ? void write({ lessons: { mode } })
                    : undefined
                }
              />
            </StepRow>
          </SettingsPanel>
        </SettingsGroup>

        <SettingsGroup title="Search">
          <SettingsPanel>
            <StepRow
              entry={SEARCH_SETTINGS.searchByMeaning}
              htmlFor="onboarding-search-enabled"
              note={searchNote(search.state)}>
              {search.state?.phase === 'downloading' ? (
                <Button
                  variant="outline"
                  size="sm"
                  title="Stop the download and delete the part that arrived"
                  onClick={() =>
                    void window.geniro
                      .cancelSearchModelDownload()
                      .then(search.setState, (err: unknown) =>
                        onError(messageOf(err)),
                      )
                  }>
                  Cancel
                </Button>
              ) : null}
              <Switch
                id="onboarding-search-enabled"
                checked={meaningOn}
                disabled={
                  search.state === null || search.state.phase === 'unsupported'
                }
                onCheckedChange={(on) =>
                  void window.geniro
                    .setSearchByMeaning(on)
                    .then(search.setState, (err: unknown) =>
                      onError(messageOf(err)),
                    )
                }
              />
            </StepRow>
          </SettingsPanel>
        </SettingsGroup>

        <SettingsGroup title="While agents work">
          <SettingsPanel>
            <StepRow
              entry={GENERAL_SETTINGS.notifications}
              htmlFor="onboarding-notifications">
              <Switch
                id="onboarding-notifications"
                checked={settings.notificationsEnabled}
                onCheckedChange={(on) =>
                  void write({ notificationsEnabled: on })
                }
              />
            </StepRow>
            <StepRow
              entry={AGENTS_SETTINGS.preventSleep}
              htmlFor="onboarding-prevent-sleep">
              <Switch
                id="onboarding-prevent-sleep"
                checked={settings.preventSleepWhileWorking}
                onCheckedChange={(on) =>
                  void write({ preventSleepWhileWorking: on })
                }
              />
            </StepRow>
            <StepRow
              entry={GENERAL_SETTINGS.resourceAlerts}
              htmlFor="onboarding-resource-alerts">
              <Switch
                id="onboarding-resource-alerts"
                checked={settings.resourceAlerts.enabled}
                onCheckedChange={(on) =>
                  void write({ resourceAlerts: { enabled: on } })
                }
              />
            </StepRow>
          </SettingsPanel>
        </SettingsGroup>

        <SettingsGroup title="Access and sharing">
          <SettingsPanel>
            <StepRow
              entry={REMOTE_ACCESS_SETTINGS.remoteAccess}
              htmlFor="onboarding-remote-access"
              note={
                settings.remoteAccessEnabled
                  ? 'This Mac listens for devices on your network. Pair a phone in Settings → Remote access.'
                  : 'Off until you turn it on.'
              }
              error={remoteReason}>
              <Switch
                id="onboarding-remote-access"
                checked={settings.remoteAccessEnabled}
                onCheckedChange={(on) =>
                  void write({ remoteAccessEnabled: on }).then(readRemoteReason)
                }
              />
            </StepRow>
            <StepRow
              entry={SHARING_SETTINGS.agentsShare}
              htmlFor="onboarding-agents-share">
              <Switch
                id="onboarding-agents-share"
                checked={settings.sharing.agentsMayShare}
                onCheckedChange={(on) =>
                  void write({ sharing: { agentsMayShare: on } })
                }
              />
            </StepRow>
            <StepRow
              entry={GENERAL_SETTINGS.checkForUpdates}
              htmlFor="onboarding-check-updates">
              <Switch
                id="onboarding-check-updates"
                checked={settings.checkForUpdates}
                onCheckedChange={(on) => void write({ checkForUpdates: on })}
              />
            </StepRow>
          </SettingsPanel>
        </SettingsGroup>

        <SettingsGroup title="How agents answer you">
          <SettingsPanel>
            <StepRow
              entry={INSTRUCTIONS_SETTINGS.replyLanguage}
              htmlFor="onboarding-reply-language"
              error={
                languageValid
                  ? null
                  : 'Contains a line break or an invisible character — not saved.'
              }>
              <Input
                id="onboarding-reply-language"
                className="w-[150px]"
                value={replyLanguage}
                maxLength={REPLY_LANGUAGE_MAX_LENGTH}
                placeholder="e.g. Russian"
                aria-invalid={languageValid ? undefined : true}
                onChange={(event) => setReplyLanguage(event.target.value)}
                onBlur={() => {
                  if (
                    languageValid &&
                    language !== (settings.replyLanguage ?? '')
                  ) {
                    setReplyLanguage(language);
                    void write({ replyLanguage: language });
                  }
                }}
              />
            </StepRow>
            <StepRow
              entry={INSTRUCTIONS_SETTINGS.customInstructions}
              htmlFor="onboarding-custom-instructions"
              layout="block"
              error={
                hasControlCharacters(instructions)
                  ? 'Contains invisible control characters — not saved.'
                  : null
              }>
              <ExpandableTextarea
                id="onboarding-custom-instructions"
                title={INSTRUCTIONS_SETTINGS.customInstructions.label}
                value={instructions}
                rows={2}
                placeholder="e.g. Prefer small diffs. Answer briefly."
                onChange={setInstructions}
                onBlur={() => {
                  if (
                    !hasControlCharacters(instructions) &&
                    instructions !== (settings.customInstructions ?? '')
                  ) {
                    void write({ customInstructions: instructions });
                  }
                }}
              />
            </StepRow>
          </SettingsPanel>
        </SettingsGroup>

        <SettingsGroup title="Appearance">
          <SettingsPanel>
            <StepRow entry={GENERAL_SETTINGS.theme} layout="choice">
              <SegmentedControl
                ariaLabel={GENERAL_SETTINGS.theme.label}
                options={THEME_OPTIONS}
                value={settings.theme}
                onSelect={(theme) =>
                  void write({ theme }, () =>
                    saveThemePreference(theme, settings.theme),
                  )
                }
              />
            </StepRow>
          </SettingsPanel>
        </SettingsGroup>

        <SettingsGroup title="Housekeeping">
          <SettingsPanel>
            <StepRow entry={AGENTS_SETTINGS.keepIdleAgent}>
              <Stepper
                value={settings.keptSessionIdleMinutes}
                min={MIN_KEPT_SESSION_IDLE_MINUTES}
                max={MAX_KEPT_SESSION_IDLE_MINUTES}
                step={5}
                aria-label="Minutes to keep an idle agent running"
                onChange={(minutes) =>
                  void write({ keptSessionIdleMinutes: minutes })
                }
              />
              <span className="text-[12.5px] text-hint">min</span>
            </StepRow>
            <StepRow
              entry={GENERAL_SETTINGS.archivedChats}
              htmlFor="onboarding-archive-retention">
              <Select
                id="onboarding-archive-retention"
                className="w-auto"
                aria-label={GENERAL_SETTINGS.archivedChats.label}
                groups={ARCHIVE_RETENTION_OPTIONS}
                value={archiveRetentionValue(settings.archiveRetentionDays)}
                onValueChange={(value) => {
                  const days = archiveRetentionDaysOf(value);
                  if (days !== undefined) {
                    void write({ archiveRetentionDays: days });
                  }
                }}
              />
            </StepRow>
          </SettingsPanel>
        </SettingsGroup>
      </SettingsGroups>
      <p className="flex items-center gap-[8px] text-[12.5px] text-hint">
        <SettingsIcon aria-hidden="true" className="size-3.5 shrink-0" />
        Everything here is also in Settings, with the same words.
      </p>
    </div>
  );
}
