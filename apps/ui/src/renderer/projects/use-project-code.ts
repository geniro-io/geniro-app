import { useEffect, useRef, useState } from 'react';

import type { ProjectCode } from '../../shared/contracts';

/** Whether coming back to the window may find what was missing: a sign-in, an install, a network. */
function mayHaveChanged(code: ProjectCode): boolean {
  return (
    code.place === 'unread' ||
    (code.place === 'host' &&
      code.forge !== null &&
      code.signIn !== 'signed-in')
  );
}

/** Where a folder's code lives and whether its host is signed in; null until read. Read once for a folder, and again on return to the window while something is missing. */
export function useProjectCode(folder: string | null): ProjectCode | null {
  const [read, setRead] = useState<{
    folder: string;
    code: ProjectCode;
  } | null>(null);
  const missing = useRef(false);
  useEffect(() => {
    if (folder === null) {
      setRead(null);
      return undefined;
    }
    let newest = 0;
    let live = true;
    const ask = (): void => {
      const asked = ++newest;
      missing.current = false;
      void window.geniro
        .readProjectCode(folder)
        .catch((): ProjectCode => ({ place: 'unread' }))
        .then((code) => {
          if (live && asked === newest) {
            missing.current = mayHaveChanged(code);
            setRead({ folder, code });
          }
        });
    };
    const onFocus = (): void => {
      if (missing.current) {
        ask();
      }
    };
    ask();
    window.addEventListener('focus', onFocus);
    return () => {
      live = false;
      window.removeEventListener('focus', onFocus);
    };
  }, [folder]);
  return read?.folder === folder ? read.code : null;
}
