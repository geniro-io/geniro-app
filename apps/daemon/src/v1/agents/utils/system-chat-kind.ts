import type { SystemChatKind } from '../chat.types';
import { agentFlagRunKindOf } from './agent-flags';

/** The System-section kind of a run, or null for every run the section does not hold. */
export function systemChatKindOf(
  run: Parameters<typeof agentFlagRunKindOf>[0],
): SystemChatKind | null {
  const kind = agentFlagRunKindOf(run);
  switch (kind) {
    case 'thread_analysis':
    case 'team_analysis':
    case 'system_analysis':
    case 'builder':
    case 'project':
      return kind;
    default:
      return null;
  }
}
