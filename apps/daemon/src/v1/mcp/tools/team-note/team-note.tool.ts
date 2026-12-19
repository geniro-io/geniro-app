import { HOST_TEAM_NOTE_TOOL } from '../../../agents/chat.types';
import type { TeamNoteBroker } from '../../../agents/services/team-note.broker';
import { rowOriginOf } from '../../../agents/utils/row-origin';
import type {
  McpCallContext,
  McpListContext,
  McpToolIndexHint,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { teamNoteInstructions } from './team-note.instructions';
import { readTeamNote, teamNoteResultText } from './team-note.reader';
import { teamNoteIndexHint, teamNoteSchema } from './team-note.schema';

/** `team_note` — write a note every agent of this team run can read. */
export class TeamNoteTool extends BaseMcpTool {
  readonly name = HOST_TEAM_NOTE_TOOL;

  constructor(private readonly notes: TeamNoteBroker) {
    super();
  }

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.notes.canUse(runId, memberId);
  }

  protected instructions(): string {
    return teamNoteInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return teamNoteSchema();
  }

  protected catalogHint(): McpToolIndexHint {
    return teamNoteIndexHint();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, memberId, caller } = context;
    const input = readTeamNote(args);
    if ('error' in input) {
      return this.invalidArgs(input.error);
    }
    const outcome = await this.notes.write(
      runId,
      memberId,
      caller,
      input,
      rowOriginOf(context),
    );
    return outcome.status === 'refused'
      ? this.invalidArgs(outcome.reason)
      : this.answerTo(outcome, teamNoteResultText(outcome));
  }
}
