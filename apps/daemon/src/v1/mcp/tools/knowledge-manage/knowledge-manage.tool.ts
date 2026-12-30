import { HOST_KNOWLEDGE_MANAGE_TOOL } from '../../../agents/chat.types';
import type { ResourceCardBroker } from '../../../agents/services/resource-card.broker';
import type { ResourceCardService } from '../../../agents/services/resource-card.service';
import type { KnowledgeManageArgs } from '../../../knowledge/knowledge.types';
import type { KnowledgeService } from '../../../knowledge/services/knowledge.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolIndexHint,
  ToolArgs,
} from '../../mcp.types';
import {
  knowledgeNameablePlaces,
  type KnowledgeToolGates,
} from '../knowledge-mcp-tool';
import { ResourceCardTool } from '../resource-card-tool';
import { knowledgeManageInstructions } from './knowledge-manage.instructions';
import { readKnowledgeManageArgs } from './knowledge-manage.reader';
import { knowledgeManageSchema } from './knowledge-manage.schema';

/**
 * `knowledge_manage` — a knowledge document's lifecycle steps, each behind
 * its card. The documents are the ones the call can see: the run's places,
 * or a place this chat may name; the write is `KnowledgeService.manage`,
 * reached only by the press. Unlisted while agents may only read.
 */
export class KnowledgeManageTool extends ResourceCardTool<KnowledgeManageArgs> {
  readonly name = HOST_KNOWLEDGE_MANAGE_TOOL;

  constructor(
    cards: ResourceCardBroker,
    resources: ResourceCardService,
    private readonly knowledge: KnowledgeService,
    private readonly gates: KnowledgeToolGates,
  ) {
    super(cards, resources);
  }

  protected override isOffered(context: McpListContext): boolean {
    return (
      this.knowledge.isOnFor(context.runId) &&
      this.knowledge.ofRun(context.runId).agentsMayWrite &&
      super.isOffered(context)
    );
  }

  protected override catalogHint(): McpToolIndexHint {
    return { input: 'input' };
  }

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<KnowledgeManageArgs> {
    return readKnowledgeManageArgs(args);
  }

  protected override async withCaller(
    query: KnowledgeManageArgs,
    context: McpCallContext,
  ): Promise<ToolArgs<KnowledgeManageArgs>> {
    const { project, team, ...rest } = query;
    const nameable = knowledgeNameablePlaces(this.gates, context);
    if (
      (project !== undefined && nameable !== 'any') ||
      (team !== undefined && nameable === null)
    ) {
      return {
        ok: false,
        error: `INVALID_ARGS: this chat cannot name ${project !== undefined ? 'a project' : 'a team'}; it acts on the documents of its own places.`,
      };
    }
    const knowledge = this.knowledge.ofRun(context.runId);
    const { place } = await knowledge.callScope(
      context.runId,
      context.memberId,
    );
    if (project === undefined && team === undefined) {
      return { ok: true, query: { ...rest, scope: place } };
    }
    const named = await knowledge.placeNamed({
      projectId: project ?? null,
      teamSlug: team ?? null,
    });
    return 'code' in named
      ? { ok: false, error: `${named.code}: ${named.reason}` }
      : { ok: true, query: { ...rest, scope: named } };
  }

  protected instructions(context: McpListContext): string {
    return knowledgeManageInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(context: McpListContext): Record<string, unknown> {
    return knowledgeManageSchema(knowledgeNameablePlaces(this.gates, context));
  }
}
