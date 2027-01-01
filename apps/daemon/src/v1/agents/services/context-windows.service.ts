import { Injectable } from '@nestjs/common';

import type { AgentKind } from '../../runs/runs.types';
import type {
  AgentCommandOptions,
  AgentContextWindowListing,
} from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import type { AgentContextWindowListingWire } from '../chat.types';
import { ModelVocabularyService } from './model-vocabulary.service';

/**
 * Which context-window sizes ONE MODEL of a CLI can be run at.
 *
 * Nothing here knows what a window size is called or which CLI offers the axis
 * — that is `AgentAdapter.listModelContextWindows`.
 *
 * **It is per MODEL, necessarily.** Probed 2026-08-21 across every model a
 * cursor account offers: twelve of thirty-four carry the setting, and their
 * vocabularies differ — `300k|1m`, `272k|1m`, `200k|1m` — while the rest have
 * no such axis at all. So there is no CLI-wide list to serve, and unlike the
 * effort listing there is no superset to fall back on either: a window size
 * means nothing apart from the model it belongs to.
 *
 * An EMPTY list is a real answer, not a failure, and always arrives with the
 * sentence saying which of the three cases it is — this model has one fixed
 * window, this CLI has no such control, or the CLI could not be asked.
 */
@Injectable()
export class ContextWindowsService extends ModelVocabularyService<AgentContextWindowListing> {
  protected readonly noun = 'context windows';

  /** The wire shape — the listing plus nothing this route does not answer. */
  async listWire(
    kind: AgentKind,
    model: string | null = null,
    configDir: string | null = null,
  ): Promise<AgentContextWindowListingWire> {
    const listing = await this.list(kind, model, configDir);
    return {
      windows: listing.windows,
      unavailableReason: listing.unavailableReason,
      unavailableKind: listing.unavailableKind,
    };
  }

  protected ask(
    adapter: AgentAdapter,
    model: string | null,
    options: AgentCommandOptions,
  ): Promise<AgentContextWindowListing> {
    return adapter.listModelContextWindows(model, options);
  }

  protected standIn(
    adapter: AgentAdapter,
    kind: AgentKind,
  ): AgentContextWindowListing {
    return {
      windows: [],
      unavailableReason:
        adapter.getConfig().contextWindowsUnavailableReason ??
        `${kind} could not be asked which context windows this model offers`,
      unavailableKind: 'unreadable',
      exact: false,
    };
  }
}
