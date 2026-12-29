import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  decoded,
  HELD_LOGIN_SERVICE,
} from '../../../machines/adapters/machine-login';
import { SECRETS_FILE_NAME } from '../../utils/secret-file-store';

/**
 * Run by codex itself whenever it wants a token: has the daemon renew the
 * session when it is due, then prints the token. The daemon answers no token on
 * any route; this reads it where the daemon keeps it, as the same user.
 */
export async function sessionToken(
  userDataDir: string,
  request: typeof fetch = fetch,
): Promise<string> {
  const { host, port, token } = JSON.parse(
    readFileSync(join(userDataDir, 'daemon.json'), 'utf8'),
  ) as { host: string; port: number; token: string };
  const answer = await request(
    `http://${host}:${port}/v1/machine-intake/logins/codex/renew`,
    { method: 'POST', headers: { authorization: `Bearer ${token}` } },
  );
  if (!answer.ok) {
    throw new Error(`Geniro answered ${answer.status}`);
  }
  const secrets = JSON.parse(
    readFileSync(join(userDataDir, SECRETS_FILE_NAME), 'utf8'),
  ) as Record<string, Record<string, string> | undefined>;
  const { grant } = (decoded(secrets[HELD_LOGIN_SERVICE]?.codex ?? null) ??
    {}) as { grant?: { accessToken?: string } };
  if (grant?.accessToken === undefined) {
    throw new Error('Geniro holds no ChatGPT session here');
  }
  return grant.accessToken;
}

if (require.main === module) {
  sessionToken(process.argv[2] ?? '').then(
    (token) => process.stdout.write(token),
    (error: unknown) => {
      process.stderr.write(
        `${error instanceof Error ? error.message : String(error)}\n`,
      );
      process.exitCode = 1;
    },
  );
}
