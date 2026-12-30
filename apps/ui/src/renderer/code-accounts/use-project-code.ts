import { useEffect, useState } from 'react';

import type { ProjectCode } from '../../shared/contracts';

/** What each folder last read as, so a page opened again draws the same rows at once. */
const known = new Map<string, ProjectCode>();

/** Where a folder's code lives; null until its first read. */
export function useProjectCode(folder: string | null): ProjectCode | null {
  const [read, setRead] = useState<{
    folder: string;
    code: ProjectCode;
  } | null>(null);
  useEffect(() => {
    if (folder === null) {
      setRead(null);
      return undefined;
    }
    let live = true;
    void window.geniro
      .readProjectCode(folder)
      .catch((): ProjectCode => ({ place: 'unread' }))
      .then((code) => {
        known.set(folder, code);
        if (live) {
          setRead({ folder, code });
        }
      });
    return () => {
      live = false;
    };
  }, [folder]);
  return folder === null
    ? null
    : read?.folder === folder
      ? read.code
      : (known.get(folder) ?? null);
}
