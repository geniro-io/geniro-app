import { ChevronLeft } from 'lucide-react';

import { TitleLine } from '../components/ui/title-line';
import { SECTION_LABEL, type SettingsSection } from './settings-sections';

/** A phone's header over one section of Settings: the way back to the list, the section's name, its own control at the right. */
export function SettingsPhoneHeader({
  section,
  onBack,
  trailing,
}: {
  section: SettingsSection;
  onBack: () => void;
  trailing?: React.ReactNode;
}): React.JSX.Element {
  return (
    <header
      data-slot="settings-phone-header"
      className="hidden h-[60px] shrink-0 items-start gap-[6px] px-[10px] pt-[13px] max-sm:flex">
      <TitleLine>
        <button
          type="button"
          title="Back to Settings"
          aria-label="Back to Settings"
          onClick={onBack}
          className="flex size-[32px] items-center justify-center rounded-control text-foreground transition-colors duration-fast ease-standard hover:bg-accent focus-outline max-sm:size-touch">
          <ChevronLeft aria-hidden="true" className="size-[20px]" />
        </button>
      </TitleLine>
      <div className="flex min-w-0 flex-col">
        <h1 className="truncate text-[17px] leading-[22px] font-semibold text-foreground">
          {SECTION_LABEL[section]}
        </h1>
        <span className="text-[12px] leading-[1.3] text-hint">Settings</span>
      </div>
      <TitleLine className="ml-auto">{trailing}</TitleLine>
    </header>
  );
}
