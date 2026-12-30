import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';

import { CHANGE_TEXTS_MAX, type GitChange } from '../../shared/contracts';

/** A listed file whose text may still have to be read from its folder. */
export interface TextedFile {
  key: string;
  folder: string;
  /** The commit its folder is measured from; null where the list carries the text. */
  base: string | null;
  change: GitChange;
}

interface Entry {
  hash: string;
  /** Undefined until the first read of it lands. */
  diff?: string | null;
  error?: string;
  reading?: Promise<void>;
}

const NOTHING: Entry = { hash: '' };

/** Reads the text of the files being drawn, many to a call, and keeps it while the screen is open. */
export class ChangeTexts {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private queue: { file: TextedFile; done: () => void }[] = [];

  subscribe = (notify: () => void): (() => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };

  entry(file: TextedFile | null): Entry {
    return file === null ? NOTHING : (this.entries.get(file.key) ?? NOTHING);
  }

  /** The text shown until this read lands is the one read before it. */
  want(file: TextedFile): Promise<void> {
    const hash = file.change.hash ?? '';
    const held = this.entries.get(file.key);
    if (held?.hash === hash) {
      return held.reading ?? Promise.resolve();
    }
    const reading = new Promise<void>((done) => {
      this.queue.push({ file, done });
      if (this.queue.length === 1) {
        queueMicrotask(() => this.flush());
      }
    });
    this.set(file.key, { hash, diff: held?.diff, reading });
    return reading;
  }

  /** The text itself, for a check that draws nothing; undefined when it could not be read. */
  async textOf(file: TextedFile): Promise<string | null | undefined> {
    if (file.change.diff !== undefined || file.base === null) {
      return file.change.diff;
    }
    await this.want(file);
    const { diff, error } = this.entry(file);
    return error === undefined ? diff : undefined;
  }

  again(file: TextedFile): void {
    this.entries.delete(file.key);
    void this.want(file);
  }

  private flush(): void {
    const queued = this.queue;
    this.queue = [];
    const byFolder = Map.groupBy(
      queued,
      ({ file }) => `${file.folder}\0${file.base}`,
    );
    for (const asked of byFolder.values()) {
      for (let at = 0; at < asked.length; at += CHANGE_TEXTS_MAX) {
        void this.read(asked.slice(at, at + CHANGE_TEXTS_MAX));
      }
    }
  }

  private async read(
    asked: { file: TextedFile; done: () => void }[],
  ): Promise<void> {
    const { folder, base } = asked[0]!.file;
    const settle = (answer: (file: TextedFile) => Partial<Entry>): void => {
      for (const { file, done } of asked) {
        const hash = file.change.hash ?? '';
        const held = this.entries.get(file.key);
        if (held?.hash === hash) {
          this.entries.set(file.key, {
            hash,
            diff: held.diff,
            ...answer(file),
          });
        }
        done();
      }
      this.announce();
    };
    try {
      const texts = await window.geniro.getChangeTexts({
        dir: folder,
        base: base!,
        files: asked.map(({ file: { change } }) => ({
          path: change.path,
          oldPath: change.oldPath,
          status: change.status,
        })),
      });
      settle(({ change }) => ({
        diff:
          texts.find(
            (text) =>
              text.path === change.path &&
              (text.status === 'untracked') === (change.status === 'untracked'),
          )?.diff ?? null,
      }));
    } catch (error) {
      settle(() => ({ error: String(error) }));
    }
  }

  private set(key: string, entry: Entry): void {
    this.entries.set(key, entry);
  }

  private announce(): void {
    for (const notify of this.listeners) {
      notify();
    }
  }
}

export const ChangeTextsContext = createContext<ChangeTexts | null>(null);

export interface TextedChange {
  /** Its `diff` is absent until it is read. */
  change: GitChange;
  error: string | null;
  retry: () => void;
}

const nothing = (): void => undefined;

/** A file's change with its text, read once `wanted`. */
export function useChangeText(file: TextedFile, wanted: boolean): TextedChange;
export function useChangeText(
  file: TextedFile | null,
  wanted: boolean,
): TextedChange | null;
export function useChangeText(
  file: TextedFile | null,
  wanted: boolean,
): TextedChange | null {
  const texts = useContext(ChangeTextsContext);
  const listed = file === null || file.change.diff !== undefined;
  const store = listed || file.base === null ? null : texts;
  const entry = useSyncExternalStore(store?.subscribe ?? subscribeToNone, () =>
    store === null ? NOTHING : store.entry(file),
  );
  useEffect(() => {
    if (wanted && store !== null && file !== null) {
      void store.want(file);
    }
  }, [wanted, store, file]);
  return useMemo(() => {
    if (file === null) {
      return null;
    }
    const diff = store === null ? (file.change.diff ?? null) : entry.diff;
    return {
      change:
        diff === undefined || diff === file.change.diff
          ? file.change
          : { ...file.change, diff },
      error: entry.error ?? null,
      retry: store === null ? nothing : () => store.again(file),
    };
  }, [file, store, entry]);
}

const subscribeToNone = (): (() => void) => nothing;
