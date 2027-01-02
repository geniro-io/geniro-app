import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
} from 'node:crypto';

const TYPE = 'ssh-ed25519';
/** The PKCS#8 head of an ed25519 private key; its 32 bytes follow. */
const PKCS8_HEAD = Buffer.from('302e020100300506032b657004220420', 'hex');
const PUBLIC_LENGTH = 32;
const BLOCK = 8;

function field(bytes: Buffer | string): Buffer {
  const content = Buffer.from(bytes);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(content.length);
  return Buffer.concat([length, content]);
}

function publicBlob(seed: Buffer): { raw: Buffer; blob: Buffer } {
  const raw = createPublicKey(
    createPrivateKey({
      key: Buffer.concat([PKCS8_HEAD, seed]),
      format: 'der',
      type: 'pkcs8',
    }),
  )
    .export({ format: 'der', type: 'spki' })
    .subarray(-PUBLIC_LENGTH);
  return { raw, blob: Buffer.concat([field(TYPE), field(raw)]) };
}

/** The public half as OpenSSH writes it, and the name both ends give the key. */
export function publicKeyOf(seed: Buffer): { id: string; publicKey: string } {
  const { blob } = publicBlob(seed);
  return {
    id: createHash('sha256').update(blob).digest('hex').slice(0, 16),
    publicKey: `${TYPE} ${blob.toString('base64')}`,
  };
}

/** The private key in OpenSSH's own format, which `ssh-add` reads from stdin. */
export function opensshPrivateKey(seed: Buffer): string {
  const { raw, blob } = publicBlob(seed);
  const check = randomBytes(4);
  const none = field('none');
  let secret = Buffer.concat([
    check,
    check,
    field(TYPE),
    field(raw),
    field(Buffer.concat([seed, raw])),
    field(''),
  ]);
  for (let pad = 1; secret.length % BLOCK !== 0; pad += 1) {
    secret = Buffer.concat([secret, Buffer.from([pad])]);
  }
  const body = Buffer.concat([
    Buffer.from('openssh-key-v1\0'),
    none,
    none,
    field(''),
    Buffer.from([0, 0, 0, 1]),
    field(blob),
    field(secret),
  ])
    .toString('base64')
    .replace(/.{70}(?=.)/g, '$&\n');
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${body}\n-----END OPENSSH PRIVATE KEY-----\n`;
}
