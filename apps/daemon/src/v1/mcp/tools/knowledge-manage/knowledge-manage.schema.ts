import type { NameablePlaces } from '../knowledge-place-args';
import { toolInputSchema } from '../tool-args';
import { KnowledgeManageArgsSchema } from './knowledge-manage.reader';

/**
 * `knowledge_manage`'s arguments, generated from the schema they are read
 * with, `project` and `team` only where this chat may name them.
 */
export function knowledgeManageSchema(
  nameable: NameablePlaces,
): Record<string, unknown> {
  const schema = toolInputSchema(KnowledgeManageArgsSchema);
  const properties = { ...(schema.properties as Record<string, unknown>) };
  if (nameable !== 'any') {
    delete properties.project;
  }
  if (nameable === null) {
    delete properties.team;
  }
  return { ...schema, properties };
}
