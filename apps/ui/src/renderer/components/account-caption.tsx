import type { CliAccount } from '../../shared/contracts';
import { cn } from './ui/utils';

/** `sergey@example.com · Corp · Max 5x`, or null when the account names nothing. */
export function accountCaptionText(
  account: CliAccount | null | undefined,
): string | null {
  const parts = [account?.email, account?.organization, account?.plan].filter(
    (part): part is string => typeof part === 'string' && part !== '',
  );
  return parts.length === 0 ? null : parts.join(' · ');
}

/**
 * The account a profile is signed in to, as one caption line under its row:
 * it never wraps, and gives way with an ellipsis. Nothing for an account the
 * CLI did not name.
 */
export function AccountCaption({
  account,
  className,
}: {
  account: CliAccount | null | undefined;
  className?: string;
}): React.JSX.Element | null {
  const text = accountCaptionText(account);
  if (text === null) {
    return null;
  }
  return (
    <p
      data-slot="account-caption"
      title={`Signed in as ${text}`}
      className={cn(
        'type-meta m-0 min-w-0 truncate whitespace-nowrap text-hint',
        className,
      )}>
      {text}
    </p>
  );
}
