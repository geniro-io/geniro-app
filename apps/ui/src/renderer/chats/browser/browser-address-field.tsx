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
  tabId,
  address,
  loading,
  onSubmit,
  trailing,
  className,
}: {
  /** The tab on show; null before the first one. */
  tabId: string | null;
  address: string;
  loading: boolean;
  /** What the user typed, an address or words to search, and the tab they typed it over. */
  onSubmit: (input: string, tabId: string | null) => void;
  trailing?: ReactNode;
  className?: string;
}): React.JSX.Element {
  const [draft, setDraft] = useState<{
    text: string;
    tabId: string | null;
  } | null>(null);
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
        const input = (draft?.text ?? address).trim();
        setDraft(null);
        if (input !== '') {
          onSubmit(input, draft === null ? tabId : draft.tabId);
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
        className="h-[26px] min-w-0 flex-1 text-ellipsis rounded-pill border-0 bg-transparent px-[8px] text-[12px] text-muted-foreground shadow-none focus:text-foreground"
        placeholder="Search or enter an address"
        value={draft?.text ?? displayAddress(address)}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(event) => {
          const text = event.target.value;
          setDraft((typed) => ({
            text,
            tabId: typed === null ? tabId : typed.tabId,
          }));
        }}
        onFocus={(event) => event.target.select()}
        onBlur={() => setDraft(null)}
      />
      {trailing}
    </form>
  );
}
