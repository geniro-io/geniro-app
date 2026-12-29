export const keychainRefusal = (agent: string): string =>
  `macOS didn't give ${agent} its saved sign-in (Keychain).`;

export const KEYCHAIN_UNREADABLE_TEXT = (agent: string): string =>
  `${keychainRefusal(agent)} You are probably still signed in. Restarting your Mac usually fixes it; then press Check again.`;
