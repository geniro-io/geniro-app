import { Settings as SettingsIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  hasControlCharacters,
  isReplyLanguage,
  MAX_KEPT_SESSION_IDLE_MINUTES,
  MIN_KEPT_SESSION_IDLE_MINUTES,
  REPLY_LANGUAGE_MAX_LENGTH,
} from '../../shared/contracts';
import { LiveExpandableTextarea } from '../components/expandable-textarea';
import { LiveInput } from '../components/live-text-fields';
import {
  type LiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from '../components/live-value';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import { SettingsPanel } from '../components/settings-panel';
import { SegmentedControl } from '../components/ui/segmented-control';
import { Select } from '../components/ui/select';
import { Skeleton } from '../components/ui/skeleton';
import { Stepper } from '../components/ui/stepper';
import { Switch } from '../components/ui/switch';
import type { DaemonApis } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { isRemoteRuntime } from '../remote/remote-session';
import { AGENTS_SETTINGS } from '../settings/catalog/agents';
import { GENERAL_SETTINGS } from '../settings/catalog/general';
import { INSTRUCTIONS_SETTINGS } from '../settings/catalog/instructions';
import { KNOWLEDGE_SETTINGS } from '../settings/catalog/knowledge';
import { MEMORY_SETTINGS } from '../settings/catalog/memory';
import { NOTIFICATIONS_SETTINGS } from '../settings/catalog/notifications';
import {
  REMOTE_ACCESS_SETTINGS,
  REMOTE_ACCESS_STATE_LINE,
} from '../settings/catalog/remote-access';
import { SHARING_SETTINGS } from '../settings/catalog/sharing';
import {
  ARCHIVE_RETENTION_OPTIONS,
  archiveRetentionDaysOf,
  archiveRetentionValue,
  MEMORY_AGENT_WRITES,
  REFLECTION_MODES,
} from '../settings/setting-choices';
import {
  type SuggestedRepliesRowProps,
  SuggestedRepliesRows,
  type SuggestedRepliesSources,
} from '../settings/suggested-replies-rows';
import { useSuggestedRepliesStatus } from '../settings/use-suggested-replies-status';
import { saveThemePreference, THEME_OPTIONS } from '../theme/theme-choice';
import { type SettingsWriteQueue, StepRow, useStepSettings } from './step-row';

/**
 * Onboarding's Settings step: the settings that shape how agents work, each
 * with its catalog line and, behind "Why?", the same explanation Settings
 * gives. Every change is written at once, through `enqueue`.
 */
export function OnboardingSettings({
  enqueue,
  onError,
  apis,
  client,
  ...replies
}: Omit<SuggestedRepliesSources, 'status' | 'agentsApi'> & {
  enqueue: SettingsWriteQueue;
  onError: (message: string) => void;
  apis: Pick<DaemonApis, 'agents' | 'suggestedReplies'> | null;
  client: DaemonClient | null;
}): React.JSX.Element {
  const repliesStatus = useSuggestedRepliesStatus(apis, client);
  const replyLanguage = useOwnLiveValue('');
  const instructions = useOwnLiveValue('');
  const [remoteReason, setRemoteReason] = useState<string | null>(null);
  const { settings, write } = useStepSettings({
    enqueue,
    onError,
    onLoaded: (loaded) => {
      replyLanguage.set(loaded.replyLanguage ?? '');
      instructions.set(loaded.customInstructions ?? '');
    },
  });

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
    if (!isRemoteRuntime()) {
      readRemoteReason();
    }
  }, []);

  if (settings === null) {
    return <Skeleton className="h-[420px] w-full rounded-card" />;
  }

  const memoryOn = settings.memory.enabled;

  return (
    <div className="flex flex-col gap-[12px]">
      <SettingsGroups>
        <SettingsGroup title="Memory and learning">
          <SettingsPanel>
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
              htmlFor="onboarding-reflections"
              macOnly>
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

        <SettingsGroup title="While agents work">
          <SettingsPanel>
            <StepRow
              entry={NOTIFICATIONS_SETTINGS.notifications}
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
              entry={NOTIFICATIONS_SETTINGS.resourceAlerts}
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
              macOnly
              note={
                settings.remoteAccessEnabled
                  ? `${REMOTE_ACCESS_STATE_LINE.on} Pair a phone in Settings → Phone access.`
                  : REMOTE_ACCESS_STATE_LINE.off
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
              htmlFor="onboarding-agents-share"
              macOnly>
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
            <ReplyLanguageRow
              text={replyLanguage}
              saved={settings.replyLanguage ?? ''}
              write={write}
            />
            <InstructionsRow
              text={instructions}
              saved={settings.customInstructions ?? ''}
              write={write}
            />
            <SuggestedRepliesRows
              {...replies}
              row={OnboardingRepliesRow}
              idPrefix="onboarding"
              status={repliesStatus}
              agentsApi={apis?.agents ?? null}
              value={settings.suggestedReplies}
              profiles={settings}
              onSave={(patch) => void write({ suggestedReplies: patch })}
              remote={isRemoteRuntime()}
            />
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
        Everything here is also in Settings.
      </p>
    </div>
  );
}

function OnboardingRepliesRow({
  entry,
  line,
  htmlFor,
  layout,
  attention,
  children,
}: SuggestedRepliesRowProps): React.JSX.Element {
  return (
    <StepRow
      entry={{ ...entry, description: line }}
      htmlFor={htmlFor}
      layout={layout}
      attention={attention}
      macOnly
      selfLocked>
      {children}
    </StepRow>
  );
}

function ReplyLanguageRow({
  text,
  saved,
  write,
}: {
  text: LiveValue<string>;
  saved: string;
  write: ReturnType<typeof useStepSettings>['write'];
}): React.JSX.Element {
  const valid = useLiveValueFact(text, (value) => isReplyLanguage(value));
  return (
    <StepRow
      entry={INSTRUCTIONS_SETTINGS.replyLanguage}
      htmlFor="onboarding-reply-language"
      error={
        valid
          ? null
          : 'Contains a line break or an invisible character — not saved.'
      }>
      <LiveInput
        id="onboarding-reply-language"
        className="w-[150px]"
        text={text}
        maxLength={REPLY_LANGUAGE_MAX_LENGTH}
        placeholder="e.g. Russian"
        aria-invalid={valid ? undefined : true}
        onBlur={() => {
          const language = text.get().trim();
          if (isReplyLanguage(text.get()) && language !== saved) {
            text.set(language);
            void write({ replyLanguage: language });
          }
        }}
      />
    </StepRow>
  );
}

function InstructionsRow({
  text,
  saved,
  write,
}: {
  text: LiveValue<string>;
  saved: string;
  write: ReturnType<typeof useStepSettings>['write'];
}): React.JSX.Element {
  const invalid = useLiveValueFact(text, (value) =>
    hasControlCharacters(value),
  );
  return (
    <StepRow
      entry={INSTRUCTIONS_SETTINGS.customInstructions}
      htmlFor="onboarding-custom-instructions"
      layout="block"
      error={
        invalid ? 'Contains invisible control characters — not saved.' : null
      }>
      <LiveExpandableTextarea
        id="onboarding-custom-instructions"
        title={INSTRUCTIONS_SETTINGS.customInstructions.label}
        text={text}
        rows={2}
        placeholder="e.g. Prefer small diffs. Answer briefly."
        onBlur={() => {
          const value = text.get();
          if (!hasControlCharacters(value) && value !== saved) {
            void write({ customInstructions: value });
          }
        }}
      />
    </StepRow>
  );
}
