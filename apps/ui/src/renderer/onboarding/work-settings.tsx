import { useState } from 'react';

import {
  isReplyLanguage,
  REPLY_LANGUAGE_MAX_LENGTH,
} from '../../shared/contracts';
import { LiveInput } from '../components/live-text-fields';
import {
  type LiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from '../components/live-value';
import { MemoryImportDialog } from '../components/memory-import-dialog';
import { SettingsPanel } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { SegmentedControl } from '../components/ui/segmented-control';
import { Skeleton } from '../components/ui/skeleton';
import { Switch } from '../components/ui/switch';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import type { DaemonApis } from '../daemon-api';
import { useProjects } from '../projects/use-projects';
import { GENERAL_SETTINGS } from '../settings/catalog/general';
import { INSTRUCTIONS_SETTINGS } from '../settings/catalog/instructions';
import { MEMORY_SETTINGS } from '../settings/catalog/memory';
import { NOTIFICATIONS_SETTINGS } from '../settings/catalog/notifications';
import { SEARCH_SETTINGS } from '../settings/catalog/search';
import {
  messageOf,
  switchReadsOn,
  useSearchModelState,
} from '../settings/search-model-state';
import { useMemoryImport } from '../settings/use-memory-import';
import { saveThemePreference, THEME_OPTIONS } from '../theme/theme-choice';
import {
  searchNote,
  type SettingsWriteQueue,
  StepRow,
  useStepSettings,
} from './step-row';

const NO_PROJECTS: readonly { id: string; name: string }[] = [];

/**
 * Setup's second step: what carries the user's work into Geniro, and how it
 * looks and answers. Every change is written at once, through `enqueue`.
 */
export function WorkSettings({
  apis,
  enqueue,
  onError,
}: {
  apis: DaemonApis | null;
  enqueue: SettingsWriteQueue;
  onError: (message: string) => void;
}): React.JSX.Element {
  const replyLanguage = useOwnLiveValue('');
  const { settings, write, reload } = useStepSettings({
    enqueue,
    onError,
    onLoaded: (loaded) => replyLanguage.set(loaded.replyLanguage ?? ''),
  });
  const search = useSearchModelState();
  const projects = useProjects(apis, null).projects ?? NO_PROJECTS;
  const phone = useNarrowViewport();
  const [imported, setImported] = useState<string | null>(null);
  const memoryImport = useMemoryImport({
    api: apis?.memories ?? null,
    teams: apis?.teams ?? null,
    onImported: (line) => {
      setImported(line);
      reload();
    },
    onError,
  });

  if (settings === null) {
    return <Skeleton className="h-[340px] w-full rounded-card" />;
  }

  const memoryOn = settings.memory.enabled;
  const meaningOn = search.state !== null && switchReadsOn(search.state.phase);

  return (
    <>
      <SettingsPanel>
        <StepRow
          entry={MEMORY_SETTINGS.sharedMemory}
          htmlFor="onboarding-memory-enabled">
          <Switch
            id="onboarding-memory-enabled"
            checked={memoryOn}
            onCheckedChange={(on) => void write({ memory: { enabled: on } })}
          />
        </StepRow>
        <StepRow
          entry={MEMORY_SETTINGS.import}
          note={imported}
          disabled={!memoryOn}>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!memoryOn || apis === null}
            onClick={memoryImport.start}>
            Import…
          </Button>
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
          entry={SEARCH_SETTINGS.searchByMeaning}
          htmlFor="onboarding-search-enabled"
          macOnly
          macValue={meaningOn ? 'On' : 'Off'}
          note={searchNote(search.state)}>
          {search.state?.phase === 'downloading' ? (
            <Button
              variant="secondary"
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
        <StepRow
          entry={NOTIFICATIONS_SETTINGS.notifications}
          htmlFor="onboarding-notifications">
          <Switch
            id="onboarding-notifications"
            checked={settings.notificationsEnabled}
            onCheckedChange={(on) => void write({ notificationsEnabled: on })}
          />
        </StepRow>
        <ReplyLanguageRow
          text={replyLanguage}
          saved={settings.replyLanguage ?? ''}
          write={write}
        />
        <StepRow entry={GENERAL_SETTINGS.theme} layout="choice">
          <SegmentedControl
            ariaLabel={GENERAL_SETTINGS.theme.label}
            options={THEME_OPTIONS}
            value={settings.theme}
            size={phone ? 'touch' : 'default'}
            className={phone ? 'mt-[10px] w-full' : undefined}
            onSelect={(theme) =>
              void write({ theme }, () =>
                saveThemePreference(theme, settings.theme),
              )
            }
          />
        </StepRow>
      </SettingsPanel>
      <MemoryImportDialog
        open={memoryImport.open}
        onOpenChange={memoryImport.setOpen}
        preview={memoryImport.preview}
        loading={memoryImport.previewing}
        error={memoryImport.error}
        importing={memoryImport.importing}
        projects={projects}
        onImport={(rows) => void memoryImport.run(rows)}
      />
    </>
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
          : 'Contains a line break or an invisible character — not saved. Type the language’s name.'
      }>
      <LiveInput
        id="onboarding-reply-language"
        className="w-[150px]"
        text={text}
        maxLength={REPLY_LANGUAGE_MAX_LENGTH}
        placeholder="Any language"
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
