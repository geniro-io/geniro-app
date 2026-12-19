import {
  MEMORY_BODY_MAX_BYTES,
  MEMORY_TITLE_MAX_CHARS,
} from '../../../memory/memory.types';
import type { McpToolIndexHint } from '../../mcp.types';
import { toolInputSchema } from '../tool-args';
import { MemorySaveArgsSchema } from './memory-save.reader';

/** `memory_save`'s arguments — generated from the schema they are parsed with. */
export function memorySaveSchema(): Record<string, unknown> {
  return toolInputSchema(MemorySaveArgsSchema);
}

/** The limits `MemoryService` holds a save to, shown in `execute`'s catalog before the call rather than after a refusal. */
export function memorySaveIndexHint(): McpToolIndexHint {
  return {
    input: `{title: string /* one line, ≤${MEMORY_TITLE_MAX_CHARS} characters; put details in body */, body: string /* ≤${MEMORY_BODY_MAX_BYTES} UTF-8 bytes */}`,
  };
}
