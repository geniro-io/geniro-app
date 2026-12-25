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
  /** Pictures a reload could not bring back, since they were too large to store. */
  lostImages?: number;
}

/** The words a dropped message put back into its box, and the messages they were. */
export interface RestoredUnsent {
  text: string;
  deliveryIds: string[];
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
}

const DRAFTS_KEY = 'geniro.composerDrafts';
const RESTORED_KEY = 'geniro.composerRestored';
const ATTEMPTS_KEY = 'geniro.composerAttempts';
const KEPT_KEY = 'geniro.composerKept';
const IMAGES_PREFIX = 'composer:';

interface StoredDraft {
  text: string;
  imageCount: number;
}

const isStoredDraft = (value: unknown): value is StoredDraft => {
  const draft = value as Partial<StoredDraft> | null;
  return typeof draft?.text === 'string' && Number.isInteger(draft.imageCount);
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
    for (const [box, { text, imageCount }] of Object.entries(stored)) {
      const images =
        imageCount === 0 ? [] : readDraftImages(imagesKeyOf(scope, box));
      this.pictures.set(box, images);
      super.set(box, {
        text,
        images,
        lostImages: imageCount - images.length,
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
    super.set(box, draft);
    const kept = writeBox(scoped(DRAFTS_KEY, this.scope), box, isStoredDraft, {
      text: draft.text,
      imageCount: draft.images.length,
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
  };
}

/** Drop a deleted thread's stored boxes, whichever surface held them. */
export function forgetStoredComposerDrafts(runId: string): void {
  const keys = Array.from({ length: localStorage.length }, (_, index) =>
    localStorage.key(index),
  ).filter((key): key is string =>
    [DRAFTS_KEY, RESTORED_KEY, ATTEMPTS_KEY].some(
      (base) => key === base || key?.startsWith(`${base}:`) === true,
    ),
  );
  for (const key of keys) {
    writeBox(
      key,
      runId,
      (value): value is unknown => value !== undefined,
      null,
    );
  }
  forgetDraftImages(
    (key) => key.startsWith(IMAGES_PREFIX) && key.endsWith(`:${runId}`),
  );
}
