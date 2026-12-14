import type React from 'react';
import { useContext } from 'react';

import { agentDisplayName, AgentIdentityContext } from '../agent-identity';
import { ErrorText } from '../components/error-text';
import { KeychainUnreadableNote } from '../components/keychain-unreadable-note';
import { Button } from '../components/ui/button';
import type { RowAccount } from './cli-login-context';
import { SignInProblem } from './disclosure-row';
import { useSavedLoginRecheck } from './use-saved-login-recheck';

const KEY = 'row';

/**
 * A turn refused because macOS withholds the agent's saved login: the sign-ins
 * card's own words and press, since a new sign-in would only fail the same way.
 */
export function KeychainErrorRow({
  account,
  message,
}: {
  account: RowAccount;
  /** The CLI's own line, which calls it a sign-out. */
  message: string;
}): React.JSX.Element {
  const { checking, failed, recheck } = useSavedLoginRecheck();
  const agentName = agentDisplayName(
    useContext(AgentIdentityContext),
    account.agent,
  );
  return (
    <SignInProblem
      stackOnPhone
      title={message}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-slot="error-recheck"
          className="max-sm:ml-[24px]"
          busy={checking !== null}
          title={`Ask macOS again for the saved sign-in of ${agentName}`}
          onClick={() => void recheck(KEY, account.recheck)}>
          Re-check
        </Button>
      }>
      <KeychainUnreadableNote
        agent={agentName}
        className="m-0 text-[13px] text-foreground"
      />
      {failed === null ? null : <ErrorText>{failed.reason}</ErrorText>}
    </SignInProblem>
  );
}
