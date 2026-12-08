import { GraduationCap, X } from 'lucide-react';

import { useNotice } from '../components/action-notice';
import { ErrorText } from '../components/error-text';
import { Button } from '../components/ui/button';
import { Row, RowText } from '../components/ui/row';
import { PRACTICE_TIME } from './practice-content';

export const PRACTICE_OFFER_LATER = 'Find it later in Settings or Help';

/**
 * The one-time strip under the title bar that offers the practice to a profile
 * that finished onboarding before the practice existed. It spans the window the
 * way the alert strip does, one line tall, so it neither floats over a column
 * nor leaves a gap under itself.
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
    <section
      data-slot="practice-offer"
      aria-label="Learn by doing"
      className="shrink-0 animate-notice-in">
      <Row
        gap={2.5}
        className="h-alert-strip bg-info-soft pr-[10px] pl-[14px] text-[12.5px] text-muted-foreground">
        <GraduationCap
          aria-hidden="true"
          className="size-[15px] shrink-0 text-info"
        />
        <span
          data-slot="practice-offer-title"
          className="shrink-0 font-medium whitespace-nowrap text-foreground max-sm:flex-1">
          New: learn Geniro by doing
        </span>
        <RowText className="flex-1 max-sm:hidden">
          Seven short steps on sample threads and a sample project.{' '}
          {PRACTICE_TIME}
        </RowText>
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
        <Button
          variant="ghost"
          size="icon"
          aria-label="Dismiss"
          title="Dismiss"
          className="max-sm:hidden"
          disabled={busy}
          onClick={dismiss}>
          <X aria-hidden="true" className="size-[14px]" />
        </Button>
      </Row>
      {error === null ? null : (
        <ErrorText className="px-[14px] py-[4px] text-[12px]">
          {error}
        </ErrorText>
      )}
    </section>
  );
}
