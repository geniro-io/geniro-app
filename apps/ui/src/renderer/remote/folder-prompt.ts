/**
 * Asking for a folder in the page itself, on a machine without a window: it has
 * no dialog of its own to open, and the asking computer's would show the wrong
 * disk. One question at a time; a second one answers the first with nothing.
 */
export interface FolderQuestion {
  startAt: string;
  answer: (path: string | null) => void;
}

let open: FolderQuestion | null = null;
const listeners = new Set<() => void>();

function show(question: FolderQuestion | null): void {
  open = question;
  for (const listener of listeners) {
    listener();
  }
}

export function askForFolder(startAt = ''): Promise<string | null> {
  open?.answer(null);
  return new Promise((resolve) => {
    show({
      startAt,
      answer: (path) => {
        show(null);
        resolve(path);
      },
    });
  });
}

export const folderQuestion = {
  current: (): FolderQuestion | null => open,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
