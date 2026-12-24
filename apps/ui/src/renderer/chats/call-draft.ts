import { createLiveValue, type LiveValue } from '../components/live-value';
import { type ComposerText, createComposerText } from './composer-text';
import type { StagedAttachment } from './use-attachments';
import type { CallQueueState } from './use-call-message-queues';

/** What the user has written to one call's callee and not sent yet. */
export interface CallDraft {
  text: ComposerText;
  images: LiveValue<StagedAttachment[]>;
  /** The refused message the field already took back, so it is put there once. */
  took: CallQueueState['returned'];
}

const drafts = new Map<string, Map<string, CallDraft>>();

export function createCallDraft(): CallDraft {
  return {
    text: createComposerText(),
    images: createLiveValue<StagedAttachment[]>([]),
    took: null,
  };
}

/** The call's one draft, held outside its row so folding the row or leaving the thread keeps it. */
export function callDraftOf(runId: string, blockId: string): CallDraft {
  const ofRun = drafts.get(runId) ?? new Map<string, CallDraft>();
  drafts.set(runId, ofRun);
  const draft = ofRun.get(blockId) ?? createCallDraft();
  ofRun.set(blockId, draft);
  return draft;
}

export function forgetCallDrafts(runId: string): void {
  drafts.delete(runId);
}
