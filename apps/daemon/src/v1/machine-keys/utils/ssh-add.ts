import type { ProcessRegistry } from '../../agents/services/process-registry';
import { runManagedCommand } from '../../agents/utils/managed-command';
import type { MachineKeyLoader } from '../machine-keys.types';

const TIMEOUT_MS = 10_000;

export function sshAddLoader(processes: ProcessRegistry): MachineKeyLoader {
  return async (socket, privateKey) => {
    const { code } = await runManagedCommand({
      label: 'machine-key',
      command: '/usr/bin/ssh-add',
      args: ['-q', '-'],
      stdin: privateKey,
      env: { SSH_AUTH_SOCK: socket },
      timeoutMs: TIMEOUT_MS,
      processes,
    });
    return code === 0;
  };
}
