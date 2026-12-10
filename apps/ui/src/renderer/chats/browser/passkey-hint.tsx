import { KeyRound, X } from 'lucide-react';

import { Button } from '../../components/ui/button';
import { Row } from '../../components/ui/row';

const LEAD = "Passkeys don't work here yet — use";
const ACTION = '“Try another way”.';
const COPY = `${LEAD} ${ACTION}`;

/** A dismissed hint is remembered by its tab and the page it sat on. */
export function passkeyHintKey(tab: {
  readonly id: string;
  readonly url: string;
}): string {
  return `${tab.id} ${tab.url}`;
}

/** One quiet line above a passkey challenge page, pointing to its other sign-in option. */
export function BrowserPasskeyHint({
  onDismiss,
}: {
  onDismiss: () => void;
}): React.JSX.Element {
  return (
    <div
      data-slot="browser-passkey-hint"
      role="status"
      className="shrink-0 px-[8px] pb-[8px]">
      <Row gap={1.5}>
        <KeyRound aria-hidden className="size-[14px] shrink-0 text-info" />
        <span
          data-slot="browser-passkey-hint-text"
          className="line-clamp-2 min-w-0 flex-1 text-[12px] text-muted-foreground"
          title={COPY}>
          {LEAD} <span className="whitespace-nowrap">{ACTION}</span>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-[20px] shrink-0 text-muted-foreground"
          aria-label="Dismiss"
          title="Dismiss"
          onClick={onDismiss}>
          <X className="size-[14px]" />
        </Button>
      </Row>
    </div>
  );
}
