import type { RunStatus } from '../../runs/runs.types';
import type { ExternalStatus } from '../external-api.types';

const BY_RUN_STATUS: Record<RunStatus, ExternalStatus> = {
  pending: 'running',
  running: 'running',
  completed: 'completed',
  failed: 'failed',
  cancelled: 'stopped',
};

export function externalStatusOf(
  status: RunStatus,
  awaits: boolean,
): ExternalStatus {
  return awaits ? 'waiting' : BY_RUN_STATUS[status];
}
