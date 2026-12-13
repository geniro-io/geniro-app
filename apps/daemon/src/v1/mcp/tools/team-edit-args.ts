import { z } from 'zod';

import { MAX_TEAM_EDITS, TeamEditSchema } from '../../agents/chat.types';

/** The edits, described against the copy of the team the agent read. */
export function editsField(readCopy: string) {
  return z
    .array(TeamEditSchema)
    .min(1)
    .max(MAX_TEAM_EDITS)
    .describe(
      `The changes, applied in order to ${readCopy} — only what changes, never the whole team`,
    );
}
