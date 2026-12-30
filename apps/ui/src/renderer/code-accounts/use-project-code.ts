import { useEffect, useState } from 'react';

import type { ProjectCode } from '../../shared/contracts';

/** Where a folder's code lives; null until read, once for a folder. */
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
        if (live) {
          setRead({ folder, code });
        }
      });
    return () => {
      live = false;
    };
  }, [folder]);
  return read?.folder === folder ? read.code : null;
}
