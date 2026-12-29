import type { AgentKind } from '../../../runs/runs.types';
import type { AccountSignIns } from '../../services/account-sign-ins.service';

/** Said by an adapter that was built outside the daemon, with nowhere to keep a sign-in. */
export const MACHINE_LOGIN_OFF =
  'Sign-ins for other machines are kept by the running Geniro.';

/** Whether the default account of a CLI works, as far as this Geniro knows. */
export function accountWorks(
  signIns: Pick<AccountSignIns, 'isSignedIn' | 'isSignedOut'>,
  agent: AgentKind,
): () => Promise<boolean | null> {
  return async () => {
    if (signIns.isSignedOut(agent, null)) {
      return false;
    }
    return signIns.isSignedIn(agent, null) ? true : null;
  };
}
