import { Check } from 'lucide-react';
import { useContext } from 'react';

import { Tag } from '../components/ui/tag';
import { MarkedAnswersContext } from './answer-mark';

/** The mark over a message its agent named as the answer; nothing over any other. */
export function AnswerLabel({
  itemId,
}: {
  itemId: string;
}): React.JSX.Element | null {
  if (!useContext(MarkedAnswersContext).has(itemId)) {
    return null;
  }
  return (
    <div data-slot="answer-label" className="mb-[6px] flex">
      <Tag
        variant="kind"
        hue="green"
        icon={<Check aria-hidden="true" />}
        title="The agent marked this message as the answer. It is what the thread's card shows.">
        Answer
      </Tag>
    </div>
  );
}
