import { PlanEpicArgsSchema } from '../../../tasks/epics.types';
import { toolInputSchema } from '../tool-args';

export function planEpicSchema(): Record<string, unknown> {
  return toolInputSchema(PlanEpicArgsSchema);
}
