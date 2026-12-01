import { HOST_SAVE_LABEL_INSTRUCTIONS_TOOL } from '../../../agents/chat.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { saveLabelInstructionsInstructions } from './save-label-instructions.instructions';
import {
  readSaveLabelInstructionsArgs,
  type SaveLabelInstructionsQuery,
} from './save-label-instructions.reader';
import { saveLabelInstructionsSchema } from './save-label-instructions.schema';

export class SaveLabelInstructionsTool extends ResourceCardTool<SaveLabelInstructionsQuery> {
  readonly name = HOST_SAVE_LABEL_INSTRUCTIONS_TOOL;

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<SaveLabelInstructionsQuery> {
    return readSaveLabelInstructionsArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return saveLabelInstructionsInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return saveLabelInstructionsSchema();
  }
}
