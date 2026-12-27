import { ChevronLeft } from 'lucide-react';

/** A phone's header over one page of Settings: the way back, the page's name, its own control at the right. */
export function SettingsPhoneHeader({
  title,
  parent,
  onBack,
  trailing,
}: {
  title: string;
  /** The page the way back leads to. */
  parent: string;
  onBack: () => void;
  trailing?: React.ReactNode;
}): React.JSX.Element {
  return (
    <header
      data-slot="settings-phone-header"
      className="hidden h-[52px] shrink-0 items-center gap-[2px] pr-[16px] pl-[4px] max-sm:flex">
      <button
        type="button"
        title={`Back to ${parent}`}
        aria-label={`Back to ${parent}`}
        onClick={onBack}
        className="flex size-touch shrink-0 items-center justify-center rounded-control text-foreground transition-colors duration-fast ease-standard hover:bg-accent focus-outline">
        <ChevronLeft aria-hidden="true" className="size-[20px]" />
      </button>
      <h1 className="min-w-0 truncate text-[17px] leading-[22px] font-semibold text-foreground">
        {title}
      </h1>
      <div className="ml-auto flex shrink-0 items-center">{trailing}</div>
    </header>
  );
}
