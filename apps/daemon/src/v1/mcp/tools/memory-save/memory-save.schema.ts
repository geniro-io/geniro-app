import { withSynonymProperties } from '../../../../utils/tool-arg-synonyms';
import {
  MEMORY_BODY_MAX_BYTES,
  MEMORY_TITLE_SHOWN_CHARS,
} from '../../../memory/memory.types';
import type { McpToolIndexHint } from '../../mcp.types';
import { toolInputSchema } from '../tool-args';
import {
  MEMORY_SAVE_SYNONYMS,
  MEMORY_SAVE_TYPE_SYNONYMS,
  MemorySaveArgsSchema,
} from './memory-save.reader';

/** `memory_save`'s arguments — generated from the schema they are parsed with. */
export function memorySaveSchema(): Record<string, unknown> {
  return withSynonymProperties(toolInputSchema(MemorySaveArgsSchema), {
    ...MEMORY_SAVE_SYNONYMS,
    ...MEMORY_SAVE_TYPE_SYNONYMS,
  });
}

export function memorySaveIndexHint(): McpToolIndexHint {
  return {
    input: `{title: string /* one line, ≤${MEMORY_TITLE_SHOWN_CHARS} characters; put details in body */, body: string /* ≤${MEMORY_BODY_MAX_BYTES} UTF-8 bytes */, isRule: boolean}`,
  };
}
