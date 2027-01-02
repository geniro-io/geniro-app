/** What a program with a key may do with this Geniro's chats. */
export const ACCESS_KEY_RIGHTS = ['read', 'run'] as const;
export type AccessKeyRight = (typeof ACCESS_KEY_RIGHTS)[number];

export const ACCESS_KEY_NAME_MAX = 80;

/** An access key as every screen sees it: never the key itself, nor its fingerprint. */
export interface AccessKeyInfo {
  id: string;
  name: string;
  right: AccessKeyRight;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface AccessKeysState {
  keys: AccessKeyInfo[];
  /** Where a program on this computer finds the API; null while nothing listens. */
  url: string | null;
  /** Why nothing listens though there is a key; null otherwise. */
  problem: string | null;
  /** The folder of the `geniro` command this app carries, for the user's PATH; null where it carries none. */
  commandFolder: string | null;
}

export interface CreatedAccessKey {
  /** Shown once: only its fingerprint is kept. */
  secret: string;
  state: AccessKeysState;
}
