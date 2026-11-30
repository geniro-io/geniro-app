import { Globe } from 'lucide-react';

import { EmptyState } from '../../components/empty-state';
import { cn } from '../../components/ui/utils';

const RECENT_SHOWN = 8;

/** What a tab shows before it has an address: the addresses opened in this chat. */
export function BrowserNewTabPage({
  recent,
  onOpen,
}: {
  recent: readonly string[];
  onOpen: (address: string) => void;
}): React.JSX.Element {
  if (recent.length === 0) {
    return (
      <div
        data-slot="browser-new-tab"
        className="flex h-full flex-col justify-center">
        <EmptyState icon={<Globe />} heading="Open a page in this chat">
          Type an address above. Agents ask before they open a new site.
        </EmptyState>
      </div>
    );
  }
  return (
    <div
      data-slot="browser-new-tab"
      className="flex flex-col gap-[12px] p-[16px]">
      <h3 className="text-[12px] font-medium tracking-wide text-muted-foreground uppercase">
        Recent
      </h3>
      <ul className="flex flex-col">
        {recent.slice(0, RECENT_SHOWN).map((address) => (
          <li key={address}>
            <button
              type="button"
              title={address}
              className={cn(
                'block w-full truncate rounded-control px-[8px] py-[6px] text-left text-[13px] hover:bg-accent focus-outline',
              )}
              onClick={() => onOpen(address)}>
              {address}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
