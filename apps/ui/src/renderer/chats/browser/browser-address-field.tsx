import { Globe, Lock, Search } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { Input } from '../../components/ui/input';
import { Spinner } from '../../components/ui/spinner';
import { cn } from '../../components/ui/utils';

/** The address as the bar shows it: the scheme is the lock's to say, not the text's. */
function displayAddress(address: string): string {
  return address.replace(/^https?:\/\//, '');
}

/**
 * What the address bar shows for a page: its address, with a lock on https; an
 * empty tab shows the search glass. `trailing` sits inside the bar, after the address.
 */
export function BrowserAddressField({
  address,
  loading,
  onSubmit,
  trailing,
  className,
}: {
  address: string;
  loading: boolean;
  /** What the user typed: an address, or words to search. */
  onSubmit: (input: string) => void;
  trailing?: ReactNode;
  className?: string;
}): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null);
  const secure = address.startsWith('https://');
  const Icon = address === '' ? Search : secure ? Lock : Globe;

  return (
    <form
      className={cn(
        'relative flex h-[26px] min-w-0 items-center rounded-pill bg-card pr-[6px] pl-[10px]',
        className,
      )}
      onSubmit={(event) => {
        event.preventDefault();
        const input = (draft ?? address).trim();
        setDraft(null);
        if (input !== '') {
          onSubmit(input);
        }
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      }}>
      {loading ? (
        <Spinner className="pointer-events-none size-[12px] shrink-0" />
      ) : (
        <Icon
          className="pointer-events-none size-[12px] shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      )}
      <Input
        aria-label="Address"
        className="h-[26px] min-w-0 flex-1 rounded-none border-0 bg-transparent px-[8px] text-[12px] text-muted-foreground shadow-none focus:text-foreground"
        placeholder="Search or enter an address"
        value={draft ?? displayAddress(address)}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.target.select()}
        onBlur={() => setDraft(null)}
      />
      {trailing}
    </form>
  );
}
