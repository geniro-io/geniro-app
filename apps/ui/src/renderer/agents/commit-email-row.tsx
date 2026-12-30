import { isCommitAddress } from '../../shared/commit-identity';
import type { PendingTexts } from '../components/committed-text';
import { ErrorText } from '../components/error-text';
import { HelpHint } from '../components/help-hint';
import { ValueRowField } from '../components/ui/value-row';
import { MemberInputField } from '../teams/member-fields';

const LABEL = 'Email on commits';
const FIELD_ID = 'agent-commit-email';

function addressProblem(typed: string): string | null {
  const address = typed.trim();
  return address === '' || isCommitAddress(address)
    ? null
    : 'Not an address; commits use the generated one.';
}

/** The address an agent signs its commits with, typed in its row. */
export function CommitEmailRow({
  value,
  below,
  differs,
  issues,
  pending,
  onChange,
}: {
  /** The address set on this agent itself, or empty. */
  value: string;
  /** The address its commits carry while it sets none. */
  below: string;
  /** Set here over what the agent it follows has. */
  differs: boolean;
  issues: readonly string[];
  pending: PendingTexts;
  onChange: (address: string | undefined) => void;
}): React.JSX.Element {
  return (
    <ValueRowField
      label={LABEL}
      htmlFor={FIELD_ID}
      hint={
        <HelpHint subject={LABEL} reach="past">
          <p>
            Its commits carry this address. While it is empty, they carry{' '}
            <span className="wrap-anywhere text-foreground">{below}</span>
          </p>
          <p>
            A picture may show: on github.com for a GitHub App’s noreply
            address, in GitKraken or GitLab for a Gravatar.
          </p>
        </HelpHint>
      }>
      <MemberInputField
        pending={pending}
        id={FIELD_ID}
        value={value}
        placeholder={below}
        className={
          differs
            ? 'font-semibold text-ellipsis placeholder:font-normal'
            : 'text-ellipsis'
        }
        inputMode="email"
        autoComplete="off"
        spellCheck={false}
        problem={addressProblem}
        onCommit={(typed) => onChange(typed.trim() || undefined)}
      />
      {issues.map((message) => (
        <ErrorText
          key={message}
          className="text-xs break-words max-sm:text-[13px]">
          {message}
        </ErrorText>
      ))}
    </ValueRowField>
  );
}
