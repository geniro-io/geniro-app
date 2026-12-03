import { HOST_DELETE_LABEL_INSTRUCTIONS_TOOL } from '../../../agents/chat.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { deleteLabelInstructionsInstructions } from './delete-label-instructions.instructions';
import {
  type DeleteLabelInstructionsQuery,
  readDeleteLabelInstructionsArgs,
} from './delete-label-instructions.reader';
import { deleteLabelInstructionsSchema } from './delete-label-instructions.schema';

export class DeleteLabelInstructionsTool extends ResourceCardTool<DeleteLabelInstructionsQuery> {
  readonly name = HOST_DELETE_LABEL_INSTRUCTIONS_TOOL;

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<DeleteLabelInstructionsQuery> {
    return readDeleteLabelInstructionsArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return deleteLabelInstructionsInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return deleteLabelInstructionsSchema();
  }
}
