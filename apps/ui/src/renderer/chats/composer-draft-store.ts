import { readRunRecords, writeRunRecords } from '../command-center/run-records';
import {
  forgetDraftImages,
  readDraftImages,
  writeDraftImages,
} from './draft-images';
import {
  createSendAttempts,
  type HeldAttempt,
  type SendAttempts,
} from './send-attempts';
import type { NewChatPlace, UnsentReason } from './unsent-messages';
import type { StagedAttachment } from './use-attachments';

/** The unsent message a box holds. */
export interface ParkedDraft {
  text: string;
  images: StagedAttachment[];
  /**
   * Files of this Mac the user attached, by the path that stands for each in the
   * text. Left out, the box keeps those it has; one whose path is gone from the
   * text is attached no more, and typing the path attaches nothing.
   */
  files?: readonly string[];
  /** Pictures a reload could not bring back, since they were too large to store. */
  lostImages?: number;
  /** The id of the refused message whose text the box took back. */
  took?: string;
}

/** The words a dropped message put back into its box, and the messages they were. */
export interface RestoredUnsent {
  text: string;
  deliveryIds: string[];
}

/** The project chosen for the unsent new chat, and the folder it stood with. */
export interface NewChatProject {
  projectId: string | null;
  source: 'config' | 'manual';
  folder: string | null;
}

/** Where a new chat kept out of the new-chat box was to start, and why it did not. */
export interface KeptApart {
  place: NewChatPlace;
  reason: UnsentReason | null;
}

export interface ComposerDraftStore {
  drafts: Map<string, ParkedDraft>;
  restored: Map<string, RestoredUnsent>;
  sendAttempts: SendAttempts;
  /** Whether the box's draft could not be written, so a reload would lose it. */
  unsaved: (box: string) => boolean;
  /** A deleted thread's box takes nothing more. */
  forget: (runId: string) => void;
  /** The boxes holding a new chat's message apart; each goes with its draft. */
  keptApart: () => [string, KeptApart][];
  keepApart: (box: string, kept: KeptApart) => void;
  /** Null where the unsent chat's project is the folder's own. */
  project: () => NewChatProject | null;
  keepProject: (project: NewChatProject | null) => void;
  /** The prompt a saved configuration last put into the new-chat box, or null. */
  inserted: () => string | null;
  keepInserted: (text: string | null) => void;
  /** The new chat's worker as picked by hand or by a configuration; while set, no project's default takes its place. */
  picked: () => string | null;
  keepPicked: (target: string | null) => void;
}

const DRAFTS_KEY = 'geniro.composerDrafts';
const RESTORED_KEY = 'geniro.composerRestored';
const ATTEMPTS_KEY = 'geniro.composerAttempts';
const KEPT_KEY = 'geniro.composerKept';
const PROJECT_KEY = 'geniro.composerProject';
const PROJECT_BOX = 'new-chat';
const INSERTED_KEY = 'geniro.composerInserted';
const PICKED_KEY = 'geniro.composerPicked';
const IMAGES_PREFIX = 'composer:';

export const lostPicturesNotice = (count: number): string =>
  count === 1
    ? 'A picture was too large to keep through the reload. Attach it again.'
    : `${count} pictures were too large to keep through the reload. Attach them again.`;

interface StoredDraft {
  text: string;
  imageCount: number;
  took?: string;
  files?: readonly string[];
}

const isStoredDraft = (value: unknown): value is StoredDraft => {
  const draft = value as Partial<StoredDraft> | null;
  return (
    typeof draft?.text === 'string' &&
    Number.isInteger(draft.imageCount) &&
    (draft.files === undefined || isTexts(draft.files))
  );
};

const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string');

const isRestored = (value: unknown): value is RestoredUnsent => {
  const restored = value as Partial<RestoredUnsent> | null;
  return typeof restored?.text === 'string' && isTexts(restored.deliveryIds);
};

const isAttempt = (value: unknown): value is HeldAttempt => {
  const attempt = value as Partial<HeldAttempt> | null;
  return (
    [
      attempt?.id,
      attempt?.pressedAt,
      attempt?.typed,
      attempt?.text,
      attempt?.content,
    ].every((field) => typeof field === 'string') &&
    isTexts(attempt?.sentKeys) &&
    typeof attempt?.presses === 'number'
  );
};

const isKeptApart = (value: unknown): value is KeptApart => {
  const kept = value as Partial<KeptApart> | null;
  return (
    typeof kept?.place?.setup?.cwd === 'string' && kept.reason !== undefined
  );
};

const isText = (value: unknown): value is string => typeof value === 'string';

const isNewChatProject = (value: unknown): value is NewChatProject => {
  const project = value as Partial<NewChatProject> | null;
  return (
    project?.projectId !== undefined &&
    (project.source === 'config' || project.source === 'manual')
  );
};

/** Each surface keeps its boxes under its own keys, as its queue is. */
const scoped = (key: string, scope: string | null): string =>
  scope === null ? key : `${key}:${scope}`;

const imagesKeyOf = (scope: string | null, box: string): string =>
  `${IMAGES_PREFIX}${scope ?? ''}:${box}`;

/** False when the browser would not keep it. */
function writeBox<T>(
  key: string,
  box: string,
  isRecord: (value: unknown) => value is T,
  value: T | null,
): boolean {
  const records = readRunRecords(key, isRecord);
  const { [box]: _gone, ...rest } = records;
  if (value !== null) {
    return writeRunRecords(key, { ...rest, [box]: value });
  }
  if (!(box in records)) {
    return true;
  }
  if (Object.keys(rest).length === 0) {
    localStorage.removeItem(key);
    return true;
  }
  return writeRunRecords(key, rest);
}

class StoredDrafts extends Map<string, ParkedDraft> {
  readonly dead = new Set<string>();
  readonly unsaved = new Set<string>();
  private readonly pictures = new Map<string, readonly StagedAttachment[]>();

  constructor(private readonly scope: string | null) {
    super();
    const stored = readRunRecords(scoped(DRAFTS_KEY, scope), isStoredDraft);
    for (const [box, { text, imageCount, took, files }] of Object.entries(
      stored,
    )) {
      const images =
        imageCount === 0 ? [] : readDraftImages(imagesKeyOf(scope, box));
      this.pictures.set(box, images);
      super.set(box, {
        text,
        images,
        lostImages: imageCount - images.length,
        ...(took === undefined ? {} : { took }),
        ...(files === undefined ? {} : { files }),
      });
    }
  }

  override set(box: string, draft: ParkedDraft): this {
    if (this.dead.has(box)) {
      return this;
    }
    if (draft.text === '' && draft.images.length === 0) {
      this.delete(box);
      return this;
    }
    const files = [
      ...new Set(draft.files ?? this.get(box)?.files ?? []),
    ].filter((path) => draft.text.includes(path));
    super.set(box, { ...draft, files });
    const kept = writeBox(scoped(DRAFTS_KEY, this.scope), box, isStoredDraft, {
      text: draft.text,
      imageCount: draft.images.length,
      ...(draft.took === undefined ? {} : { took: draft.took }),
      ...(files.length === 0 ? {} : { files }),
    });
    if (kept) {
      this.unsaved.delete(box);
    } else {
      this.unsaved.add(box);
    }
    this.keepPictures(box, draft.images);
    return this;
  }

  override delete(box: string): boolean {
    this.unsaved.delete(box);
    writeBox(scoped(DRAFTS_KEY, this.scope), box, isStoredDraft, null);
    writeBox(scoped(KEPT_KEY, this.scope), box, isKeptApart, null);
    this.keepPictures(box, []);
    return super.delete(box);
  }

  /** Written only when they change: a keystroke must not rewrite them. */
  private keepPictures(box: string, images: readonly StagedAttachment[]): void {
    const written = this.pictures.get(box) ?? [];
    const same =
      written.length === images.length &&
      images.every((image, index) => written[index] === image);
    if (same) {
      return;
    }
    this.pictures.set(box, images);
    writeDraftImages(imagesKeyOf(this.scope, box), images);
  }
}

class StoredRestored extends Map<string, RestoredUnsent> {
  constructor(
    private readonly key: string,
    private readonly dead: ReadonlySet<string>,
  ) {
    super();
    for (const [box, value] of Object.entries(
      readRunRecords(key, isRestored),
    )) {
      super.set(box, value);
    }
  }

  override set(box: string, value: RestoredUnsent): this {
    if (!this.dead.has(box)) {
      super.set(box, value);
      writeBox(this.key, box, isRestored, value);
    }
    return this;
  }

  override delete(box: string): boolean {
    writeBox(this.key, box, isRestored, null);
    return super.delete(box);
  }
}

/**
 * What a surface's composers hold, kept in the browser's storage: a draft goes
 * only where its box is cleared, so a reload never costs what was not sent.
 */
export function createComposerDraftStore(
  scope: string | null,
): ComposerDraftStore {
  const drafts = new StoredDrafts(scope);
  const attemptsKey = scoped(ATTEMPTS_KEY, scope);
  const restored = new StoredRestored(scoped(RESTORED_KEY, scope), drafts.dead);
  const sendAttempts = createSendAttempts({
    read: () => Object.entries(readRunRecords(attemptsKey, isAttempt)),
    write: (box, attempt) => {
      if (attempt === null || !drafts.dead.has(box)) {
        writeBox(attemptsKey, box, isAttempt, attempt);
      }
    },
  });
  return {
    drafts,
    restored,
    sendAttempts,
    unsaved: (box) => drafts.unsaved.has(box),
    forget: (runId) => {
      drafts.dead.add(runId);
      drafts.delete(runId);
      restored.delete(runId);
      sendAttempts.settle(runId);
    },
    keptApart: () =>
      Object.entries(
        readRunRecords(scoped(KEPT_KEY, scope), isKeptApart),
      ).filter(([box]) => drafts.has(box)),
    keepApart: (box, kept) => {
      if (drafts.has(box)) {
        writeBox(scoped(KEPT_KEY, scope), box, isKeptApart, kept);
      }
    },
    project: () =>
      readRunRecords(scoped(PROJECT_KEY, scope), isNewChatProject)[
        PROJECT_BOX
      ] ?? null,
    keepProject: (project) => {
      writeBox(
        scoped(PROJECT_KEY, scope),
        PROJECT_BOX,
        isNewChatProject,
        project,
      );
    },
    inserted: () =>
      readRunRecords(scoped(INSERTED_KEY, scope), isText)[PROJECT_BOX] ?? null,
    keepInserted: (text) => {
      writeBox(scoped(INSERTED_KEY, scope), PROJECT_BOX, isText, text);
    },
    picked: () =>
      readRunRecords(scoped(PICKED_KEY, scope), isText)[PROJECT_BOX] ?? null,
    keepPicked: (target) => {
      writeBox(scoped(PICKED_KEY, scope), PROJECT_BOX, isText, target);
    },
  };
}

/**
 * Moves what the surfaces whose scope starts with `prefix` hold into the chat
 * screen's own boxes, behind what a box there already holds. A box stays where
 * it was when the device would not keep it.
 */
export function moveStoredComposerDrafts(prefix: string): void {
  const into = createComposerDraftStore(null);
  const keys = Array.from({ length: localStorage.length }, (_, index) =>
    localStorage.key(index),
  );
  for (const key of keys) {
    if (key?.startsWith(`${DRAFTS_KEY}:${prefix}`) !== true) {
      continue;
    }
    const scope = key.slice(DRAFTS_KEY.length + 1);
    const from = createComposerDraftStore(scope);
    const attempts = readRunRecords(scoped(ATTEMPTS_KEY, scope), isAttempt);
    for (const [box, draft] of [...from.drafts]) {
      const held = into.drafts.get(box);
      const pictures = imagesKeyOf(scope, box);
      // Freed first: both copies together could push another draft's pictures out.
      writeDraftImages(pictures, []);
      into.drafts.set(box, {
        ...(held ?? draft),
        text: [held?.text ?? '', draft.text]
          .filter((text) => text.trim() !== '')
          .join('\n\n'),
        images: [...(held?.images ?? []), ...draft.images],
        files: [...(held?.files ?? []), ...(draft.files ?? [])],
      });
      if (into.unsaved(box)) {
        writeDraftImages(pictures, draft.images);
        continue;
      }
      const attempt = attempts[box];
      const restored = from.restored.get(box);
      if (held === undefined) {
        if (attempt !== undefined) {
          writeBox(ATTEMPTS_KEY, box, isAttempt, attempt);
        }
        if (restored !== undefined) {
          into.restored.set(box, restored);
        }
      }
      from.forget(box);
    }
  }
}

/** Drop a deleted thread's stored boxes, whichever surface held them: its own, and those under it (`<runId>:<call>`). */
export function forgetStoredComposerDrafts(runId: string): void {
  const isOfRun = (box: string): boolean =>
    box === runId || box.startsWith(`${runId}:`);
  const keys = Array.from({ length: localStorage.length }, (_, index) =>
    localStorage.key(index),
  ).filter((key): key is string =>
    [DRAFTS_KEY, RESTORED_KEY, ATTEMPTS_KEY].some(
      (base) => key === base || key?.startsWith(`${base}:`) === true,
    ),
  );
  const anything = (value: unknown): value is unknown => value !== undefined;
  for (const key of keys) {
    for (const box of Object.keys(readRunRecords(key, anything)).filter(
      isOfRun,
    )) {
      writeBox(key, box, anything, null);
    }
  }
  forgetDraftImages(
    (key) =>
      key.startsWith(IMAGES_PREFIX) &&
      (key.endsWith(`:${runId}`) || key.includes(`:${runId}:`)),
  );
}
