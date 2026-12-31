import { HOST_RUN_TEAM_TOOL } from '../../../agents/chat.types';
import type { TeamProposalBroker } from '../../../agents/services/team-proposal.broker';
import { rowOriginOf } from '../../../agents/utils/row-origin';
import type { AgentStartsService } from '../../../teams/services/agent-starts.service';
import type { ChatTeamService } from '../../../teams/services/chat-team.service';
import type { TeamProposalService } from '../../../teams/services/team-proposal.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { runTeamInstructions } from './run-team.instructions';
import {
  agentStartResultText,
  readRunTeamChangeArgs,
  readRunTeamStartArgs,
  runTeamResultText,
  startsAgents,
} from './run-team.reader';
import { runTeamSchema } from './run-team.schema';

/**
 * `run_team` — an ordinary chat's agent hands parts of its work to other
 * agents, at once or behind one card (`AgentStartsService`); a team run's lead
 * changes its team for that run on a card. It does NOT wait for an answer: the
 * verdict arrives as the run's next message.
 */
export class RunTeamTool extends BaseMcpTool {
  readonly name = HOST_RUN_TEAM_TOOL;

  constructor(
    private readonly gate: TeamProposalBroker,
    private readonly proposals: TeamProposalService,
    private readonly chatTeams: ChatTeamService,
    private readonly starts: AgentStartsService,
  ) {
    super();
  }

  protected isOffered({
    runId,
    memberId,
    conversationId,
  }: McpListContext): boolean {
    return this.gate.runTeamFormOf(runId, memberId, conversationId) !== null;
  }

  protected instructions(): string {
    return runTeamInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return runTeamSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, memberId, conversationId } = context;
    const form = this.gate.runTeamFormOf(runId, memberId, conversationId);
    if (form === null) {
      return this.text(
        'Not started: agents are started from an ordinary chat, and changed only by the lead of a running team in its own conversation.',
        true,
      );
    }
    if (form === 'start') {
      return this.start(args, context);
    }
    if ('team' in args && (await this.starts.takesStarts(runId))) {
      return this.start(args, context);
    }
    const read = readRunTeamChangeArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const remark = await this.chatTeams.applyRemarkChange(runId, read.query);
    if (remark !== null && (remark.refused || remark.rest.length === 0)) {
      return this.text(remark.text, remark.refused);
    }
    if (
      remark === null &&
      startsAgents(args) &&
      (await this.starts.takesStarts(runId))
    ) {
      return this.start(args, context);
    }
    const query =
      remark === null ? read.query : { ...read.query, edits: remark.rest };
    const outcome = await this.proposals.proposeRunTeam(
      runId,
      () => this.chatTeams.prepareChange(runId, query),
      rowOriginOf(context),
    );
    const card = runTeamResultText(outcome);
    return this.answerTo(
      outcome,
      remark === null ? card : `${remark.text}\n${card}`,
      remark === null && outcome.status === 'refused',
    );
  }

  private async start(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readRunTeamStartArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const outcome = await this.starts.start(
      context.runId,
      read.query,
      rowOriginOf(context),
    );
    return this.answerTo(
      outcome,
      agentStartResultText(outcome),
      outcome.status === 'refused',
    );
  }
}
