import { withSynonymProperties } from '../../../../utils/tool-arg-synonyms';
import {
  MILESTONE_TEXT_MAX_CHARS,
  MilestoneKindSchema,
} from '../../../agents/chat.types';
import { MILESTONE_SYNONYMS } from './milestone.reader';

/** `milestone`'s arguments. */
export function milestoneSchema(): Record<string, unknown> {
  return withSynonymProperties(
    {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          maxLength: MILESTONE_TEXT_MAX_CHARS,
          description: `The step in plain words, one line, at most ${MILESTONE_TEXT_MAX_CHARS} characters.`,
        },
        kind: {
          type: 'string',
          enum: [...MilestoneKindSchema.options],
          default: 'progress',
          description:
            'progress — the work moved on; problem — you found something wrong; done — a piece is finished.',
        },
      },
      required: ['text'],
    },
    MILESTONE_SYNONYMS,
  );
}
