import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

import type { AgentKind } from '../../runs/runs.types';

/** Where a member's CLI session lives: its CLI and its profile. */
export interface MemberAccount {
  agent: AgentKind;
  configDir: string | null;
}

export function accountOf(holder: {
  agent: AgentKind;
  configDir?: string | null;
}): MemberAccount {
  return { agent: holder.agent, configDir: holder.configDir ?? null };
}

/** `account` with its profile folder as the disk names it, so two spellings of one folder match. */
export function canonicalAccount(account: MemberAccount): MemberAccount {
  if (account.configDir === null) {
    return account;
  }
  try {
    return { ...account, configDir: realpathSync.native(account.configDir) };
  } catch {
    return { ...account, configDir: resolve(account.configDir) };
  }
}

export function sameAccount(a: MemberAccount, b: MemberAccount): boolean {
  if (a.agent !== b.agent) {
    return false;
  }
  return (
    a.configDir === b.configDir ||
    canonicalAccount(a).configDir === canonicalAccount(b).configDir
  );
}
