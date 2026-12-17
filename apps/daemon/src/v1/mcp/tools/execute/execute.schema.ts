import { z } from 'zod';

import {
  type ArgSynonyms,
  withSynonymProperties,
} from '../../../../utils/tool-arg-synonyms';
import { toolInputSchema } from '../tool-args';

/** How long the line `description` may be: a title, not a report. */
export const EXECUTE_DESCRIPTION_MAX_CHARS = 200;

const NO_SCRIPT =
  'no script: send it as `code` (or `script`), a non-empty string';

export const ExecuteArgsSchema = z.object({
  code: z
    .string({ error: NO_SCRIPT })
    .min(1, { error: NO_SCRIPT })
    .describe(
      'The BODY of an async JavaScript function (TypeScript annotations are stripped before it runs). It may `await` and must `return` what you want back; call Geniro as `await geniro.<name>(input)`.',
    ),
  description: z
    .string()
    .trim()
    .min(1)
    .max(EXECUTE_DESCRIPTION_MAX_CHARS)
    .optional()
    .describe(
      'One line, in plain words, saying what this script does and why — e.g. "Start a review thread for PR #9764". The user sees it as the title of the script on screen, so always give it.',
    ),
});
export type ExecuteArgs = z.infer<typeof ExecuteArgsSchema>;

/** Names agents send the script under instead of `code`. */
export const EXECUTE_SYNONYMS: ArgSynonyms = { script: 'code' };

export function executeSchema(): Record<string, unknown> {
  return withSynonymProperties(
    toolInputSchema(ExecuteArgsSchema),
    EXECUTE_SYNONYMS,
  );
}
