import { GraduationCap, X } from 'lucide-react';

import { useNotice } from '../components/action-notice';
import { ErrorText } from '../components/error-text';
import { Button } from '../components/ui/button';
import { PRACTICE_TIME } from './practice-content';

export const PRACTICE_OFFER_LATER = 'Find it later in Settings or Help';

/**
 * The one-time card that offers the practice to a profile that finished
 * onboarding before the practice existed. It stands above the view, never over
 * it, so nothing under it moves out of reach.
 */
export function PracticeOffer({
  busy,
  error,
  onStart,
  onDismiss,
}: {
  busy: boolean;
  error: string | null;
  onStart: () => void;
  onDismiss: () => void;
}): React.JSX.Element {
  const notice = useNotice();
  const dismiss = (): void => {
    onDismiss();
    notice.show({
      id: 'practice-offer',
      icon: <GraduationCap />,
      title: PRACTICE_OFFER_LATER,
      detail: 'Settings → General, or Help → Practice with sample items',
    });
  };
  return (
    <div className="shrink-0 px-[12px] py-[12px] sm:px-[22px] sm:pt-[16px]">
      <section
        data-slot="practice-offer"
        aria-label="Learn by doing"
        className="flex max-w-[600px] animate-fade-in gap-[10px] rounded-card bg-card p-[14px] shadow-[0_0_0_1px_var(--border)]">
        <span
          aria-hidden="true"
          className="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-info-soft text-info">
          <GraduationCap className="size-[16px]" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="m-0 text-[13px] leading-[18px] font-semibold text-foreground">
            New: learn Geniro by doing
          </h2>
          <p className="m-0 text-[12.5px] leading-[18px] text-muted-foreground">
            Seven short steps on sample threads and a sample project.{' '}
            <span className="whitespace-nowrap">{PRACTICE_TIME}</span>
          </p>
          <div className="mt-[10px] flex flex-wrap items-center gap-[8px]">
            <Button
              busy={busy}
              busyLabel="Starting…"
              title="Make the sample threads and open the practice beside Chats"
              onClick={onStart}>
              Start
            </Button>
            <Button variant="secondary" disabled={busy} onClick={dismiss}>
              Not now
            </Button>
          </div>
          {error === null ? null : (
            <ErrorText className="mt-[8px] text-[12px]">{error}</ErrorText>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="-mt-[4px] -mr-[4px] shrink-0"
          aria-label="Dismiss"
          title="Dismiss"
          disabled={busy}
          onClick={dismiss}>
          <X aria-hidden="true" className="size-[14px]" />
        </Button>
      </section>
    </div>
  );
}
