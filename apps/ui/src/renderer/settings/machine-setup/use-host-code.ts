import { useEffect, useRef, useState } from 'react';

import { writeClipboard } from '../../clipboard';
import {
  type CodeAccountsClient,
  type CodeAccountsController,
  useCodeAccounts,
} from '../../code-accounts/use-code-accounts';
import { useCodeSignIn } from '../../code-accounts/use-code-sign-in';
import { useLatestCallback } from '../../components/use-latest-callback';

/** How the sign-in of this Mac to the host of the code goes on, by a one-time code. */
export interface HostCode {
  /** Null while none is asked for. */
  stage:
    /** `copied`: the code stands on the clipboard. */
    | { kind: 'code'; code: string | null; copied: boolean }
    | { kind: 'done' }
    | { kind: 'failed'; why: string }
    | null;
  /** The CLI that keeps the login on this Mac; null while it was not looked at. */
  tool:
    NonNullable<CodeAccountsController['accounts']>['github']['tool'] | null;
  install: CodeAccountsController['install'];
  /** Asks for a code if there is none, copies it and opens the page it goes to. */
  open: () => void;
  retry: () => void;
  cancel: () => void;
}

const HOST = 'github';

export function useHostCode(
  api: CodeAccountsClient | null,
  wanted: boolean,
  onSignedIn: () => Promise<void>,
): HostCode {
  const { accounts, install } = useCodeAccounts(api, wanted);
  const { signIn, begin, retry, cancel } = useCodeSignIn(api, onSignedIn);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  /** The press came before the code did. */
  const pressed = useRef(false);
  const stage = signIn?.stage ?? null;
  const session = stage?.kind === 'code' ? stage.session : null;
  const code = session?.code ?? null;
  const url = session?.url ?? null;

  const lead = useLatestCallback((): void => {
    if (code === null || url === null) {
      return;
    }
    pressed.current = false;
    void writeClipboard(code).then(
      () => setCopiedCode(code),
      () => undefined,
    );
    window.open(url, '_blank');
  }, [code, url]);
  useEffect(() => {
    if (pressed.current) {
      lead();
    }
  }, [code, url, lead]);

  return {
    stage:
      stage === null || stage.kind === 'server'
        ? null
        : stage.kind === 'code'
          ? stage.finishing
            ? { kind: 'done' }
            : {
                kind: 'code',
                code,
                copied: code !== null && copiedCode === code,
              }
          : {
              kind: 'failed',
              why:
                stage.kind === 'ended'
                  ? stage.message
                  : 'The sign-in did not complete.',
            },
    tool: accounts?.[HOST].tool ?? null,
    install,
    open: () => {
      if (code !== null) {
        lead();
        return;
      }
      pressed.current = true;
      begin({ host: HOST, row: null });
    },
    retry: () => {
      pressed.current = true;
      retry();
    },
    cancel: () => {
      pressed.current = false;
      cancel();
    },
  };
}
