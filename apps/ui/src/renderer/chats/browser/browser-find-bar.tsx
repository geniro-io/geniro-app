import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { type RefObject, useEffect, useLayoutEffect, useState } from 'react';

import type {
  BrowserFindQuery,
  BrowserTabState,
} from '../../../shared/contracts';
import { Button } from '../../components/ui/button';

/**
 * Searches the page on show from a bar under the address: how many times the
 * words stand on it and which one is shown. Enter goes to the next, Shift+Enter
 * to the one before, Escape closes the bar.
 */
export function BrowserFindBar({
  tab,
  inputRef,
  onFind,
  onClose,
}: {
  tab: BrowserTabState;
  inputRef: RefObject<HTMLInputElement | null>;
  onFind: (query: BrowserFindQuery | null) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const { url, loading, find } = tab;

  useLayoutEffect(() => inputRef.current?.focus(), [inputRef]);

  // A page that has gone takes its matches with it, so the next one is searched anew.
  useEffect(() => {
    if (!loading) {
      onFind(text === '' ? null : { text, forward: true, next: false });
    }
  }, [text, url, loading, onFind]);

  useEffect(() => () => onFind(null), [onFind]);

  const go = (forward: boolean): void => {
    if (text !== '') {
      onFind({ text, forward, next: true });
    }
  };
  const none = find === null || find.matches === 0;

  return (
    <div
      data-slot="browser-find-bar"
      role="search"
      aria-label="Find on page"
      className="flex h-[38px] shrink-0 items-center gap-[4px] border-b border-border pr-[8px] pl-[14px]">
      <Search
        aria-hidden="true"
        className="size-[14px] shrink-0 text-muted-foreground"
      />
      <input
        ref={inputRef}
        aria-label="Find on page"
        placeholder="Find on page"
        value={text}
        spellCheck={false}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            go(!event.shiftKey);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
        className="h-full min-w-0 flex-1 bg-transparent px-[4px] text-[13px] text-foreground outline-none placeholder:text-hint"
      />
      <span
        role="status"
        className="shrink-0 text-[12px] whitespace-nowrap text-hint tabular-nums">
        {text === '' || find === null
          ? null
          : none
            ? 'No matches'
            : `${find.active} of ${find.matches}`}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-[24px] text-muted-foreground"
        aria-label="Previous match"
        title="Previous match"
        disabled={none}
        onClick={() => go(false)}>
        <ChevronUp className="size-[14px]" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-[24px] text-muted-foreground"
        aria-label="Next match"
        title="Next match"
        disabled={none}
        onClick={() => go(true)}>
        <ChevronDown className="size-[14px]" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-[24px] text-muted-foreground"
        aria-label="Close search"
        title="Close search"
        onClick={onClose}>
        <X className="size-[14px]" />
      </Button>
    </div>
  );
}
