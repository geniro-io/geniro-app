import type { CliAccount } from '../../shared/contracts';
import {
  type AccountProbe,
  emailAddress,
  organizationName,
  recordOf,
  textField,
} from './agent-descriptor';

const CLIENT_INFO = { name: 'geniro', version: '0' };

const PLAN_NAMES: ReadonlyMap<string, string> = new Map([
  ['free', 'ChatGPT Free'],
  ['plus', 'ChatGPT Plus'],
  ['pro', 'ChatGPT Pro'],
  ['team', 'ChatGPT Team'],
  ['business', 'ChatGPT Business'],
  ['enterprise', 'ChatGPT Enterprise'],
  ['edu', 'ChatGPT Edu'],
]);

/**
 * The account in an `account/read` result, as codex's own app-server states
 * it. A ChatGPT login names its address, workspace and plan; an API-key login
 * names no address. `account: null` (signed out) and any shape not named here
 * read as no account.
 */
export function codexAccountOf(result: unknown): CliAccount | null {
  const account = recordOf(recordOf(result)?.['account']);
  if (account === null) {
    return null;
  }
  if (account['type'] === 'apiKey') {
    return { email: null, organization: null, plan: 'API key' };
  }
  if (account['type'] !== 'chatgpt') {
    return null;
  }
  const planType = textField(account, 'planType');
  return {
    email: emailAddress(account['email']),
    organization: organizationName(account, 'workspaceName'),
    plan: PLAN_NAMES.get(planType?.toLowerCase() ?? '') ?? 'ChatGPT',
  };
}

/**
 * codex's account, read from its `app-server` over JSON-RPC: `initialize`, the
 * `initialized` notice, then `account/read`. Run under the profile's CODEX_HOME,
 * so it names that profile's own login, and no credential file is opened.
 */
export const CODEX_ACCOUNT_PROBE: AccountProbe = {
  args: ['app-server'],
  ask: async (rpc) => {
    await rpc.request('initialize', { clientInfo: CLIENT_INFO });
    rpc.notify('initialized');
    return codexAccountOf(await rpc.request('account/read', {}));
  },
};
