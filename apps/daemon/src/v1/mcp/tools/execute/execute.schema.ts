import { z } from 'zod';

import { toolInputSchema } from '../tool-args';

export const ExecuteArgsSchema = z.object({
  code: z
    .string()
    .min(1)
    .describe(
      'The BODY of an async JavaScript function (TypeScript annotations are stripped before it runs). It may `await` and must `return` what you want back; call Geniro as `await geniro.<name>(input)`.',
    ),
});
export type ExecuteArgs = z.infer<typeof ExecuteArgsSchema>;

export function executeSchema(): Record<string, unknown> {
  return toolInputSchema(ExecuteArgsSchema);
}
