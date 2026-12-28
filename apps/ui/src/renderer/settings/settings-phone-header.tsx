import { ChevronLeft } from 'lucide-react';

/** A phone's header over one page of Settings: the way back, the page's name, its own control at the right. */
export function SettingsPhoneHeader({
  title,
  parent,
  onBack,
  trailing,
  line,
}: {
  title: string;
  /** The page the way back leads to. */
  parent: string;
  onBack: () => void;
  trailing?: React.ReactNode;
  /** A line under the name, such as the dates a figure covers; null holds its place until it is known. */
  line?: string | null;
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
      <div className="min-w-0">
        <h1 className="truncate text-[17px] leading-[22px] font-semibold text-foreground">
          {title}
        </h1>
        {line === undefined ? null : (
          <p
            data-slot="settings-phone-header-line"
            className="h-[18px] truncate text-[13px] leading-[18px] text-muted-foreground">
            {line}
          </p>
        )}
      </div>
      <div className="ml-auto flex shrink-0 items-center">{trailing}</div>
    </header>
  );
}
