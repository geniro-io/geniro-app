import { HOST_KNOWLEDGE_READ_TOOL } from '../../../agents/chat.types';
import type { KnowledgeCallScope } from '../../../knowledge/knowledge.types';
import type { RunPlace } from '../../../projects/projects.types';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { knowledgeFence, KnowledgeMcpTool } from '../knowledge-mcp-tool';
import { knowledgeReadInstructions } from './knowledge-read.instructions';
import {
  knowledgeArchivedText,
  knowledgeHistoryText,
  knowledgeMissingText,
  knowledgeMovedText,
  knowledgeNoVersionText,
  knowledgeReadResultText,
  knowledgeVersionText,
  readKnowledgeReadArgs,
} from './knowledge-read.reader';
import { knowledgeReadSchema } from './knowledge-read.schema';

/** `knowledge_read` — one document by handle, a page at a time. */
export class KnowledgeReadTool extends KnowledgeMcpTool {
  readonly name = HOST_KNOWLEDGE_READ_TOOL;

  protected ownInstructions(): string {
    return knowledgeReadInstructions();
  }

  protected ownSchema(): Record<string, unknown> {
    return knowledgeReadSchema();
  }

  protected async answer(
    args: Record<string, unknown>,
    { place, elsewhere }: KnowledgeCallScope,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readKnowledgeReadArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const { handle, history, version, offset, archived } = read.query;
    if (history === true || version !== undefined) {
      return this.earlier(
        place,
        handle,
        history === true ? null : (version ?? null),
        archived === true ? 'archived' : 'active',
        offset,
        elsewhere === true,
        context,
      );
    }
    const knowledge = this.knowledgeOf(context);
    const found = await knowledge.read(place, handle);
    if (found.kind === 'missing') {
      const archived = await knowledge.reachable(place, handle, 'archived');
      if (archived !== null) {
        return this.masked(knowledgeArchivedText(archived), true);
      }
      const moved = await knowledge.movedTo(place, handle);
      if (moved !== null) {
        return this.masked(knowledgeMovedText(handle, moved));
      }
      return this.masked(
        knowledgeMissingText(
          read.query.handle,
          found.similar,
          elsewhere === true ? null : this.nameablePlaces(context),
        ),
        true,
      );
    }
    return this.masked(
      knowledgeReadResultText(
        found.document,
        read.query,
        knowledgeFence(),
        elsewhere === true,
      ),
    );
  }

  /** A document's versions (`rev` null), or one earlier version's text. */
  private async earlier(
    place: RunPlace,
    handle: string,
    rev: number | null,
    status: 'active' | 'archived',
    offset: number,
    elsewhere: boolean,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const knowledge = this.knowledgeOf(context);
    const missing = async () =>
      this.masked(
        knowledgeMissingText(
          handle,
          [],
          elsewhere ? null : this.nameablePlaces(context),
        ),
        true,
      );
    if (rev === null) {
      const history = await knowledge.historyOf(place, handle, status);
      return history === null
        ? missing()
        : this.masked(
            knowledgeHistoryText(history.document, history.revisions),
          );
    }
    const found = await knowledge.versionOf(place, handle, rev, status);
    if (found === null) {
      return (await knowledge.reachable(place, handle, status)) === null
        ? missing()
        : this.masked(knowledgeNoVersionText(handle, rev), true);
    }
    return this.masked(
      knowledgeVersionText(
        found.document,
        rev,
        found.version,
        knowledgeFence(),
        offset,
      ),
    );
  }
}
