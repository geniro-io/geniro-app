/** What this computer is called in a sentence: the app runs on a Mac, a server without it on Linux. */
export const HOST_NOUN = process.platform === 'darwin' ? 'Mac' : 'server';

/** Where the secrets Geniro keeps are, in a sentence (`v1/agents/utils/secrets-place.ts`). */
export const SECRETS_NOUN =
  process.platform === 'darwin'
    ? 'the macOS Keychain'
    : 'a private file on this server';
