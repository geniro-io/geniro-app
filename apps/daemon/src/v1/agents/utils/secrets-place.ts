import { join } from 'node:path';

import { environment } from '../../../environments';
import { CLOUD_API_URL } from '../../../environments/environment.prod';
import type { ProcessRegistry } from '../services/process-registry';
import { runManagedCommand } from './managed-command';
import { SECRETS_FILE_NAME, type SecretsPlace } from './secret-file-store';

/** Where a stand-in of a cloud is asked instead of the vendor, its key is made up: the Keychain is not touched. */
export function cloudSecretsPlaceOf(processes: ProcessRegistry): SecretsPlace {
  return environment.cloudApiUrl === CLOUD_API_URL
    ? secretsPlaceOf(processes)
    : { secretsFile: join(environment.userDataDir, SECRETS_FILE_NAME) };
}

/** The Keychain on a Mac; the 0600 secrets file on a server, which has none. */
export function secretsPlaceOf(processes: ProcessRegistry): SecretsPlace {
  return process.platform === 'darwin'
    ? (command) => runManagedCommand({ ...command, processes })
    : { secretsFile: join(environment.userDataDir, SECRETS_FILE_NAME) };
}
