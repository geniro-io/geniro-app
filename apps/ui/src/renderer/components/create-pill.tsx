import { Plus } from 'lucide-react';

import { useBottomTabBarShown } from './bottom-tab-bar';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';

/** The room a phone's list leaves at its end, so its last row scrolls clear of the pill. */
export const CREATE_PILL_ROOM = 'max-sm:pb-[80px]';

/**
 * A phone page's one way to make something new: a labelled pill over the
 * bottom right corner of its nearest positioned parent, above the tab bar. It
 * steps aside with the bar while the on-screen keyboard is up. Nothing is
 * drawn from `sm` up, where the page's header holds the button.
 */
export function CreatePill({
  label,
  onPress,
  disabled = false,
  tour,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** The practice tour's data-tour name. */
  tour?: string;
}): React.JSX.Element | null {
  const phone = useNarrowViewport();
  const tabBarShown = useBottomTabBarShown();
  if (!phone) {
    return null;
  }
  return (
    <button
      type="button"
      data-slot="create-pill"
      data-notice-above=""
      aria-label={label}
      data-tour={tour}
      disabled={disabled}
      onClick={onPress}
      className={cn(
        'absolute right-[16px] bottom-[16px] z-10 flex h-[48px] max-w-[calc(100%-32px)] items-center gap-[8px] rounded-full bg-primary pr-[20px] pl-[16px] text-[16px] font-semibold text-primary-foreground shadow-panel-lg transition-opacity duration-fast ease-standard focus-outline disabled:opacity-45',
        !tabBarShown && 'invisible',
      )}>
      <Plus aria-hidden="true" className="size-[20px] shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  );
}
