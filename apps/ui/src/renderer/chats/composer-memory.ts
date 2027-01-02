import type { DaemonClient } from '../daemon-client';
import {
  type ComposerDraftStore,
  createComposerDraftStore,
} from './composer-draft-store';
import type { SentDraft } from './send-attempts';

/** Answers whether the box was on its screen, and so was cleared there. */
export type SentListener = (
  box: string,
  sent: Pick<SentDraft, 'typed' | 'sentKeys'>,
) => boolean;

/** What a conversation's composer holds beyond the screen instance that draws it. */
export interface ComposerMemory extends ComposerDraftStore {
  /** Told when a send pressed in an earlier instance of this surface lands. */
  sent: Set<SentListener>;
}

const kept = new WeakMap<DaemonClient, Map<string, ComposerMemory>>();

function createComposerMemory(scope: string | null): ComposerMemory {
  return { ...createComposerDraftStore(scope), sent: new Set() };
}

/**
 * A hosted conversation is unmounted when its surface closes while a send of its
 * own may still be out, so both instances of a surface share one memory for as
 * long as the app is connected. A reload reads it back from storage.
 */
export function composerMemoryOf(
  client: DaemonClient,
  scope: string | null,
): ComposerMemory {
  if (scope === null) {
    return createComposerMemory(null);
  }
  const scopes = kept.get(client) ?? new Map<string, ComposerMemory>();
  kept.set(client, scopes);
  const memory = scopes.get(scope) ?? createComposerMemory(scope);
  scopes.set(scope, memory);
  return memory;
}
