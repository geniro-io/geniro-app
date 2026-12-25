import type { DaemonClient } from '../daemon-client';
import {
  createSendAttempts,
  type SendAttempts,
  type SentDraft,
} from './send-attempts';
import type { StagedAttachment } from './use-attachments';

export interface ParkedDraft {
  text: string;
  images: StagedAttachment[];
}

export type SentListener = (
  box: string,
  sent: Pick<SentDraft, 'typed' | 'sentKeys'>,
) => void;

/** What a conversation's composer holds beyond the screen instance that draws it. */
export interface ComposerMemory {
  drafts: Map<string, ParkedDraft>;
  sendAttempts: SendAttempts;
  /** Told when a send pressed in an earlier instance of this surface lands. */
  sent: Set<SentListener>;
}

const kept = new WeakMap<DaemonClient, Map<string, ComposerMemory>>();

function createComposerMemory(): ComposerMemory {
  return {
    drafts: new Map(),
    sendAttempts: createSendAttempts(),
    sent: new Set(),
  };
}

/**
 * A hosted conversation is unmounted when its surface closes, so what its
 * composer holds is kept per surface for as long as the app is connected.
 */
export function composerMemoryOf(
  client: DaemonClient,
  scope: string | null,
): ComposerMemory {
  if (scope === null) {
    return createComposerMemory();
  }
  const scopes = kept.get(client) ?? new Map<string, ComposerMemory>();
  kept.set(client, scopes);
  const memory = scopes.get(scope) ?? createComposerMemory();
  scopes.set(scope, memory);
  return memory;
}
