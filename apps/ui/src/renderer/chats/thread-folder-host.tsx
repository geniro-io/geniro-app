import { useContext } from 'react';

import { FolderHostContext, folderHostOf } from '../folder-host';
import { ThreadBoardContext } from './thread-done-context';

/** What stands under it is about that thread's folder, on whichever machine it is. */
export function ThreadFolderHost({
  runId,
  children,
}: {
  runId: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const machine = useContext(ThreadBoardContext)?.cards.get(runId)?.run.machine;
  return (
    <FolderHostContext.Provider value={folderHostOf(machine)}>
      {children}
    </FolderHostContext.Provider>
  );
}
