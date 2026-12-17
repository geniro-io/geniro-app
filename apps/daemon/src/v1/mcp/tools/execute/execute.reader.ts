import {
  applyArgSynonyms,
  type ArgSynonyms,
} from '../../../../utils/tool-arg-synonyms';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { type ExecuteArgs, ExecuteArgsSchema } from './execute.schema';

export const EXECUTE_SYNONYMS: ArgSynonyms = { script: 'code' };

export function readExecute(
  args: Record<string, unknown>,
): ToolArgs<ExecuteArgs> {
  const renamed = applyArgSynonyms(args, EXECUTE_SYNONYMS);
  return renamed.ok
    ? readToolArgs(ExecuteArgsSchema.strict(), renamed.args)
    : renamed;
}
