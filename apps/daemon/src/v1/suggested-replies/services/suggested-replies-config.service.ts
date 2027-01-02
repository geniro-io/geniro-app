import { Injectable } from '@nestjs/common';

import type { SuggestedRepliesConfig } from '../suggested-replies.types';

const NOT_PUSHED: SuggestedRepliesConfig = {
  enabled: false,
  writer: null,
  chosen: null,
};

/**
 * The suggested replies settings as Electron main last pushed them; off until
 * its first push, so nothing is spent before the user's own choice arrives.
 * Held in memory: main pushes again on every daemon start.
 */
@Injectable()
export class SuggestedRepliesConfigService {
  private current = NOT_PUSHED;
  private readonly listeners = new Set<() => void>();
  private homeOf: (runId: string) => SuggestedRepliesConfig | null = () => null;

  get config(): SuggestedRepliesConfig {
    return this.current;
  }

  /** Null until Electron main has said what the user chose. */
  get pushed(): SuggestedRepliesConfig | null {
    return this.current === NOT_PUSHED ? null : this.current;
  }

  /** A chat of a Mac goes by what that Mac chose. */
  useHomes(homeOf: (runId: string) => SuggestedRepliesConfig | null): void {
    this.homeOf = homeOf;
  }

  configFor(runId: string): SuggestedRepliesConfig {
    return this.homeOf(runId) ?? this.current;
  }

  /** Told each time the settings arrive. */
  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  set(config: SuggestedRepliesConfig): SuggestedRepliesConfig {
    this.current = config;
    for (const listener of this.listeners) {
      listener();
    }
    return config;
  }
}
