import { useEffect, useState } from 'react';

/** TWIN: the `.max(500)` of `mcpMigrationDismissed` in `apps/ui/src/main/ipc-schemas.ts`. */
const DISMISSED_MAX = 500;

const NONE: ReadonlySet<string> = new Set();

let writes: Promise<void> = Promise.resolve();

/** One write at a time: each reads the list the last one left, so two quick presses both stay. */
function writeDismissed(
  change: (keys: readonly string[]) => string[],
): Promise<void> {
  const write = writes.then(async () => {
    const settings = await window.geniro.getSettings();
    await window.geniro.updateSettings({
      mcpMigrationDismissed: change(settings.mcpMigrationDismissed).slice(
        -DISMISSED_MAX,
      ),
    });
  });
  writes = write.catch(() => undefined);
  return write;
}

/** The CLI servers the person told the move window to stop offering, kept current, with dismiss and restore. */
export function useMcpDismissed(): {
  dismissed: ReadonlySet<string>;
  dismiss: (key: string) => Promise<void>;
  restore: (key: string) => Promise<void>;
} {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(NONE);
  useEffect(() => {
    let live = true;
    const read = (): void => {
      void window.geniro
        .getSettings()
        .then((settings) => {
          if (live) {
            setDismissed(new Set(settings.mcpMigrationDismissed));
          }
        })
        .catch(() => undefined);
    };
    read();
    const off = window.geniro.onSettingsChanged(read);
    return () => {
      live = false;
      off();
    };
  }, []);
  const change = async (key: string, hidden: boolean): Promise<void> => {
    const toggle = (current: ReadonlySet<string>, on: boolean) =>
      new Set(
        on ? [...current, key] : [...current].filter((item) => item !== key),
      );
    setDismissed((current) => toggle(current, hidden));
    try {
      await writeDismissed((keys) => [
        ...keys.filter((item) => item !== key),
        ...(hidden ? [key] : []),
      ]);
    } catch (error) {
      setDismissed((current) => toggle(current, !hidden));
      throw error;
    }
  };
  const dismiss = (key: string): Promise<void> => change(key, true);
  const restore = (key: string): Promise<void> => change(key, false);
  return { dismissed, dismiss, restore };
}
