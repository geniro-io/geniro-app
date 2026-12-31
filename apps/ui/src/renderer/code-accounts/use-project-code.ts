import { useEffect, useState } from 'react';

import type { ProjectCode } from '../../shared/contracts';

/** What each folder last read as, so a page opened again draws the same rows at once. */
const known = new Map<string, ProjectCode>();

/** Where a folder's code lives; null until its first read. `onBranch`: agents work in it on its checked-out branch. */
export function useProjectCode(
  folder: string | null,
  onBranch = false,
): ProjectCode | null {
  const asked = folder === null ? null : `${onBranch}\n${folder}`;
  const [read, setRead] = useState<{
    asked: string;
    code: ProjectCode;
  } | null>(null);
  useEffect(() => {
    if (folder === null || asked === null) {
      setRead(null);
      return undefined;
    }
    let live = true;
    void window.geniro
      .readProjectCode(folder, onBranch)
      .catch((): ProjectCode => ({ place: 'unread' }))
      .then((code) => {
        known.set(asked, code);
        if (live) {
          setRead({ asked, code });
        }
      });
    return () => {
      live = false;
    };
  }, [folder, onBranch, asked]);
  return asked === null
    ? null
    : read?.asked === asked
      ? read.code
      : (known.get(asked) ?? null);
}
