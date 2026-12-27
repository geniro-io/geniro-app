import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { TeamOverlayMemberSettingsSchema } from '../teams.types';
import { runTeamSchema } from './teams.dto';

/** A chat with a saved agent: a run of that one agent, on the settings picked for this chat only. */
export class StartSavedAgentRunDto extends createZodDto(
  runTeamSchema.and(
    z.object({ settings: TeamOverlayMemberSettingsSchema.optional() }),
  ),
) {}

export class JoinRunAgentDto extends createZodDto(
  z.object({ agentId: z.string().min(1) }),
) {}

export class RunAgentsChangedDto extends createZodDto(
  z.object({ changed: z.boolean() }),
) {}
