import { HOST_KNOWLEDGE_SAVE_TOOL } from '../../../agents/chat.types';
import {
  BEFORE_WRITING,
  PLACEMENT,
} from '../../../agents/utils/instruction-policy';

/** What a model reads about `memory_save`. */
export function memorySaveInstructions(): string {
  return (
    'Save one durable fact or update an existing entry. ' +
    PLACEMENT.memory +
    ' New entries default to the project, then the team, then Global when neither exists. Updates keep the existing scope. ' +
    BEFORE_WRITING +
    ' ' +
    'Search with memory_search first: when an entry already ' +
    'covers it, update that entry (its id and the rev you read) rather than adding another; a save ' +
    'that looks like an existing entry is refused and names it. Do NOT save credentials, tokens or ' +
    'anything secret; progress reports or what you are doing right now; anything the code, the ' +
    `repository's AGENTS.md or the task already says; guesses you have not verified; or a long guide, which is a knowledge document (${HOST_KNOWLEDGE_SAVE_TOOL}). When the ` +
    'user reviews agent writes, a new entry waits for that review before any agent sees it, and ' +
    'updating an existing entry is refused — tell the user what should change instead.'
  );
}
