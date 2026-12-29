import { Plus } from 'lucide-react';
import { createPortal } from 'react-dom';

import { CreatePill } from './create-pill';
import { Button } from './ui/button';
import { useNarrowViewport } from './use-narrow-viewport';

/**
 * The one press that adds to an open page: a button in the page header's
 * `slot`, and on a phone the labelled pill over the page's corner. Without a
 * slot the page is not on show and nothing is drawn.
 */
export function PageAddAction({
  slot,
  label,
  onPress,
  disabled = false,
  tour,
}: {
  slot: HTMLElement | null;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** The practice tour's data-tour name. */
  tour?: string;
}): React.JSX.Element | null {
  const phone = useNarrowViewport();
  if (slot === null) {
    return null;
  }
  if (phone) {
    return (
      <CreatePill
        label={label}
        onPress={onPress}
        disabled={disabled}
        {...(tour === undefined ? {} : { tour })}
      />
    );
  }
  return createPortal(
    <Button
      type="button"
      variant="secondary"
      data-tour={tour}
      disabled={disabled}
      onClick={onPress}>
      <Plus aria-hidden="true" className="size-[14px]" />
      {label}
    </Button>,
    slot,
  );
}
