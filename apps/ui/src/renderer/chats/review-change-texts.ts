import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';

import {
  CHANGE_TEXTS_MAX,
  type ChangeText,
  type GitChange,
} from '../../shared/contracts';
import { describeMainError } from '../daemon-api';
import { type FolderHost, THIS_COMPUTER } from '../folder-host';

/** A listed file; its text has to be read from its folder where the list names it by `hash` alone. */
export interface TextedFile {
  key: string;
  folder: string;
  change: GitChange;
}

interface Entry {
  /** The version asked for last. */
  wanted: string;
  /** The version read last, which stays until the wanted one is here. */
  text?: { hash: string; diff: string | null };
  error?: string;
  reading?: Promise<void>;
  /** The list was read again for it since its text was last given. */
  relisted?: boolean;
}

interface Asked {
  file: TextedFile;
  done: () => void;
}

const NOTHING: Entry = { wanted: '' };

/** Batches on their way at once; the rest wait, so a fast scroll is no burst of reads. */
const READS_AT_ONCE = 2;

const CHANGED = 'It changed while it was being read.';
const UNANSWERED = 'Git gave no answer.';

const isUnread = ({ change }: TextedFile): boolean =>
  change.diff === undefined && change.hash !== undefined;

/**
 * Reads the text of the files being drawn, many to a call, and keeps it while the
 * screen is open. A text is kept with the version it is of: main gives it only
 * while it is the one listed, and a file that moved on is listed again first.
 */
export class ChangeTexts {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private queue: Asked[] = [];
  private reads = 0;
  private relisting: Promise<void> | null = null;

  constructor(
    private readonly runId: string,
    private readonly relist: () => unknown,
    private readonly host: FolderHost = THIS_COMPUTER,
  ) {}

  subscribe = (notify: () => void): (() => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };

  entry(file: TextedFile | null): Entry {
    return file === null ? NOTHING : (this.entries.get(file.key) ?? NOTHING);
  }

  want(file: TextedFile): Promise<void> {
    const wanted = file.change.hash ?? '';
    const held = this.entries.get(file.key);
    if (held?.wanted === wanted) {
      return held.reading ?? Promise.resolve();
    }
    if (held?.text?.hash === wanted) {
      this.entries.set(file.key, { wanted, text: held.text });
      return Promise.resolve();
    }
    return this.ask(file, held);
  }

  /**
   * The listed version itself, for a check that draws nothing; undefined when it
   * could not be read. `anew` asks git again for one already here: the list it
   * is of is not the newest.
   */
  async textOf(
    file: TextedFile,
    anew = false,
  ): Promise<string | null | undefined> {
    if (!isUnread(file)) {
      return file.change.diff ?? null;
    }
    const held = this.entries.get(file.key);
    await (anew || held?.error !== undefined
      ? this.ask(file, held)
      : this.want(file));
    const { text, error } = this.entry(file);
    return text?.hash === file.change.hash && error === undefined
      ? text?.diff
      : undefined;
  }

  again(file: TextedFile): void {
    const held = this.entries.get(file.key);
    void this.ask(file, held, held?.error === CHANGED);
    this.announce();
  }

  private ask(
    file: TextedFile,
    held: Entry | undefined,
    relistFirst = false,
  ): Promise<void> {
    const reading = new Promise<void>((done) => {
      const add = (): void => this.add({ file, done });
      if (relistFirst) {
        void this.listAgain().then(add);
      } else {
        add();
      }
    });
    this.entries.set(file.key, {
      wanted: file.change.hash ?? '',
      reading,
      ...(held?.text === undefined ? {} : { text: held.text }),
      ...(held?.relisted === true ? { relisted: true } : {}),
    });
    return reading;
  }

  private add(asked: Asked): void {
    this.queue.push(asked);
    if (this.queue.length === 1) {
      queueMicrotask(() => this.pump());
    }
  }

  private listAgain(): Promise<void> {
    this.relisting ??= Promise.resolve(this.relist())
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        this.relisting = null;
      });
    return this.relisting;
  }

  private pump(): void {
    while (this.reads < READS_AT_ONCE && this.queue.length > 0) {
      const { folder } = this.queue[0]!.file;
      const batch: Asked[] = [];
      this.queue = this.queue.filter((asked) => {
        if (asked.file.folder !== folder || batch.length >= CHANGE_TEXTS_MAX) {
          return true;
        }
        batch.push(asked);
        return false;
      });
      this.reads += 1;
      void this.read(folder, batch).finally(() => {
        this.reads -= 1;
        this.announce();
        this.pump();
      });
    }
  }

  private async read(folder: string, batch: readonly Asked[]): Promise<void> {
    let texts: ChangeText[];
    try {
      texts = await this.host.getChangeTexts({
        runId: this.runId,
        folder,
        files: batch.map(({ file: { change } }) => ({
          path: change.path,
          status: change.status,
          hash: change.hash ?? '',
        })),
      });
    } catch (error) {
      for (const asked of batch) {
        this.settle(asked, { error: describeMainError(error) });
      }
      return;
    }
    const later: Asked[] = [];
    batch.forEach((asked, at) => {
      const text = texts[at];
      if (text?.diff !== undefined) {
        this.settle(asked, {
          text: { hash: asked.file.change.hash ?? '', diff: text.diff },
        });
      } else if (text?.unread === 'later') {
        later.push(asked);
      } else if (text?.unread === 'changed') {
        this.moved(asked);
      } else {
        this.settle(asked, { error: UNANSWERED });
      }
    });
    this.queue.unshift(...later);
  }

  /** The list is read again once by itself, and a file still moving then waits for a press. */
  private moved(asked: Asked): void {
    const held = this.entries.get(asked.file.key);
    if (
      held === undefined ||
      held.wanted !== asked.file.change.hash ||
      held.relisted === true
    ) {
      this.settle(asked, { error: CHANGED });
      return;
    }
    this.entries.set(asked.file.key, { ...held, relisted: true });
    void this.listAgain().then(() => this.add(asked));
  }

  private settle(
    { file, done }: Asked,
    answer: Pick<Entry, 'text' | 'error'>,
  ): void {
    const wanted = file.change.hash ?? '';
    const held = this.entries.get(file.key);
    if (held?.wanted === wanted) {
      this.entries.set(file.key, {
        wanted,
        ...(held.text === undefined ? {} : { text: held.text }),
        ...(held.relisted === true && answer.text === undefined
          ? { relisted: true }
          : {}),
        ...answer,
      });
    }
    done();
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
  /** The `diff` here is of an earlier version than the one listed. */
  stale: boolean;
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
  const store = file !== null && isUnread(file) ? texts : null;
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
    const { change } = file;
    const { text } = entry;
    return {
      change:
        store !== null && text !== undefined
          ? { ...change, diff: text.diff }
          : store === null && change.diff === undefined
            ? { ...change, diff: null }
            : change,
      stale: store !== null && text !== undefined && text.hash !== change.hash,
      error: entry.wanted === change.hash ? (entry.error ?? null) : null,
      retry: store === null ? nothing : () => store.again(file),
    };
  }, [file, store, entry]);
}

const subscribeToNone = (): (() => void) => nothing;
