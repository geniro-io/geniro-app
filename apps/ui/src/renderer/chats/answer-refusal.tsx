import { useContext } from 'react';

import { ErrorText } from '../components/error-text';
import {
  GALLERY_ACTION_CLASS,
  TranscriptCardFooter,
  useCardLayout,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { ExpiredNote } from './expired-note';
import { AnswerRefusalContext } from './use-question-answers';

/** Why the answer last pressed on this card was not sent, beside the buttons that send it again; nothing without one. */
export function AnswerRefusalNote(): React.JSX.Element | null {
  const refusal = useContext(AnswerRefusalContext);
  return refusal === null ? null : (
    <ErrorText className="m-0 basis-full text-xs">{refusal.reason}</ErrorText>
  );
}

/** The foot of a card that can take no answer any more: the answer it refused, until dismissed, else why it closed. */
export function ExpiredFoot({
  note = <ExpiredNote />,
  className,
}: {
  note?: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  const refusal = useContext(AnswerRefusalContext);
  const gallery = useCardLayout() === 'gallery';
  return (
    <TranscriptCardFooter className={className}>
      {refusal === null ? (
        note
      ) : (
        <>
          <AnswerRefusalNote />
          <Button
            type="button"
            variant="ghost"
            className={cn(gallery && GALLERY_ACTION_CLASS, 'ml-auto')}
            onClick={refusal.forget}>
            Dismiss
          </Button>
        </>
      )}
    </TranscriptCardFooter>
  );
}
