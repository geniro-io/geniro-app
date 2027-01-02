import { HOST_KNOWLEDGE_SEARCH_TOOL } from '../../../agents/chat.types';
import type { KnowledgeCallScope } from '../../../knowledge/knowledge.types';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { KnowledgeMcpTool, knowledgePlacesLine } from '../knowledge-mcp-tool';
import { knowledgeSearchInstructions } from './knowledge-search.instructions';
import {
  knowledgeSearchResultText,
  readKnowledgeSearchArgs,
} from './knowledge-search.reader';
import { knowledgeSearchSchema } from './knowledge-search.schema';

/** `knowledge_search` — the documents a run sees, by query or all of them. */
export class KnowledgeSearchTool extends KnowledgeMcpTool {
  readonly name = HOST_KNOWLEDGE_SEARCH_TOOL;

  protected ownInstructions(): string {
    return knowledgeSearchInstructions();
  }

  protected ownSchema(): Record<string, unknown> {
    return knowledgeSearchSchema();
  }

  protected async answer(
    args: Record<string, unknown>,
    { place, elsewhere }: KnowledgeCallScope,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readKnowledgeSearchArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const knowledge = this.knowledgeOf(context);
    const found = await knowledge.search(
      place,
      read.query.query,
      read.query.limit,
      read.query.status,
    );
    return this.masked(
      knowledgeSearchResultText(
        found,
        read.query.query,
        [
          ...(elsewhere ? [knowledgePlacesLine(place)] : []),
          ...(read.query.query ? [knowledge.meaningNote()] : []),
        ].filter((note) => note !== null),
        read.query.status,
      ),
    );
  }
}
