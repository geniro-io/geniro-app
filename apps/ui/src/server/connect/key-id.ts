import { createHash } from 'node:crypto';

/** TWIN: `publicKeyOf` in `apps/daemon/src/v1/machine-keys/utils/openssh-key.ts`. */
export function keyIdOf(publicKey: string): string {
  const [, blob = ''] = publicKey.split(' ');
  return createHash('sha256')
    .update(Buffer.from(blob, 'base64'))
    .digest('hex')
    .slice(0, 16);
}
