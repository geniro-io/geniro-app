import { HOST_DELETE_PROJECT_TOOL } from '../../../agents/chat.types';
import type { DeleteProjectArgs } from '../../../projects/projects.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { deleteProjectInstructions } from './delete-project.instructions';
import { readDeleteProjectArgs } from './delete-project.reader';
import { deleteProjectSchema } from './delete-project.schema';

/**
 * `delete_project` — a project removed through its card, which names what goes
 * with it. Its write is `ProjectsService.remove`, reached only by the press.
 */
export class DeleteProjectTool extends ResourceCardTool<DeleteProjectArgs> {
  readonly name = HOST_DELETE_PROJECT_TOOL;

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<DeleteProjectArgs> {
    return readDeleteProjectArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return deleteProjectInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return deleteProjectSchema();
  }
}
