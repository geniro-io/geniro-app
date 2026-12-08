import { withSynonymProperties } from '../../../../utils/tool-arg-synonyms';
import { STAGE_MOVE_ACTIONS } from '../../../agents/chat.types';
import { MOVE_STAGE_SYNONYMS } from './move-stage.reader';

export function moveStageSchema(): Record<string, unknown> {
  return withSynonymProperties(
    {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [...STAGE_MOVE_ACTIONS],
          description:
            'complete = the stage is finished; skip = it does not apply to this run; reopen = a finished or skipped stage needs more work.',
        },
        stage: {
          type: 'string',
          description:
            'The id of the stage to move — the current one for complete and skip, which is what leaving it out means there. Required for reopen.',
        },
        next: {
          type: 'string',
          description:
            'At a stage followed by ONE of several stages: the id of the one the run takes. Leave it out elsewhere.',
        },
        text: {
          type: 'string',
          description:
            'One line: what was done (complete) or why (skip, reopen). At most three lines.',
        },
      },
      required: ['action', 'text'],
    },
    MOVE_STAGE_SYNONYMS,
  );
}
