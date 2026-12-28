import { useRef } from 'react';

import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { FeatureTour, useTourPlace } from './feature-tour';
import { TOUR_FEATURES } from './tour-content';

/**
 * Look around Geniro: the feature tour over the app. It opens from the setup's
 * last step, from Help, and once by itself for a profile that finished the
 * setup before the tour existed. Closing it, by Done, Escape or the backdrop,
 * is the one way out; opened again, it stands where it was left.
 */
export function GuideDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): React.JSX.Element | null {
  const contentRef = useRef<HTMLDivElement>(null);
  const tour = useTourPlace();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Look around Geniro"
      initialFocus={contentRef}
      viewer
      flush
      className="max-w-[760px]">
      <div
        ref={contentRef}
        tabIndex={-1}
        data-slot="geniro-guide"
        className="flex flex-col outline-none">
        <div className="px-[20px] py-[16px] max-sm:px-[16px]">
          <p className="m-0 mb-[12px] text-[13px] leading-[1.5] text-muted-foreground">
            {TOUR_FEATURES.length} features, shown on sample data. Pick one to
            see it.
          </p>
          <FeatureTour {...tour} />
        </div>
        <div className="sticky bottom-0 z-[1] flex justify-end border-t border-border bg-background px-[20px] py-[12px] max-sm:px-[16px]">
          <Button
            className="max-sm:h-touch max-sm:w-full max-sm:rounded-[11px] max-sm:text-[15px]"
            onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
