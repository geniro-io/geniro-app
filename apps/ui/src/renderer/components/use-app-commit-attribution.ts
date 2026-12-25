import { useEffect, useState } from 'react';

import type { CommitAttributionSettings } from '../../shared/contracts';

/** The app's commit marking from Settings, kept current; null until it is first read. */
export function useAppCommitAttribution(): CommitAttributionSettings | null {
  const [settings, setSettings] = useState<CommitAttributionSettings | null>(
    null,
  );
  useEffect(() => {
    const read = (): void => {
      void window.geniro
        .getSettings()
        .then((current) => setSettings(current.commitAttribution))
        .catch(() => undefined);
    };
    read();
    return window.geniro.onSettingsChanged(read);
  }, []);
  return settings;
}
