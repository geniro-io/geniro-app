import { Injectable } from '@nestjs/common';

import type { AgentKind } from '../../runs/runs.types';
import type {
  AgentCommandOptions,
  AgentModelParameterListing,
} from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import type { AgentModelParameterListingWire } from '../chat.types';
import { volatile, type VolatileAnswer } from '../utils/model-vocabulary-cache';
import { ModelVocabularyService } from './model-vocabulary.service';

/**
 * Every setting of ONE model that geniro has no dedicated control for.
 *
 * The third of three listings over one question — "what can this model be run
 * with" — and the only one that does not know its own answer in advance. The
 * effort and context services each ask the adapter for one axis they were
 * written knowing about; this one asks for whatever is left, so a parameter the
 * CLI adds next month reaches the user without a change here. What that left is
 * belongs entirely to `AgentAdapter.listModelParameters`.
 *
 * An EMPTY list is a real answer and arrives with the sentence saying which
 * case it is — this model has nothing further, or the CLI could not be asked.
 * Unlike the two beside it there is no control to hang that sentence on: with
 * no parameters there is nothing to draw, so the reason is for the log and for
 * a caller that wants to explain itself.
 */
@Injectable()
export class ModelParametersService extends ModelVocabularyService<AgentModelParameterListing> {
  protected readonly noun = 'model parameters';

  /** The wire shape — the listing plus nothing this route does not answer. */
  async listWire(
    kind: AgentKind,
    model: string | null = null,
    configDir: string | null = null,
  ): Promise<AgentModelParameterListingWire> {
    const listing = await this.list(kind, model, configDir);
    return {
      parameters: listing.parameters,
      unavailableReason: listing.unavailableReason,
    };
  }

  protected async ask(
    adapter: AgentAdapter,
    model: string | null,
    options: AgentCommandOptions,
  ): Promise<
    AgentModelParameterListing | VolatileAnswer<AgentModelParameterListing>
  > {
    const listing = await adapter.listModelParameters(model, options);
    // Nothing was learned from an ask that failed; the next one asks again.
    return listing.exact || listing.parameters.length > 0
      ? listing
      : volatile(listing);
  }

  protected standIn(
    _adapter: AgentAdapter,
    kind: AgentKind,
  ): AgentModelParameterListing {
    return {
      parameters: [],
      unavailableReason: `${kind} could not be asked which settings this model offers`,
      exact: false,
    };
  }
}
