import { useEffect } from 'react';

import {
  type PendingTexts,
  useCommittedText,
} from '../components/committed-text';
import { LiveInput } from '../components/live-text-fields';
import { AUTOSAVE_DELAY_MS } from '../teams/use-autosave';

/** Free-text entry for a model id the CLI does not list, saved as it is typed. */
export function CustomModelField({
  value,
  hidden,
  pending,
  onChange,
}: {
  value: string | null;
  hidden: boolean;
  pending: PendingTexts | null;
  onChange: (model: string | null) => void;
}): React.JSX.Element | null {
  const { text, typed } = useCommittedText(
    value ?? '',
    (next) => onChange(next || null),
    {
      pauseMs: AUTOSAVE_DELAY_MS,
      pending,
    },
  );
  useEffect(() => {
    if (hidden) {
      text.set(value ?? '');
    }
  }, [hidden, text, value]);
  if (hidden) {
    return null;
  }
  return (
    <LiveInput
      text={text}
      onChange={typed}
      aria-label="Custom model id"
      className="w-full"
      placeholder="full model id, e.g. claude-fable-5"
    />
  );
}
