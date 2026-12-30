import type { CodeAccountService } from '../../agents/services/code-account.service';
import {
  type CodeAccount,
  codeAccountEnv,
} from '../../agents/utils/code-account-env';

/** Every thread and project acts as the account `work`, and every turn at work as the one it was started as. */
export function chosenAccount(): CodeAccountService {
  const account: CodeAccount = {
    login: 'work',
    folder: '/data/work',
    problem: null,
  };
  return {
    ofRun: async () => account,
    ofProject: async () => account,
    startTurn: async () => account,
    envOfRun: async () => codeAccountEnv(account),
    envOfTurn: async (_runId: string, caller: string | null) =>
      codeAccountEnv(
        caller === null
          ? account
          : { ...account, folder: `/data/turn-${caller}` },
      ),
    warningFor: () => null,
  } as unknown as CodeAccountService;
}

/** One whose choice cannot be read, so nothing may start. */
export function unreadableAccount(): CodeAccountService {
  const refuse = () => Promise.reject(new Error('nothing was started'));
  return {
    ofRun: refuse,
    ofProject: refuse,
    startTurn: refuse,
    envOfRun: refuse,
    envOfTurn: refuse,
  } as unknown as CodeAccountService;
}
