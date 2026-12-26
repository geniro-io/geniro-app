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

  get config(): SuggestedRepliesConfig {
    return this.current;
  }

  /** Told each time the settings arrive. */
  onChanged(listener: () => void): void {
    this.listeners.add(listener);
  }

  set(config: SuggestedRepliesConfig): SuggestedRepliesConfig {
    this.current = config;
    for (const listener of this.listeners) {
      listener();
    }
    return config;
  }
}
