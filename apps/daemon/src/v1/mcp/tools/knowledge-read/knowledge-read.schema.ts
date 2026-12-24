import { withSynonymProperties } from '../../../../utils/tool-arg-synonyms';
import { toolInputSchema } from '../tool-args';
import {
  KNOWLEDGE_READ_SYNONYMS,
  KnowledgeReadArgsSchema,
} from './knowledge-read.reader';

/** `knowledge_read`'s arguments — generated from the schema they are parsed with. */
export function knowledgeReadSchema(): Record<string, unknown> {
  return withSynonymProperties(
    toolInputSchema(KnowledgeReadArgsSchema),
    KNOWLEDGE_READ_SYNONYMS,
  );
}
