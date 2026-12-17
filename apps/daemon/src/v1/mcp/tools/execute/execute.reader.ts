import { applyArgSynonyms } from '../../../../utils/tool-arg-synonyms';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import {
  EXECUTE_SYNONYMS,
  type ExecuteArgs,
  ExecuteArgsSchema,
} from './execute.schema';

export function readExecute(
  args: Record<string, unknown>,
): ToolArgs<ExecuteArgs> {
  const renamed = applyArgSynonyms(args, EXECUTE_SYNONYMS);
  return renamed.ok
    ? readToolArgs(ExecuteArgsSchema.strict(), renamed.args)
    : renamed;
}
