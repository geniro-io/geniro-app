import { HOST_SAVE_PROJECT_TOOL } from '../../../agents/chat.types';
import type { SaveProjectArgs } from '../../../projects/projects.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { saveProjectInstructions } from './save-project.instructions';
import { readSaveProjectArgs } from './save-project.reader';
import { saveProjectSchema } from './save-project.schema';

/**
 * `save_project` — a project created or changed through its card. Its write is
 * `ProjectsService`'s, reached only by the press on the card.
 */
export class SaveProjectTool extends ResourceCardTool<SaveProjectArgs> {
  readonly name = HOST_SAVE_PROJECT_TOOL;

  protected readArgs(args: Record<string, unknown>): ToolArgs<SaveProjectArgs> {
    return readSaveProjectArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return saveProjectInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return saveProjectSchema();
  }
}
