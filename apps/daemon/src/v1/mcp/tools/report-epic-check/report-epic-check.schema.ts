import { ReportEpicCheckArgsSchema } from '../../../tasks/epics.types';
import { toolInputSchema } from '../tool-args';

export function reportEpicCheckSchema(): Record<string, unknown> {
  return toolInputSchema(ReportEpicCheckArgsSchema);
}
