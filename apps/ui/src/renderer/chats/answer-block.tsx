import { Check } from 'lucide-react';
import { useContext } from 'react';

import {
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardHeader,
} from '../components/transcript-card';
import { MarkedAnswersContext } from './answer-mark';

/** The block around a message its agent named as the answer; any other message is drawn as it is. */
export function AnswerBlock({
  itemId,
  children,
}: {
  itemId: string;
  children: React.ReactNode;
}): React.JSX.Element {
  if (!useContext(MarkedAnswersContext).has(itemId)) {
    return <>{children}</>;
  }
  return (
    <TranscriptCard
      role="group"
      aria-label="Answer"
      data-slot="answer-block"
      className="w-full border border-border">
      <TranscriptCardHeader
        icon={<Check aria-hidden="true" />}
        title={
          <span title="The agent marked this message as the answer. It is what the thread's card shows.">
            Answer
          </span>
        }
        className="bg-success-soft [&>[data-slot=card-kind-icon]]:text-success"
      />
      <TranscriptCardBody className="pt-[12px]">{children}</TranscriptCardBody>
    </TranscriptCard>
  );
}
