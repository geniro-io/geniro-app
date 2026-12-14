import { KEYCHAIN_UNREADABLE_TEXT } from '../../shared/keychain-unreadable';
import { cn } from './ui/utils';

/** Why an account reads "Sign-in unavailable", under the row that says it. */
export function KeychainUnreadableNote({
  agent,
  className,
}: {
  agent: string;
  className?: string;
}): React.JSX.Element {
  return (
    <p
      data-slot="keychain-unreadable"
      className={cn('text-[12px] text-muted-foreground', className)}>
      {KEYCHAIN_UNREADABLE_TEXT(agent)}
    </p>
  );
}
