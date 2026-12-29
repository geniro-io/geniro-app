import type { AgentKind } from '../../runs/runs.types';
import { resolveAgentBinary } from './agent-binary';
import { isExecutableOnPath } from './executable-on-path';

export function isInstalled(agent: AgentKind): boolean {
  return isExecutableOnPath(resolveAgentBinary(agent));
}
