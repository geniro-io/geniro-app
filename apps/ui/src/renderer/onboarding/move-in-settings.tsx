import { useState } from 'react';

import { MemoryImportDialog } from '../components/memory-import-dialog';
import { SettingsGroup } from '../components/settings-group';
import { SettingsPanel } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/skeleton';
import { Switch } from '../components/ui/switch';
import type { DaemonApis } from '../daemon-api';
import { useProjects } from '../projects/use-projects';
import { MEMORY_SETTINGS } from '../settings/catalog/memory';
import { SEARCH_SETTINGS } from '../settings/catalog/search';
import {
  messageOf,
  switchReadsOn,
  useSearchModelState,
} from '../settings/search-model-state';
import { useMemoryImport } from '../settings/use-memory-import';
import {
  searchNote,
  type SettingsWriteQueue,
  StepRow,
  useStepSettings,
} from './step-row';

const NO_PROJECTS: readonly { id: string; name: string }[] = [];

/**
 * Onboarding's first step: the choices that carry what the user already has
 * into Geniro — shared memory, the notes their CLIs kept, one notebook, and
 * search by meaning over notes, documents and chats.
 */
export function MoveInSettings({
  apis,
  enqueue,
  onError,
}: {
  apis: DaemonApis | null;
  enqueue: SettingsWriteQueue;
  onError: (message: string) => void;
}): React.JSX.Element {
  const { settings, write, reload } = useStepSettings({ enqueue, onError });
  const search = useSearchModelState();
  const projects = useProjects(apis, null).projects ?? NO_PROJECTS;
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
    return <Skeleton className="h-[300px] w-full rounded-card" />;
  }

  const memoryOn = settings.memory.enabled;
  const meaningOn = search.state !== null && switchReadsOn(search.state.phase);

  return (
    <SettingsGroup title="Bring your work in">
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
          label="Notes your CLIs already keep"
          note={imported}
          disabled={!memoryOn}>
          <Button
            type="button"
            size="sm"
            variant="outline"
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
    </SettingsGroup>
  );
}
