import { join } from 'node:path';

import { environment } from '../../../environments';
import type { ProcessRegistry } from '../services/process-registry';
import { runManagedCommand } from './managed-command';
import { SECRETS_FILE_NAME, type SecretsPlace } from './secret-file-store';

/** The Keychain on a Mac; the 0600 secrets file on a server, which has none. */
export function secretsPlaceOf(processes: ProcessRegistry): SecretsPlace {
  return process.platform === 'darwin'
    ? (command) => runManagedCommand({ ...command, processes })
    : { secretsFile: join(environment.userDataDir, SECRETS_FILE_NAME) };
}
