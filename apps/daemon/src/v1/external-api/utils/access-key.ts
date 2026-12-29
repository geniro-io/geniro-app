import { z } from 'zod';

import { ACCESS_RIGHTS, type AccessKey } from '../external-api.types';

/**
 * Names the access key of a request that passed the gate. Only a process
 * holding the launch token can send it: the gate drops one a client sent.
 *
 * TWIN PARSER: `apps/ui/src/main/remote/api-gate.ts` writes it.
 */
export const ACCESS_KEY_HEADER = 'x-geniro-key';

const AccessKeySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  right: z.enum(ACCESS_RIGHTS),
});

export function readAccessKey(header: unknown): AccessKey | null {
  if (typeof header !== 'string') {
    return null;
  }
  try {
    const parsed = AccessKeySchema.safeParse(
      JSON.parse(Buffer.from(header, 'base64url').toString('utf8')),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
