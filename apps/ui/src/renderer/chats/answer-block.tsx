import { Check } from 'lucide-react';
import { useContext } from 'react';

import { Tag } from '../components/ui/tag';
import { MarkedAnswersContext } from './answer-mark';

/** The green bar and label along a message its agent named as the answer; any other message is drawn as it is. */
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
    <div
      role="group"
      aria-label="Answer"
      data-slot="answer-block"
      className="relative min-w-0 pl-[15px]">
      <span
        aria-hidden="true"
        data-slot="answer-bar"
        className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-success"
      />
      <div className="mb-[8px] flex">
        <Tag
          variant="kind"
          hue="green"
          icon={<Check aria-hidden="true" />}
          title="The agent marked this message as the answer. It is what the thread's card shows.">
          Answer
        </Tag>
      </div>
      {children}
    </div>
  );
}
