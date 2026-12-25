import { createLiveValue, type LiveValue } from '../components/live-value';
import {
  type ComposerDraftStore,
  createComposerDraftStore,
} from './composer-draft-store';
import { type ComposerText, createComposerText } from './composer-text';
import type { StagedAttachment } from './use-attachments';

/** What the user has written to one call's callee and not sent yet. */
export interface CallDraft {
  text: ComposerText;
  images: LiveValue<StagedAttachment[]>;
  /** The id of the refused message the field already took back, so it is put there once. */
  took: string | null;
  /** Pictures a reload could not bring back and the field has not yet said so of. */
  lostImages: number;
}

const drafts = new Map<string, Map<string, CallDraft>>();
let store: ComposerDraftStore | null = null;

const stored = (): ComposerDraftStore =>
  (store ??= createComposerDraftStore('calls'));

export function createCallDraft(): CallDraft {
  return {
    text: createComposerText(),
    images: createLiveValue<StagedAttachment[]>([]),
    took: null,
    lostImages: 0,
  };
}

/** The call's one draft, held outside its row so folding the row, leaving the thread or a reload keeps it. */
export function callDraftOf(runId: string, blockId: string): CallDraft {
  const ofRun = drafts.get(runId) ?? new Map<string, CallDraft>();
  drafts.set(runId, ofRun);
  const known = ofRun.get(blockId);
  if (known !== undefined) {
    return known;
  }
  const draft = createCallDraft();
  const box = `${runId}:${blockId}`;
  const kept = stored().drafts.get(box);
  if (kept !== undefined) {
    draft.text.set(kept.text);
    draft.images.set(kept.images);
    draft.took = kept.took ?? null;
    draft.lostImages = kept.lostImages ?? 0;
  }
  ofRun.set(blockId, draft);
  const keep = (): void => {
    // A deleted thread's draft takes nothing more.
    if (drafts.get(runId)?.get(blockId) === draft) {
      stored().drafts.set(box, {
        text: draft.text.get(),
        images: draft.images.get(),
        ...(draft.took === null ? {} : { took: draft.took }),
      });
    }
  };
  draft.text.subscribe(keep);
  draft.images.subscribe(keep);
  return draft;
}

export function forgetCallDrafts(runId: string): void {
  drafts.delete(runId);
}

/** Drops what is held in memory, as a reload does. */
export function dropCallDrafts(): void {
  drafts.clear();
  store = null;
}
