import { hostAndPort, parseSshAddress } from '../../../shared/machines';

/** What `geniro connect` prints and the Mac is given. */
export interface JoinLine {
  user: string;
  host: string;
  port: number;
  expiresAt: Date;
  /** The server's own ed25519 key: 32 bytes, base64url. */
  hostKey: string;
  /** The private half of the key that lets one Mac in, once: 32 bytes, base64url. */
  secret: string;
}

export const LINE_SCHEME = 'geniro://';

const LINE =
  /geniro:\/\/([^@/]+)@([^/]+)\/([0-9a-z]{6})\.([\w-]{43})\.([\w-]{43})/;

/** `geniro://user@host:port/expiry.host key.secret`; one word, so a double click selects it whole. */
export function writeJoinLine(line: JoinLine): string {
  const { user, host, port, expiresAt, hostKey, secret } = line;
  const expiry = Math.floor(expiresAt.getTime() / 1_000)
    .toString(36)
    .padStart(6, '0');
  return `${LINE_SCHEME}${user}@${hostAndPort(host, port)}/${expiry}.${hostKey}.${secret}`;
}

/** The line in what was pasted, whatever stands around it and wherever it was broken; null when there is none whole. */
export function readJoinLine(pasted: string): JoinLine | null {
  const [, user = '', address = '', expiry = '', hostKey = '', secret = ''] =
    LINE.exec(pasted.replace(/\s+/g, '')) ?? [];
  const target = parseSshAddress(`${user}@${address}`);
  if (target === null) {
    return null;
  }
  return {
    user,
    host: target.destination.slice(user.length + 1),
    port: target.port ?? 22,
    expiresAt: new Date(Number.parseInt(expiry, 36) * 1_000),
    hostKey,
    secret,
  };
}
