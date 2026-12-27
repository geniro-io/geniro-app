import { BadRequestException } from '@packages/common';
import { parseDocument } from 'yaml';

import { type TeamOverlay, TeamOverlaySchema } from '../teams.types';

/** `<userData>/teams/` subfolder that held each project's differences before teams could be based on one another; read by the migration only. */
export const TEAM_OVERLAYS_DIR_NAME = 'overlays';

export const TEAM_OVERLAY_SUFFIX = '.overlay.yaml';

function unreadable(summary: string): never {
  throw new BadRequestException('TEAM_OVERLAY_UNREADABLE', summary);
}

/** Parse + validate one overlay file's source; an empty file is an empty overlay. */
export function parseTeamOverlayYaml(source: string): TeamOverlay {
  const doc = parseDocument(source);
  if (doc.errors.length > 0) {
    return unreadable(`YAML parse error: ${doc.errors[0]!.message}`);
  }
  const value: unknown = doc.toJS() ?? {};
  const parsed = TeamOverlaySchema.safeParse(value);
  if (!parsed.success) {
    return unreadable(
      parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; '),
    );
  }
  return parsed.data;
}
