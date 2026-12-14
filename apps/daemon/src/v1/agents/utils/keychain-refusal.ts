/** TWIN: `keychainRefusal` in `apps/ui/src/shared/keychain-unreadable.ts`. */
export const keychainRefusal = (agentName: string): string =>
  `macOS didn't give ${agentName} its saved sign-in (Keychain).`;
