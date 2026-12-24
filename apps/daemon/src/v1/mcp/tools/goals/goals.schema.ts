import { withSynonymProperties } from '../../../../utils/tool-arg-synonyms';
import {
  GOAL_MEND_RULE,
  goalClosingStatusesText,
} from '../../../agents/utils/goal-closing-text';
import type { McpToolIndexHint } from '../../mcp.types';
import { toolInputSchema } from '../tool-args';
import {
  GOAL_ENDING_SYNONYMS,
  GOAL_SYNONYMS,
  GoalsArgsSchema,
} from './goals.reader';

export function goalsIndexHint(): McpToolIndexHint {
  return {
    // Generated, the line would drop `source`, which has a default.
    input: '{action, goals?: [{text, source}]}',
    note: `close each goal with goals({action:"complete",id,status,evidence}): status ${goalClosingStatusesText()}, evidence non-empty; ${GOAL_MEND_RULE}`,
  };
}

/** `goals`' arguments, generated from the schema the reader holds them to. */
export function goalsSchema(): Record<string, unknown> {
  const schema = toolInputSchema(
    GoalsArgsSchema.extend({
      action: GoalsArgsSchema.shape.action.describe(
        'list: read the goals. set: replace the open goals with `goals`, except those the user wrote, which stay. add: append `goals`. update: reword goal `id` to `text`. remove: take open goal `id` off the list. complete: close goal `id` with `status` and `evidence`. reopen: put closed goal `id` back to open, its evidence gone, to `complete` it again.',
      ),
      goals: GoalsArgsSchema.shape.goals.describe(
        'For set and add. Each goal is one checkable outcome; `source` is user when the user asked for it in so many words, agent when you inferred it.',
      ),
      id: GoalsArgsSchema.shape.id.describe(
        'The goal (g1, g2, …) for update, remove, complete and reopen.',
      ),
      text: GoalsArgsSchema.shape.text.describe(
        "For update: the goal's new wording.",
      ),
      status: GoalsArgsSchema.shape.status.describe(
        'For complete: achieved, not_achieved, or dropped (no longer wanted).',
      ),
      evidence: GoalsArgsSchema.shape.evidence.describe(
        'For complete, required for every status: what shows how the goal ended — a test run and its result, a command, a link, a file, or why it was dropped.',
      ),
    }),
  );
  const properties = schema.properties as Record<
    string,
    Record<string, unknown>
  >;
  const goals = properties.goals!;
  return withSynonymProperties(
    {
      ...schema,
      required: ['action'],
      properties: {
        ...properties,
        goals: {
          ...goals,
          items: withSynonymProperties(
            goals.items as Record<string, unknown>,
            GOAL_SYNONYMS,
          ),
        },
      },
    },
    GOAL_ENDING_SYNONYMS,
  );
}
