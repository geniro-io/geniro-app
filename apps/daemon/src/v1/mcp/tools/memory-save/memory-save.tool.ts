import { HOST_MEMORY_SAVE_TOOL } from '../../../agents/chat.types';
import type {
  McpToolIndexHint,
  McpToolResult,
  MemoryCallScope,
} from '../../mcp.types';
import { memoryFence, MemoryMcpTool } from '../memory-mcp-tool';
import { memorySaveInstructions } from './memory-save.instructions';
import { memorySaveResultText, readMemorySaveArgs } from './memory-save.reader';
import { memorySaveIndexHint, memorySaveSchema } from './memory-save.schema';

/** `memory_save` — create or update a shared memory entry. */
export class MemorySaveTool extends MemoryMcpTool {
  readonly name = HOST_MEMORY_SAVE_TOOL;

  protected instructions(): string {
    return memorySaveInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return memorySaveSchema();
  }

  protected catalogHint(): McpToolIndexHint {
    return memorySaveIndexHint();
  }

  protected async answer(
    args: Record<string, unknown>,
    { memory, place, actor }: MemoryCallScope,
  ): Promise<McpToolResult> {
    const read = readMemorySaveArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const outcome = await memory.save(actor, read.query, place);
    const { text, isError } = memorySaveResultText(outcome, memoryFence());
    return this.masked(text, isError);
  }
}
