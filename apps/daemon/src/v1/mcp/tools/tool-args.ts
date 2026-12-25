import { z } from 'zod';

import { limitMessage } from '../../agents/utils/schema-limits';
import type { ToolArgs } from '../mcp.types';
import { argumentRefusal } from './tool-arg-refusal';

/**
 * A tool's arguments read with the zod schema they are parsed with. Readers
 * pass it STRICT — a misspelt `run_id` must not quietly widen a search to
 * every project, nor a misspelt field slip past a card's checks. A model routinely sends `null` for an
 * optional argument it leaves unset; reading that as absent costs nothing,
 * refusing it costs a retry. A field named in `nullIsValue` keeps it, since
 * there null says something absence does not (`save_team_change`'s
 * `overlayHash`: the project has no overlay yet).
 */
export function readToolArgs<TQuery>(
  strictSchema: z.ZodType<TQuery>,
  args: Record<string, unknown>,
  options: {
    limitsInWords?: boolean;
    nullIsValue?: readonly string[];
    example?: string | ((given: Record<string, unknown>) => string | undefined);
  } = {},
): ToolArgs<TQuery> {
  const given = Object.fromEntries(
    Object.entries(args).filter(
      ([key, value]) =>
        value !== null || options.nullIsValue?.includes(key) === true,
    ),
  );
  const worded = options.limitsInWords === true;
  const parsed = strictSchema.safeParse(
    given,
    worded ? { error: limitMessage } : undefined,
  );
  if (parsed.success) {
    return { ok: true, query: parsed.data };
  }
  return {
    ok: false,
    error: argumentRefusal(
      parsed.error,
      strictSchema,
      typeof options.example === 'function'
        ? options.example(given)
        : options.example,
    ),
  };
}

/**
 * A tool's input schema, GENERATED from the zod schema its arguments are
 * parsed with (strict, as the readers parse them), so the
 * bounds and defaults a model is shown cannot drift from the ones it is held
 * to.
 */
export function toolInputSchema(schema: z.ZodObject): Record<string, unknown> {
  const json: Record<string, unknown> = {
    ...z.toJSONSchema(schema.strict(), { io: 'input' }),
  };
  delete json.$schema;
  return json;
}
