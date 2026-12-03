import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { FeatureTour } from './feature-tour';

/**
 * The Geniro guide: onboarding's tour over the app, opened from Help → Geniro
 * guide, and once by itself for a profile that finished onboarding before the
 * tour existed. Closing it, by Close guide, Escape or the backdrop, is the one
 * way out.
 */
export function GuideDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): React.JSX.Element | null {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Geniro guide"
      viewer
      flush
      className="max-w-[760px]">
      <div data-slot="geniro-guide" className="flex flex-col">
        <header className="flex flex-col gap-[4px] border-b border-border px-[20px] py-[16px]">
          <h2 className="m-0 type-screen-title">What you can do</h2>
          <p className="m-0 text-[13.5px] leading-[1.5] text-muted-foreground">
            Pick one to see it in action. Everything here runs on sample data.
          </p>
        </header>
        <div className="px-[20px] py-[16px]">
          <FeatureTour />
        </div>
        <div className="sticky bottom-0 z-[1] flex justify-end gap-[8px] border-t border-border bg-background px-[20px] py-[12px]">
          <Button onClick={onClose}>Close guide</Button>
        </div>
      </div>
    </Dialog>
  );
}
