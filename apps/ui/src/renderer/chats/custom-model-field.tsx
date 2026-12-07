import { useEffect, useRef } from 'react';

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
  focusOnShow = false,
  pending,
  onChange,
}: {
  value: string | null;
  hidden: boolean;
  /** The user just asked for it: it takes the focus when it appears. */
  focusOnShow?: boolean;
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
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (hidden) {
      text.set(value ?? '');
    }
  }, [hidden, text, value]);
  useEffect(() => {
    if (!hidden && focusOnShow) {
      input.current?.focus();
    }
  }, [hidden, focusOnShow]);
  if (hidden) {
    return null;
  }
  return (
    <LiveInput
      ref={input}
      text={text}
      onChange={typed}
      aria-label="Custom model id"
      className="w-full"
      placeholder="full model id, e.g. claude-fable-5"
    />
  );
}
