import { HOST_NOTE_THREAD_TOOL } from '../../../agents/chat.types';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { CommandCenterMcpTool } from '../command-center-mcp-tool';
import { noteThreadInstructions } from './note-thread.instructions';
import { noteThreadResultText, readNoteThreadArgs } from './note-thread.reader';
import { noteThreadSchema } from './note-thread.schema';

export class NoteThreadTool extends CommandCenterMcpTool {
  readonly name = HOST_NOTE_THREAD_TOOL;

  protected instructions(): string {
    return noteThreadInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return noteThreadSchema();
  }

  protected run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    return this.ask(
      readNoteThreadArgs(args),
      (input) => this.ops.note(runId, input),
      (answer) => this.text(noteThreadResultText(answer)),
    );
  }
}
